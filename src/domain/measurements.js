/**
 * Capture readiness and immutable measurement snapshots (SPECIFICATION §6.3, §7).
 */
import { MAX_EXTRAPOLATION_S, HEADING } from '../config/defaults.js';
import { computeLampPosition, destinationPoint } from './geometry.js';

/**
 * Evaluates whether a capture is currently allowed. Re-evaluated on every
 * GPS event, by a timer and immediately on button press.
 * @returns {{ok:boolean, reasons:string[], positionAgeMs:number|null}}
 */
export function evaluateReadiness({ fix, heading, settings, now, gpsActive = true }) {
  const reasons = [];
  if (!gpsActive) reasons.push('GPS ist nicht gestartet');
  if (!fix) {
    if (gpsActive) reasons.push('Noch keine GPS-Position');
    return { ok: false, reasons, positionAgeMs: null };
  }
  const positionAgeMs = Math.max(0, now - fix.timestamp);
  if (positionAgeMs > settings.maxPositionAgeMs) {
    reasons.push(`GPS-Position veraltet (${(positionAgeMs / 1000).toFixed(1)} s)`);
  }
  if (fix.accuracy > settings.maxAccuracyMeters) {
    reasons.push(`GPS zu ungenau (±${Math.round(fix.accuracy)} m > ${settings.maxAccuracyMeters} m)`);
  }
  if (!heading) reasons.push('Keine zuverlässige Fahrtrichtung');
  else if (heading.source === 'held' && heading.ageMs > settings.maxHeldHeadingAgeMs) {
    reasons.push('Gehaltene Fahrtrichtung zu alt');
  }
  return { ok: reasons.length === 0, reasons, positionAgeMs };
}

function deepFreeze(o) {
  Object.values(o).forEach((v) => {
    if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v);
  });
  return Object.freeze(o);
}

/**
 * Creates the immutable snapshot of one button press.
 * @param {object} p
 * @param {import('./heading.js').Fix} p.fix
 * @param {import('./heading.js').HeadingEstimate} p.heading
 * @param {'left'|'right'} p.side
 * @param {string|null} p.typeId
 * @param {import('./types.js').Settings} p.settings
 * @param {number} p.now Unix ms of the button press
 * @param {string} p.id unique measurement id
 * @returns {import('./types.js').Measurement}
 */
export function createMeasurement({ fix, heading, side, typeId, settings, now, id }) {
  if (side !== 'left' && side !== 'right') throw new Error(`Ungültige Seite: ${side}`);
  const offset = side === 'left' ? settings.offsetLeftMeters : settings.offsetRightMeters;
  const longitudinal = settings.longitudinalOffsetMeters;

  // Optional bounded extrapolation to the moment of the button press.
  let extrapolationMeters = 0;
  let origin = { latitude: fix.latitude, longitude: fix.longitude };
  if (
    settings.extrapolationEnabled &&
    fix.speed !== null &&
    fix.speed >= HEADING.minNativeSpeed &&
    heading.source !== 'held'
  ) {
    const dt = Math.min(MAX_EXTRAPOLATION_S, Math.max(0, (now - fix.timestamp) / 1000));
    extrapolationMeters = Math.round(fix.speed * dt * 100) / 100;
    if (extrapolationMeters > 0) origin = destinationPoint(origin, heading.heading, extrapolationMeters);
  }

  const position = computeLampPosition(origin, heading.heading, side, offset, longitudinal);
  return deepFreeze({
    id,
    capturedAt: new Date(now).toISOString(),
    position: { latitude: position.latitude, longitude: position.longitude },
    side,
    observedTypeId: typeId ?? null,
    source: {
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy: fix.accuracy,
      timestamp: fix.timestamp,
      heading: heading.heading,
      headingSource: heading.source,
      speed: fix.speed,
    },
    offsetMeters: offset,
    longitudinalOffsetMeters: longitudinal,
    extrapolationMeters,
  });
}

/** Best (smallest) GPS accuracy of a list of measurements or null. */
export function bestAccuracy(measurements) {
  let best = null;
  for (const m of measurements) {
    const a = m?.source?.accuracy;
    if (Number.isFinite(a) && (best === null || a < best)) best = a;
  }
  return best;
}
