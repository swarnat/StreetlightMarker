/**
 * Central storage/repository layer (SPECIFICATION §11).
 *
 * - One versioned JSON document under a single key; one synchronous setItem per change.
 * - The in-memory state is only replaced after a successful write.
 * - Corrupt/unknown data is never overwritten automatically.
 * - Writes from other tabs are detected (storage event + compare-before-write);
 *   multi-tab editing is not supported – the user is asked to reload.
 * The storage backend is injected (localStorage-compatible), so a later switch
 * to another backend (e.g. IndexedDB wrapper) only touches this module.
 */
import { SCHEMA_VERSION, STORAGE_KEY, STORAGE_WARN_BYTES, createEmptyStore } from '../config/defaults.js';
import { isValidCoordinate } from '../domain/geometry.js';
import { validateSettings, withSettingDefaults } from '../domain/settings.js';

export class StorageError extends Error {
  /** @param {'quota'|'conflict'|'blocked'|'unavailable'|'write'} kind */
  constructor(kind, message, cause) {
    super(message);
    this.name = 'StorageError';
    this.kind = kind;
    this.cause = cause;
  }
}

function isQuotaError(e) {
  return (
    e &&
    (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      e.code === 22 ||
      e.code === 1014)
  );
}

const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const isIso = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));

export function validateMeasurement(m, path = 'Messung') {
  const e = [];
  if (!isObj(m)) return [`${path}: kein Objekt`];
  if (typeof m.id !== 'string' || !m.id) e.push(`${path}: id fehlt`);
  if (!isIso(m.capturedAt)) e.push(`${path}: capturedAt ungültig`);
  if (!isValidCoordinate(m.position)) e.push(`${path}: position ungültig`);
  if (m.side !== 'left' && m.side !== 'right') e.push(`${path}: side ungültig`);
  if (m.observedTypeId !== null && typeof m.observedTypeId !== 'string') e.push(`${path}: observedTypeId ungültig`);
  const s = m.source;
  if (!isObj(s) || !isValidCoordinate(s)) e.push(`${path}: source ungültig`);
  else {
    if (!Number.isFinite(s.accuracy) || s.accuracy < 0) e.push(`${path}: source.accuracy ungültig`);
    if (!Number.isFinite(s.timestamp)) e.push(`${path}: source.timestamp ungültig`);
    if (!Number.isFinite(s.heading)) e.push(`${path}: source.heading ungültig`);
    if (!['native', 'derived', 'held'].includes(s.headingSource)) e.push(`${path}: source.headingSource ungültig`);
    if (s.speed !== null && !Number.isFinite(s.speed)) e.push(`${path}: source.speed ungültig`);
  }
  for (const k of ['offsetMeters', 'longitudinalOffsetMeters', 'extrapolationMeters']) {
    if (!Number.isFinite(m[k])) e.push(`${path}: ${k} ungültig`);
  }
  return e;
}

export function validateLight(l, path = 'Laterne') {
  const e = [];
  if (!isObj(l)) return [`${path}: kein Objekt`];
  if (typeof l.id !== 'string' || !l.id) e.push(`${path}: id fehlt`);
  if (!isValidCoordinate(l.position)) e.push(`${path}: position ungültig`);
  if (l.typeId !== null && typeof l.typeId !== 'string') e.push(`${path}: typeId ungültig`);
  if (l.typeUpdatedAt !== null && !isIso(l.typeUpdatedAt)) e.push(`${path}: typeUpdatedAt ungültig`);
  if (!isIso(l.createdAt) || !isIso(l.updatedAt)) e.push(`${path}: Zeitstempel ungültig`);
  if (typeof l.manuallyAdjusted !== 'boolean') e.push(`${path}: manuallyAdjusted ungültig`);
  if (typeof l.note !== 'string') e.push(`${path}: note ungültig`);
  if (!Array.isArray(l.measurements)) e.push(`${path}: measurements fehlt`);
  else l.measurements.forEach((m, i) => e.push(...validateMeasurement(m, `${path}.measurements[${i}]`)));
  return e;
}

/**
 * Migrates any known older schema to the current one (pure; returns a new object).
 * @returns {{ok:true, store:object, migrated:boolean} | {ok:false, error:string}}
 */
export function migrateStore(raw) {
  if (!isObj(raw)) return { ok: false, error: 'Gespeicherter Zustand ist kein Objekt' };
  const version = raw.schemaVersion ?? 0;
  if (!Number.isInteger(version) || version < 0) return { ok: false, error: 'Unbekannte Schema-Version' };
  if (version > SCHEMA_VERSION) {
    return { ok: false, error: `Daten stammen aus einer neueren App-Version (Schema ${version})` };
  }
  let store = raw;
  let migrated = false;
  if (version === 0) {
    // v0 = early/unversioned state: fill in missing members, keep everything else.
    const empty = createEmptyStore();
    store = {
      ...empty,
      ...raw,
      schemaVersion: 1,
      revision: Number.isInteger(raw.revision) ? raw.revision : 0,
      lights: Array.isArray(raw.lights) ? raw.lights : [],
      distinctPairs: Array.isArray(raw.distinctPairs) ? raw.distinctPairs : [],
      pendingCaptures: Array.isArray(raw.pendingCaptures) ? raw.pendingCaptures : [],
      settings: withSettingDefaults(raw.settings),
    };
    migrated = true;
  }
  return { ok: true, store, migrated };
}

/** Full structural validation of a (migrated) store. */
export function validateStore(s) {
  const e = [];
  if (!isObj(s)) return ['Kein Objekt'];
  if (s.schemaVersion !== SCHEMA_VERSION) e.push('Falsche Schema-Version');
  if (!Number.isInteger(s.revision) || s.revision < 0) e.push('Ungültige Revision');
  if (!Array.isArray(s.lights)) e.push('lights fehlt');
  else {
    const ids = new Set();
    s.lights.forEach((l, i) => {
      e.push(...validateLight(l, `lights[${i}]`));
      if (ids.has(l?.id)) e.push(`Doppelte Laternen-ID ${l.id}`);
      ids.add(l?.id);
    });
  }
  e.push(...validateSettings(s.settings));
  if (!Array.isArray(s.distinctPairs) || !s.distinctPairs.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'string'))) {
    e.push('distinctPairs ungültig');
  }
  if (!Array.isArray(s.pendingCaptures)) e.push('pendingCaptures fehlt');
  else s.pendingCaptures.forEach((m, i) => e.push(...validateMeasurement(m, `pendingCaptures[${i}]`)));
  if (s.lastFullExportRevision !== null && !Number.isInteger(s.lastFullExportRevision)) e.push('lastFullExportRevision ungültig');
  if (s.lastFullExportAt !== null && !isIso(s.lastFullExportAt)) e.push('lastFullExportAt ungültig');
  return e;
}

export class Repository {
  /**
   * @param {{storage?: Storage|null, key?: string}} opts
   */
  constructor({ storage, key = STORAGE_KEY } = {}) {
    this.storage = storage ?? null;
    this.key = key;
    /** @type {import('../domain/types.js').Store|null} */
    this.state = null;
    this.lastRaw = null;
    /** @type {null|{reason:'corrupt'|'invalid'|'newer'|'conflict'|'unavailable', message:string}} */
    this.blocked = null;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #emit(event) {
    for (const fn of this.listeners) fn(event, this.state);
  }

  /**
   * Loads and validates the stored state. Never writes.
   * @returns {{status:'new'|'ok'|'migrated'|'corrupt'|'invalid'|'newer'|'unavailable', errors?:string[], raw?:string|null}}
   */
  load() {
    let raw = null;
    try {
      if (!this.storage) throw new Error('LocalStorage nicht verfügbar');
      raw = this.storage.getItem(this.key);
    } catch (err) {
      this.state = createEmptyStore();
      this.blocked = { reason: 'unavailable', message: `Speicher nicht verfügbar: ${err.message}` };
      return { status: 'unavailable', errors: [err.message], raw: null };
    }
    this.lastRaw = raw;
    if (raw === null) {
      this.state = createEmptyStore();
      this.blocked = null;
      return { status: 'new' };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      this.state = createEmptyStore();
      this.blocked = { reason: 'corrupt', message: 'Gespeicherte Daten sind beschädigt (kein gültiges JSON).' };
      return { status: 'corrupt', errors: [err.message], raw };
    }
    const mig = migrateStore(parsed);
    if (!mig.ok) {
      const newer = /neueren/.test(mig.error);
      this.state = createEmptyStore();
      this.blocked = { reason: newer ? 'newer' : 'invalid', message: mig.error };
      return { status: newer ? 'newer' : 'invalid', errors: [mig.error], raw };
    }
    const errors = validateStore(mig.store);
    if (errors.length) {
      this.state = createEmptyStore();
      this.blocked = { reason: 'invalid', message: 'Gespeicherte Daten sind ungültig.' };
      return { status: 'invalid', errors, raw };
    }
    this.state = mig.store;
    this.blocked = null;
    return { status: mig.migrated ? 'migrated' : 'ok' };
  }

  /** Raw stored string (for rescue export of corrupt data). */
  readRaw() {
    try {
      return this.storage?.getItem(this.key) ?? null;
    } catch {
      return null;
    }
  }

  #write(next) {
    if (this.blocked) throw new StorageError('blocked', this.blocked.message);
    let current;
    try {
      current = this.storage.getItem(this.key);
    } catch (err) {
      throw new StorageError('unavailable', `Speicher nicht lesbar: ${err.message}`, err);
    }
    if (current !== this.lastRaw) {
      this.blocked = { reason: 'conflict', message: 'Daten wurden in einem anderen Tab geändert. Bitte neu laden.' };
      this.#emit({ type: 'conflict' });
      throw new StorageError('conflict', this.blocked.message);
    }
    const json = JSON.stringify(next);
    try {
      this.storage.setItem(this.key, json);
    } catch (err) {
      if (isQuotaError(err)) {
        throw new StorageError('quota', 'Speicher voll – Änderung wurde NICHT gespeichert. Bitte exportieren.', err);
      }
      throw new StorageError('write', `Speichern fehlgeschlagen: ${err.message}`, err);
    }
    this.lastRaw = json;
    this.state = next;
  }

  /**
   * Transactional inventory/config change. The mutator receives the current
   * state and returns the next one (must not mutate its input).
   * Inventory/config changes increase the revision.
   * @param {(s: import('../domain/types.js').Store) => import('../domain/types.js').Store} mutator
   * @param {{bumpRevision?: boolean, event?: object}} [opts]
   */
  commit(mutator, { bumpRevision = true, event = { type: 'commit' } } = {}) {
    const prev = this.state;
    const draft = mutator(prev);
    if (draft === prev) return prev;
    const next = { ...draft, schemaVersion: SCHEMA_VERSION, revision: bumpRevision ? prev.revision + 1 : prev.revision };
    this.#write(next);
    this.#emit({ ...event, prev });
    return next;
  }

  /** Export metadata – does not change the revision. */
  markFullExport(atIso) {
    return this.commit((s) => ({ ...s, lastFullExportRevision: s.revision, lastFullExportAt: atIso }), {
      bumpRevision: false,
      event: { type: 'export-meta' },
    });
  }

  /** Explicit, user-confirmed reset of blocked (corrupt) data. */
  forceReset(newStore = createEmptyStore()) {
    try {
      this.storage.setItem(this.key, JSON.stringify(newStore));
    } catch (err) {
      if (isQuotaError(err)) throw new StorageError('quota', 'Speicher voll', err);
      throw new StorageError('write', err.message, err);
    }
    this.lastRaw = JSON.stringify(newStore);
    this.state = newStore;
    this.blocked = null;
    this.#emit({ type: 'reset' });
  }

  /**
   * Handles a `storage` event from another tab.
   * @returns {boolean} true if a conflict was detected
   */
  handleStorageEvent(e) {
    if (e.key !== null && e.key !== this.key) return false;
    if (e.newValue === this.lastRaw) return false;
    if (this.blocked && this.blocked.reason !== 'conflict') return false;
    this.blocked = { reason: 'conflict', message: 'Daten wurden in einem anderen Tab geändert. Bitte neu laden.' };
    this.#emit({ type: 'conflict' });
    return true;
  }

  /** Approximate storage use in bytes (UTF-16). */
  sizeBytes() {
    return (this.lastRaw?.length ?? 0) * 2;
  }

  get sizeWarning() {
    return this.sizeBytes() > STORAGE_WARN_BYTES;
  }

  /** Unsaved changes since the last full backup export. */
  get hasUnexportedChanges() {
    const s = this.state;
    if (!s) return false;
    if (s.lastFullExportRevision === null) return s.lights.length > 0 || s.pendingCaptures.length > 0;
    return s.revision > s.lastFullExportRevision;
  }
}
