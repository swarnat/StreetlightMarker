/**
 * Street light objects and pure inventory (store) operations.
 * Every function returns new objects; inputs are never mutated.
 */
import { MAX_AUTO_POSITION_SHIFT } from '../config/defaults.js';
import { fromLocalMeters, haversineDistance, toLocalMeters } from './geometry.js';

/** Weight of a measurement: 1 / max(accuracy, 3)^2 – bounded so no single fix dominates unboundedly. */
export const measurementWeight = (m) => 1 / Math.max(Number.isFinite(m.source?.accuracy) ? m.source.accuracy : 50, 3) ** 2;

/**
 * Creates a new light from its first measurement.
 * @param {import('./types.js').Measurement} m
 * @returns {import('./types.js').StreetLight}
 */
export function createLight(m, { id, now }) {
  const ts = new Date(now).toISOString();
  return {
    id,
    position: { ...m.position },
    typeId: m.observedTypeId ?? null,
    typeUpdatedAt: m.observedTypeId ? ts : null,
    createdAt: ts,
    updatedAt: ts,
    measurements: [m],
    manuallyAdjusted: false,
    note: '',
  };
}

/**
 * Weighted position estimate from plausible measurements (within `plausibleMeters`
 * of the current position). Uses local metric coordinates.
 * @returns {import('./types.js').Coordinate|null}
 */
export function estimatePosition(light, plausibleMeters = 15) {
  const ref = light.position;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (const m of light.measurements) {
    if (haversineDistance(ref, m.position) > plausibleMeters) continue;
    const w = measurementWeight(m);
    const xy = toLocalMeters(ref, m.position);
    sx += w * xy.x;
    sy += w * xy.y;
    sw += w;
  }
  if (sw === 0) return null;
  return fromLocalMeters(ref, { x: sx / sw, y: sy / sw });
}

/** True if the automatic estimate would move a (not manually placed) light suspiciously far. */
export function positionReviewNeeded(light, plausibleMeters = 15) {
  if (light.manuallyAdjusted) return false;
  const est = estimatePosition(light, plausibleMeters);
  return est !== null && haversineDistance(est, light.position) > MAX_AUTO_POSITION_SHIFT;
}

/**
 * Type relation between an existing light and a new observation (§10.3).
 * @returns {'same'|'keep'|'adopt'|'conflict'}
 */
export function typeRelation(lightTypeId, observedTypeId) {
  if (observedTypeId == null) return 'keep';
  if (lightTypeId == null) return 'adopt';
  return lightTypeId === observedTypeId ? 'same' : 'conflict';
}

/**
 * Assigns a measurement to a light.
 * @param {object} opts
 * @param {number} opts.now
 * @param {'keep'|'adopt'} [opts.typeResolution] required on a type conflict
 * @param {number} [opts.plausibleMeters]
 * @returns {{light: import('./types.js').StreetLight, positionReview: boolean}}
 */
export function assignMeasurement(light, m, { now, typeResolution, plausibleMeters = 15 }) {
  if (light.measurements.some((x) => x.id === m.id)) return { light, positionReview: false };
  const ts = new Date(now).toISOString();
  const next = { ...light, measurements: [...light.measurements, m], updatedAt: ts };

  const rel = typeRelation(light.typeId, m.observedTypeId);
  if (rel === 'adopt' || (rel === 'conflict' && typeResolution === 'adopt')) {
    next.typeId = m.observedTypeId;
    next.typeUpdatedAt = ts;
  } else if (rel === 'conflict' && typeResolution !== 'keep') {
    throw new Error('Typkonflikt muss explizit aufgelöst werden');
  }

  let positionReview = false;
  if (!light.manuallyAdjusted) {
    const est = estimatePosition(next, plausibleMeters);
    if (est) {
      if (haversineDistance(est, light.position) <= MAX_AUTO_POSITION_SHIFT) next.position = est;
      else positionReview = true; // do not move automatically; flagged for manual review
    }
  }
  return { light: next, positionReview };
}

export function setLightType(light, typeId, now) {
  if (light.typeId === typeId) return light;
  const ts = new Date(now).toISOString();
  return { ...light, typeId, typeUpdatedAt: ts, updatedAt: ts };
}

export function setLightNote(light, note, now) {
  if (light.note === note) return light;
  return { ...light, note, updatedAt: new Date(now).toISOString() };
}

/** Manual position correction – persists across further measurements. */
export function moveLight(light, position, now) {
  return { ...light, position: { ...position }, manuallyAdjusted: true, updatedAt: new Date(now).toISOString() };
}

/** Accepts the computed estimate (explicit user action after a position review flag). */
export function applyEstimate(light, now, plausibleMeters = 15) {
  const est = estimatePosition(light, plausibleMeters);
  if (!est) return light;
  return { ...light, position: est, manuallyAdjusted: false, updatedAt: new Date(now).toISOString() };
}

/**
 * Merges `other` into `keep` (keeps keep.id). Measurements are united by id.
 * @param {object} o
 * @param {string|null} o.typeId resolved type
 * @param {'keep'|'other'|'estimate'} o.position which position to use
 */
export function mergeLights(keep, other, { typeId, position, now, plausibleMeters = 15 }) {
  const ts = new Date(now).toISOString();
  const byId = new Map();
  for (const m of [...keep.measurements, ...other.measurements]) if (!byId.has(m.id)) byId.set(m.id, m);
  const measurements = [...byId.values()].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const notes = [keep.note, other.note].map((n) => (n ?? '').trim()).filter(Boolean);
  const merged = {
    ...keep,
    measurements,
    typeId,
    typeUpdatedAt: typeId === keep.typeId ? keep.typeUpdatedAt : ts,
    createdAt: keep.createdAt < other.createdAt ? keep.createdAt : other.createdAt,
    updatedAt: ts,
    note: [...new Set(notes)].join('\n'),
  };
  if (position === 'other') {
    merged.position = { ...other.position };
    merged.manuallyAdjusted = other.manuallyAdjusted;
  } else if (position === 'estimate') {
    const midRef = { ...merged, position: keep.position, manuallyAdjusted: false };
    merged.position = estimatePosition(midRef, plausibleMeters + haversineDistance(keep.position, other.position)) ?? keep.position;
    merged.manuallyAdjusted = false;
  } else {
    merged.manuallyAdjusted = keep.manuallyAdjusted;
  }
  return merged;
}

/* ---------- store-level operations ---------- */

export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function normalizePairs(pairs) {
  const seen = new Set();
  const out = [];
  for (const [a, b] of pairs) {
    if (a === b) continue;
    const k = pairKey(a, b);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a < b ? [a, b] : [b, a]);
  }
  return out;
}

export function upsertLight(store, light) {
  const idx = store.lights.findIndex((l) => l.id === light.id);
  const lights = [...store.lights];
  if (idx === -1) lights.push(light);
  else lights[idx] = light;
  return { ...store, lights };
}

export function removeLight(store, lightId) {
  return {
    ...store,
    lights: store.lights.filter((l) => l.id !== lightId),
    distinctPairs: store.distinctPairs.filter(([a, b]) => a !== lightId && b !== lightId),
  };
}

export function addPending(store, m) {
  if (store.pendingCaptures.some((p) => p.id === m.id)) return store;
  return { ...store, pendingCaptures: [...store.pendingCaptures, m] };
}

export function removePending(store, measurementId) {
  return { ...store, pendingCaptures: store.pendingCaptures.filter((p) => p.id !== measurementId) };
}

export function markDistinct(store, a, b) {
  return { ...store, distinctPairs: normalizePairs([...store.distinctPairs, [a, b]]) };
}

/** Replaces both lights by the merged one and rewrites distinctPairs references. */
export function applyMerge(store, merged, removedId) {
  const lights = store.lights.filter((l) => l.id !== removedId).map((l) => (l.id === merged.id ? merged : l));
  const distinctPairs = normalizePairs(
    store.distinctPairs.map(([a, b]) => [a === removedId ? merged.id : a, b === removedId ? merged.id : b]),
  );
  return { ...store, lights, distinctPairs };
}

/** Whether an id is already used anywhere (technical idempotency of a capture). */
export function measurementExists(store, id) {
  return store.pendingCaptures.some((m) => m.id === id) || store.lights.some((l) => l.measurements.some((m) => m.id === id));
}
