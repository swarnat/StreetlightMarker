/**
 * Deduplication – core function (SPECIFICATION §10). Pure functions.
 *
 * Compares computed lamp positions (never vehicle positions). Side and heading
 * are never hard exclusion criteria, so an opposite-direction pass matches.
 * Map/type filters are never applied here.
 */
import { AUTO_ASSIGN_MAX_ACCURACY } from '../config/defaults.js';
import { haversineDistance } from './geometry.js';
import { pairKey, typeRelation } from './streetlights.js';

/**
 * All lights within `radius` of `position`, sorted by distance (linear scan – sufficient for single captures).
 * @returns {{light: import('./types.js').StreetLight, distance:number}[]}
 */
export function findCandidates(position, lights, radius) {
  const out = [];
  for (const light of lights) {
    const distance = haversineDistance(position, light.position);
    if (distance <= radius) out.push({ light, distance });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Other open captures within `radius` of a measurement. */
export function findPendingCandidates(measurement, pending, radius) {
  const out = [];
  for (const p of pending) {
    if (p.id === measurement.id) continue;
    const distance = haversineDistance(measurement.position, p.position);
    if (distance <= radius) out.push({ measurement: p, distance });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

const hasGoodMeasurement = (light) => light.measurements.some((m) => m.source?.accuracy <= AUTO_ASSIGN_MAX_ACCURACY);

/**
 * Decision for a new measurement (§10.2).
 * @param {import('./types.js').Measurement} measurement
 * @param {import('./types.js').Store} store
 * @returns {{action:'create'} |
 *   {action:'assign', lightId:string, distance:number} |
 *   {action:'review', reasons:string[], candidates:{lightId:string, distance:number}[], pendingCandidates:{measurementId:string, distance:number}[]}}
 */
export function decideCapture(measurement, store) {
  const { nearMeters, reviewMeters } = store.settings.dedup;
  const candidates = findCandidates(measurement.position, store.lights, reviewMeters);
  const pendingCandidates = findPendingCandidates(measurement, store.pendingCaptures, reviewMeters);

  const summary = () => ({
    candidates: candidates.map((c) => ({ lightId: c.light.id, distance: c.distance })),
    pendingCandidates: pendingCandidates.map((c) => ({ measurementId: c.measurement.id, distance: c.distance })),
  });

  if (candidates.length === 0) {
    if (pendingCandidates.length === 0) return { action: 'create' };
    return { action: 'review', reasons: ['Offene Erfassung in der Nähe'], ...summary() };
  }

  const reasons = [];
  const near = candidates.filter((c) => c.distance <= nearMeters);
  if (near.length === 0) reasons.push(`Laterne im Prüfbereich (${candidates[0].distance.toFixed(1)} m)`);
  if (candidates.length > 1) reasons.push(`Mehrere Kandidaten (${candidates.length})`);
  const first = candidates[0];
  if (!(measurement.source.accuracy <= AUTO_ASSIGN_MAX_ACCURACY)) {
    reasons.push(`GPS-Genauigkeit unzureichend (±${measurement.source.accuracy.toFixed(1)} m)`);
  } else if (!hasGoodMeasurement(first.light)) {
    reasons.push('Bestehende Laterne ohne genaue Messung');
  }
  if (typeRelation(first.light.typeId, measurement.observedTypeId) === 'conflict') reasons.push('Typkonflikt');
  if (pendingCandidates.length > 0) reasons.push('Offene Erfassung in der Nähe');

  if (reasons.length === 0) return { action: 'assign', lightId: first.light.id, distance: first.distance };
  return { action: 'review', reasons, ...summary() };
}

/**
 * Candidate pairs for the retrospective duplicate search (§10.5). Uses a
 * latitude sweep (O(n log n) average) instead of comparing all pairs.
 * Pairs marked as distinct are skipped. No transitive clustering.
 * @returns {{a:string, b:string, distance:number}[]}
 */
export function findDuplicatePairs(lights, reviewMeters, distinctPairs = []) {
  const distinct = new Set(distinctPairs.map(([a, b]) => pairKey(a, b)));
  const sorted = [...lights].sort((x, y) => x.position.latitude - y.position.latitude);
  const dLat = (reviewMeters / 111195) * 1.01 + 1e-9;
  const pairs = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const a = sorted[i];
    for (let j = i + 1; j < sorted.length; j += 1) {
      const b = sorted[j];
      if (b.position.latitude - a.position.latitude > dLat) break;
      if (distinct.has(pairKey(a.id, b.id))) continue;
      const distance = haversineDistance(a.position, b.position);
      if (distance <= reviewMeters) pairs.push({ a: a.id, b: b.id, distance });
    }
  }
  return pairs.sort((p, q) => p.distance - q.distance);
}
