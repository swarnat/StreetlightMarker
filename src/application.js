/**
 * Application layer: the only place where inventory changes are orchestrated.
 * UI modules call these actions; they never write to storage directly.
 * DOM-free – repository, GPS adapter, clock and id generator are injected.
 */
import { DOUBLE_TAP_LOCK_MS, READINESS_TICK_MS, TRACK_MAX_POINTS, UNDO_LIMIT, createEmptyStore } from './config/defaults.js';
import { decideCapture, findCandidates, findDuplicatePairs } from './domain/deduplication.js';
import { haversineDistance } from './domain/geometry.js';
import { HeadingEstimator, validateFix } from './domain/heading.js';
import { createMeasurement, evaluateReadiness } from './domain/measurements.js';
import { validateSettings } from './domain/settings.js';
import {
  addPending,
  applyEstimate,
  applyMerge,
  assignMeasurement,
  createLight,
  markDistinct,
  measurementExists,
  mergeLights,
  moveLight,
  removeLight,
  removePending,
  setLightNote,
  setLightType,
  typeRelation,
  upsertLight,
} from './domain/streetlights.js';
import { canDeleteType, generateTypeId, resolveCaptureType, validateType } from './domain/types.js';
import { buildFeatureCollection, exportFileName, serialize } from './infrastructure/geojson.js';
import { StorageError } from './infrastructure/storage.js';

export class ActionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ActionError';
  }
}

export class Application {
  /**
   * @param {object} deps
   * @param {import('./infrastructure/storage.js').Repository} deps.repository
   * @param {ReturnType<import('./infrastructure/gps.js').createGeolocationAdapter>} deps.gps
   * @param {() => number} [deps.now]
   * @param {() => string} [deps.idGen]
   * @param {(fn: () => void, ms: number) => any} [deps.setInterval]
   */
  constructor({
    repository,
    gps,
    now = () => Date.now(),
    idGen = () => crypto.randomUUID(),
    setInterval: si = (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: ci = (id) => globalThis.clearInterval(id),
  }) {
    this.repo = repository;
    this.gps = gps;
    this.now = now;
    this.idGen = idGen;
    this.si = si;
    this.ci = ci;
    this.estimator = new HeadingEstimator();
    this.fix = null;
    this.gpsError = null;
    this.lastRejected = null;
    this.track = [];
    this.trackEnabled = false;
    this.undoStack = [];
    this.highlightId = null;
    this.lastCapture = null;
    this.tapLocks = new Map();
    this.listeners = new Set();
    this.timer = null;
    this.repo.subscribe((event) => this.#emit({ type: 'store', event }));
  }

  /* ---------- observation ---------- */

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #emit(change) {
    for (const fn of this.listeners) fn(change);
  }

  get store() {
    return this.repo.state;
  }

  get settings() {
    return this.repo.state.settings;
  }

  /* ---------- GPS ---------- */

  get gpsActive() {
    return this.gps.active;
  }

  startGps() {
    if (this.gps.active) return;
    this.gpsError = null;
    this.estimator.reset();
    this.fix = null;
    this.gps.start(
      (raw) => this.onPosition(raw),
      (err) => this.onGpsError(err),
    );
    if (!this.timer && this.si) this.timer = this.si(() => this.#emit({ type: 'tick' }), READINESS_TICK_MS);
    this.#emit({ type: 'gps' });
  }

  stopGps() {
    this.gps.stop();
    if (this.timer && this.ci) this.ci(this.timer);
    this.timer = null;
    this.#emit({ type: 'gps' });
  }

  onPosition(raw) {
    const v = validateFix(raw, this.now());
    if (!v.ok) {
      this.lastRejected = v.reason;
      this.#emit({ type: 'gps' });
      return;
    }
    const res = this.estimator.addFix(v.fix);
    this.lastRejected = res.jump ? 'GPS-Sprung verworfen' : null;
    if (res.accepted) {
      this.fix = v.fix;
      this.gpsError = null;
      if (this.trackEnabled) {
        this.track.push([v.fix.latitude, v.fix.longitude]);
        if (this.track.length > TRACK_MAX_POINTS) this.track.shift();
      }
    }
    this.#emit({ type: 'gps' });
  }

  onGpsError(err) {
    this.gpsError = err;
    if (err.kind === 'permission' || err.kind === 'unsupported' || err.kind === 'insecure') this.stopGps();
    this.#emit({ type: 'gps' });
  }

  setTrackEnabled(on) {
    this.trackEnabled = on;
    if (!on) this.track = [];
    this.#emit({ type: 'view' });
  }

  heading() {
    return this.estimator.getHeading(this.now(), this.settings.maxHeldHeadingAgeMs);
  }

  readiness() {
    return evaluateReadiness({ fix: this.fix, heading: this.heading(), settings: this.settings, now: this.now(), gpsActive: this.gps.active });
  }

  /* ---------- helpers ---------- */

  #commit(label, mutator, event = {}) {
    const prev = this.repo.state;
    const next = this.repo.commit(mutator, { event: { type: 'inventory', label, ...event } });
    if (next !== prev && label) {
      this.undoStack.push({ label, lights: prev.lights, distinctPairs: prev.distinctPairs, pendingCaptures: prev.pendingCaptures });
      if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    }
    return next;
  }

  #light(id) {
    const l = this.store.lights.find((x) => x.id === id);
    if (!l) throw new ActionError('Laterne nicht gefunden');
    return l;
  }

  /* ---------- capture ---------- */

  /**
   * One button press. Synchronous commit; never shows success on storage errors.
   * @returns {{status:'created'|'assigned'|'review'|'blocked'|'locked'|'error', reasons?:string[], lightId?:string, measurementId?:string, error?:Error}}
   */
  capture(side, requestedTypeId = null, buttonKey = `${side}:${requestedTypeId ?? ''}`) {
    const now = this.now();
    const lockUntil = this.tapLocks.get(buttonKey) ?? 0;
    if (now < lockUntil) return { status: 'locked' };
    this.tapLocks.set(buttonKey, now + DOUBLE_TAP_LOCK_MS);

    const heading = this.heading();
    const readiness = evaluateReadiness({ fix: this.fix, heading, settings: this.settings, now, gpsActive: this.gps.active });
    if (!readiness.ok) return { status: 'blocked', reasons: readiness.reasons };
    if (this.repo.blocked) return { status: 'error', error: new StorageError('blocked', this.repo.blocked.message) };

    const settings = this.settings;
    const typeId = resolveCaptureType(settings, requestedTypeId);
    const measurement = createMeasurement({ fix: this.fix, heading, side, typeId, settings, now, id: this.idGen() });
    if (measurementExists(this.store, measurement.id)) return { status: 'locked' };

    const decision = decideCapture(measurement, this.store);
    try {
      if (decision.action === 'create') {
        const light = createLight(measurement, { id: this.idGen(), now });
        this.#commit('Erfassung', (s) => upsertLight(s, light));
        this.highlightId = light.id;
        this.lastCapture = { status: 'created', lightId: light.id, measurementId: measurement.id };
        return { ...this.lastCapture };
      }
      if (decision.action === 'assign') {
        const prevLight = this.#light(decision.lightId);
        const { light, positionReview } = assignMeasurement(prevLight, measurement, { now });
        this.#commit('Automatische Zuordnung', (s) => upsertLight(s, light));
        this.highlightId = light.id;
        this.lastCapture = { status: 'assigned', lightId: light.id, measurementId: measurement.id, distance: decision.distance, prevLight, assignedLight: light, positionReview };
        return { status: 'assigned', lightId: light.id, measurementId: measurement.id, distance: decision.distance, positionReview };
      }
      this.#commit('Offene Erfassung', (s) => addPending(s, measurement));
      this.lastCapture = { status: 'review', measurementId: measurement.id, reasons: decision.reasons };
      return { status: 'review', measurementId: measurement.id, reasons: decision.reasons };
    } catch (error) {
      return { status: 'error', error };
    }
  }

  /**
   * "Trotzdem neu anlegen" after an automatic assignment: restores the light
   * (if unchanged since), creates a new light from the measurement and stores
   * the pair as distinct.
   */
  detachAsNew(lightId, measurementId) {
    const now = this.now();
    const current = this.#light(lightId);
    const m = current.measurements.find((x) => x.id === measurementId);
    if (!m) throw new ActionError('Messung nicht gefunden');
    let restored;
    const lc = this.lastCapture;
    if (lc?.measurementId === measurementId && lc.assignedLight === current) restored = lc.prevLight;
    else {
      restored = { ...current, measurements: current.measurements.filter((x) => x.id !== measurementId), updatedAt: new Date(now).toISOString() };
    }
    const fresh = createLight(m, { id: this.idGen(), now });
    this.#commit('Trotzdem neu angelegt', (s) => markDistinct(upsertLight(upsertLight(s, restored), fresh), restored.id, fresh.id));
    this.highlightId = fresh.id;
    this.lastCapture = null;
    return fresh.id;
  }

  /* ---------- open captures ---------- */

  /** Candidates for an open capture, re-evaluated against the current inventory. */
  pendingCandidates(measurementId) {
    const m = this.store.pendingCaptures.find((p) => p.id === measurementId);
    if (!m) return null;
    const decision = decideCapture(m, this.store);
    const radius = this.settings.dedup.reviewMeters;
    return {
      measurement: m,
      decision,
      lights: findCandidates(m.position, this.store.lights, radius).map((c) => ({
        light: c.light,
        distance: c.distance,
        typeRelation: typeRelation(c.light.typeId, m.observedTypeId),
      })),
      pending: this.store.pendingCaptures
        .filter((p) => p.id !== m.id)
        .map((p) => ({ measurement: p, distance: haversineDistance(p.position, m.position) }))
        .filter((p) => p.distance <= radius)
        .sort((a, b) => a.distance - b.distance),
    };
  }

  /**
   * @param {string} measurementId
   * @param {{action:'assign', lightId:string, typeResolution?:'keep'|'adopt'} | {action:'create'} | {action:'discard'}} decision
   */
  resolvePending(measurementId, decision) {
    const now = this.now();
    const m = this.store.pendingCaptures.find((p) => p.id === measurementId);
    if (!m) throw new ActionError('Offene Erfassung nicht gefunden');
    if (decision.action === 'discard') {
      this.#commit('Erfassung verworfen', (s) => removePending(s, m.id));
      return null;
    }
    if (decision.action === 'assign') {
      const target = this.#light(decision.lightId);
      const rel = typeRelation(target.typeId, m.observedTypeId);
      if (rel === 'conflict' && !decision.typeResolution) throw new ActionError('Bitte Typkonflikt auflösen');
      const { light } = assignMeasurement(target, m, { now, typeResolution: decision.typeResolution });
      this.#commit('Erfassung zugeordnet', (s) => upsertLight(removePending(s, m.id), light));
      this.highlightId = light.id;
      return light.id;
    }
    if (decision.action === 'create') {
      // Re-check the *current* inventory at resolution time.
      const near = findCandidates(m.position, this.store.lights, this.settings.dedup.reviewMeters);
      const light = createLight(m, { id: this.idGen(), now });
      this.#commit('Neue Laterne trotz Nähe', (s) => {
        let next = upsertLight(removePending(s, m.id), light);
        for (const c of near) next = markDistinct(next, light.id, c.light.id);
        return next;
      });
      this.highlightId = light.id;
      return light.id;
    }
    throw new ActionError('Unbekannte Entscheidung');
  }

  /* ---------- undo ---------- */

  get canUndo() {
    return this.undoStack.length > 0;
  }

  get undoLabel() {
    return this.undoStack.at(-1)?.label ?? null;
  }

  /** Restores the inventory before the last action as a NEW persisted revision. */
  undo() {
    const entry = this.undoStack.at(-1);
    if (!entry) return null;
    this.repo.commit((s) => ({ ...s, lights: entry.lights, distinctPairs: entry.distinctPairs, pendingCaptures: entry.pendingCaptures }), {
      event: { type: 'inventory', label: `Rückgängig: ${entry.label}` },
    });
    this.undoStack.pop();
    this.lastCapture = null;
    if (this.highlightId && !this.store.lights.some((l) => l.id === this.highlightId)) this.highlightId = null;
    return entry.label;
  }

  /* ---------- editing ---------- */

  setLightType(lightId, typeId) {
    if (typeId !== null && !this.settings.typeClassification.types.some((t) => t.id === typeId)) throw new ActionError('Unbekannter Typ');
    const l = setLightType(this.#light(lightId), typeId, this.now());
    this.#commit('Typänderung', (s) => upsertLight(s, l));
  }

  setLightNote(lightId, note) {
    const l = setLightNote(this.#light(lightId), String(note).slice(0, 1000), this.now());
    this.#commit('Notiz geändert', (s) => upsertLight(s, l));
  }

  moveLight(lightId, position) {
    const l = moveLight(this.#light(lightId), position, this.now());
    this.#commit('Position verschoben', (s) => upsertLight(s, l));
    return this.duplicateCandidatesFor(lightId);
  }

  applyEstimate(lightId) {
    const l = applyEstimate(this.#light(lightId), this.now());
    this.#commit('Positionsschätzung übernommen', (s) => upsertLight(s, l));
  }

  deleteLight(lightId) {
    this.#light(lightId);
    this.#commit('Laterne gelöscht', (s) => removeLight(s, lightId));
    if (this.highlightId === lightId) this.highlightId = null;
  }

  /** Lights within the review radius of a given light (e.g. after moving it). */
  duplicateCandidatesFor(lightId) {
    const l = this.#light(lightId);
    return findCandidates(l.position, this.store.lights, this.settings.dedup.reviewMeters).filter((c) => c.light.id !== lightId);
  }

  /* ---------- retrospective deduplication ---------- */

  duplicatePairs() {
    return findDuplicatePairs(this.store.lights, this.settings.dedup.reviewMeters, this.store.distinctPairs);
  }

  markDistinct(a, b) {
    this.#commit('Als verschieden markiert', (s) => markDistinct(s, a, b));
  }

  /**
   * @param {{keepId:string, removeId:string, typeId:string|null, position:'keep'|'other'|'estimate'}} o
   */
  mergeLights({ keepId, removeId, typeId, position }) {
    if (keepId === removeId) throw new ActionError('Gleiche Laterne');
    const merged = mergeLights(this.#light(keepId), this.#light(removeId), { typeId, position, now: this.now() });
    this.#commit('Zusammengeführt', (s) => applyMerge(s, merged, removeId));
    this.highlightId = keepId;
    return keepId;
  }

  /* ---------- settings & types ---------- */

  updateSettings(patch) {
    const next = { ...this.settings, ...patch };
    const errors = validateSettings(next);
    if (errors.length) throw new ActionError(errors.join('\n'));
    this.repo.commit((s) => ({ ...s, settings: next }), { event: { type: 'settings' } });
  }

  updateTypeClassification(patch) {
    this.updateSettings({ typeClassification: { ...this.settings.typeClassification, ...patch } });
  }

  addType({ name, color, icon }) {
    const tc = this.settings.typeClassification;
    const type = {
      id: generateTypeId(name, tc.types.map((t) => t.id)),
      name: String(name).trim(),
      color,
      icon,
      enabled: true,
      sortOrder: tc.types.reduce((m, t) => Math.max(m, t.sortOrder), -1) + 1,
    };
    const errors = validateType(type);
    if (errors.length) throw new ActionError(errors.join('\n'));
    this.updateTypeClassification({ types: [...tc.types, type] });
    return type.id;
  }

  /** Updates name/color/icon/enabled/sortOrder; the id is immutable. */
  updateType(id, patch) {
    const tc = this.settings.typeClassification;
    const { id: _ignored, ...rest } = patch;
    const types = tc.types.map((t) => (t.id === id ? { ...t, ...rest, name: String(rest.name ?? t.name).trim() } : t));
    let { defaultTypeId } = tc;
    if (rest.enabled === false && defaultTypeId === id) {
      // keep a valid default when the default type gets archived
      defaultTypeId = types.filter((t) => t.enabled).sort((a, b) => a.sortOrder - b.sortOrder)[0]?.id ?? defaultTypeId;
    }
    this.updateTypeClassification({ types, defaultTypeId });
  }

  moveType(id, delta) {
    const sorted = [...this.settings.typeClassification.types].sort((a, b) => a.sortOrder - b.sortOrder);
    const i = sorted.findIndex((t) => t.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
    this.updateTypeClassification({ types: sorted.map((t, k) => ({ ...t, sortOrder: k })) });
  }

  /** Only unreferenced types may be deleted; used types must be archived (disabled). */
  deleteType(id) {
    if (!canDeleteType(this.store, id)) throw new ActionError('Typ wird verwendet und kann nur archiviert (deaktiviert) werden.');
    const tc = this.settings.typeClassification;
    if (tc.defaultTypeId === id && tc.types.length > 1) throw new ActionError('Standardtyp kann nicht gelöscht werden.');
    this.updateTypeClassification({ types: tc.types.filter((t) => t.id !== id) });
  }

  /* ---------- export / import ---------- */

  /**
   * Builds an export from the confirmed, persisted state only.
   * @param {{full?: boolean, typeIds?: string[]|null}} o
   */
  buildExport({ full = true, typeIds = null } = {}) {
    const date = new Date(this.now());
    const fc = buildFeatureCollection(this.store, { full: full && !typeIds, typeIds, now: date });
    return { text: serialize(fc), filename: exportFileName(date), count: fc.features.length, full: full && !typeIds, pending: this.store.pendingCaptures.length };
  }

  markFullExport() {
    this.repo.markFullExport(new Date(this.now()).toISOString());
  }

  /** Replaces the inventory with an imported backup (explicitly confirmed by the user). */
  importBackup(imported) {
    const store = { ...imported, lastFullExportRevision: null, lastFullExportAt: null };
    if (this.repo.blocked && this.repo.blocked.reason !== 'conflict') {
      this.repo.forceReset({ ...store, revision: store.revision + 1, lastFullExportRevision: store.revision + 1 });
    } else {
      this.repo.commit((s) => ({ ...store, revision: s.revision, lastFullExportRevision: s.revision + 1 }), { event: { type: 'import' } });
    }
    this.#afterReplace();
  }

  /** Replaces only the lights with generically imported points (settings stay). */
  importGeneric(lights) {
    this.repo.commit((s) => ({ ...s, lights, distinctPairs: [], pendingCaptures: [] }), { event: { type: 'import' } });
    this.#afterReplace();
  }

  /** Deletes all inventory data (settings are kept). Explicit confirmation required in UI. */
  clearInventory() {
    this.repo.commit((s) => ({ ...s, lights: [], distinctPairs: [], pendingCaptures: [] }), { event: { type: 'inventory', label: 'Alles gelöscht' } });
    this.#afterReplace();
  }

  resetCorruptStorage() {
    this.repo.forceReset(createEmptyStore());
    this.#afterReplace();
  }

  #afterReplace() {
    this.undoStack = [];
    this.highlightId = null;
    this.lastCapture = null;
  }

  /* ---------- statistics ---------- */

  statistics() {
    const s = this.store;
    const byType = new Map();
    for (const l of s.lights) byType.set(l.typeId, (byType.get(l.typeId) ?? 0) + 1);
    return {
      lights: s.lights.length,
      measurements: s.lights.reduce((n, l) => n + l.measurements.length, 0),
      pending: s.pendingCaptures.length,
      byType,
    };
  }
}
