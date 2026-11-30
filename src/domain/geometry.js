/**
 * Pure spherical geometry on WGS84 coordinates (spherical earth model, R = 6371000 m).
 * All bearings: degrees from geographic north, clockwise, normalized to [0, 360).
 */
import { EARTH_RADIUS_M } from '../config/defaults.js';

const toRad = (deg) => (deg * Math.PI) / 180;
const toDeg = (rad) => (rad * 180) / Math.PI;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Normalize any finite angle to [0, 360). */
export function normalizeBearing(deg) {
  const r = deg % 360;
  const n = r < 0 ? r + 360 : r;
  return n === 360 || Object.is(n, -0) ? 0 : n;
}

/** Normalize longitude to [-180, 180). */
export function normalizeLongitude(lon) {
  if (lon >= -180 && lon < 180) return lon;
  const n = ((((lon + 180) % 360) + 360) % 360) - 180;
  return Object.is(n, -0) ? 0 : n;
}

/** Smallest absolute difference between two bearings (0…180). */
export function angularDifference(a, b) {
  const d = Math.abs(normalizeBearing(a) - normalizeBearing(b));
  return d > 180 ? 360 - d : d;
}

export function isValidCoordinate(c) {
  return (
    c != null &&
    Number.isFinite(c.latitude) &&
    Number.isFinite(c.longitude) &&
    c.latitude >= -90 &&
    c.latitude <= 90 &&
    c.longitude >= -180 &&
    c.longitude <= 180
  );
}

/** Great-circle distance in metres (haversine), arguments numerically bounded. */
export function haversineDistance(a, b) {
  const φ1 = toRad(a.latitude);
  const φ2 = toRad(b.latitude);
  const Δφ = φ2 - φ1;
  const Δλ = toRad(normalizeLongitude(b.longitude - a.longitude));
  const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(clamp(h, 0, 1)));
}

/** Initial bearing (forward azimuth) from a to b in degrees [0, 360). */
export function initialBearing(a, b) {
  const φ1 = toRad(a.latitude);
  const φ2 = toRad(b.latitude);
  const Δλ = toRad(b.longitude - a.longitude);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return normalizeBearing(toDeg(Math.atan2(y, x)));
}

/**
 * Destination point given start, bearing (deg) and distance (m).
 * δ = d/R; φ2 = asin(sinφ1·cosδ + cosφ1·sinδ·cosθ);
 * λ2 = λ1 + atan2(sinθ·sinδ·cosφ1, cosδ − sinφ1·sinφ2)
 */
export function destinationPoint(start, bearingDeg, distanceM) {
  if (distanceM === 0) return { latitude: start.latitude, longitude: normalizeLongitude(start.longitude) };
  const δ = distanceM / EARTH_RADIUS_M;
  const θ = toRad(bearingDeg);
  const φ1 = toRad(start.latitude);
  const λ1 = toRad(start.longitude);
  const sinφ2 = clamp(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ), -1, 1);
  const φ2 = Math.asin(sinφ2);
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * sinφ2);
  return { latitude: toDeg(φ2), longitude: normalizeLongitude(toDeg(λ2)) };
}

/** Bearing pointing to the given side of the direction of travel. */
export function sideBearing(heading, side) {
  return side === 'left' ? (normalizeBearing(heading) + 270) % 360 : (normalizeBearing(heading) + 90) % 360;
}

/**
 * Estimated lamp position: first an optional longitudinal correction along the
 * heading (negative = against the direction of travel), then the lateral offset.
 */
export function computeLampPosition(origin, heading, side, lateralMeters, longitudinalMeters = 0) {
  let p = origin;
  if (longitudinalMeters !== 0) {
    p = destinationPoint(p, longitudinalMeters >= 0 ? heading : normalizeBearing(heading + 180), Math.abs(longitudinalMeters));
  }
  return destinationPoint(p, sideBearing(heading, side), lateralMeters);
}

/**
 * Local equirectangular projection around a reference point – accurate enough for
 * the metre-scale distances used in averaging.
 */
export function toLocalMeters(ref, p) {
  const k = (Math.PI / 180) * EARTH_RADIUS_M;
  return {
    x: normalizeLongitude(p.longitude - ref.longitude) * k * Math.cos(toRad(ref.latitude)),
    y: (p.latitude - ref.latitude) * k,
  };
}

export function fromLocalMeters(ref, xy) {
  const k = (Math.PI / 180) * EARTH_RADIUS_M;
  const cos = Math.cos(toRad(ref.latitude)) || 1e-12;
  return {
    latitude: clamp(ref.latitude + xy.y / k, -90, 90),
    longitude: normalizeLongitude(ref.longitude + xy.x / (k * cos)),
  };
}
