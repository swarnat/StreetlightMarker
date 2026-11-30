/**
 * GPS fix validation and direction-of-travel estimation (pure, no browser APIs).
 *
 * Priority (SPECIFICATION §6.2):
 *  1. native GPS heading when valid and movement is plausible
 *  2. bearing derived from sufficiently separated fixes
 *  3. last reliable heading held for at most maxHeldHeadingAgeMs (marked "held")
 *  4. otherwise no heading → capture disabled
 * Device orientation (compass) is deliberately never used.
 */
import { HEADING } from '../config/defaults.js';
import { angularDifference, haversineDistance, initialBearing, isValidCoordinate, normalizeBearing } from './geometry.js';

const MIN_PLAUSIBLE_TIMESTAMP = Date.UTC(2000, 0, 1);
const MAX_FUTURE_SKEW_MS = 60000;

/**
 * Validates a raw position (as delivered by the Geolocation API or a simulator).
 * @param {{latitude:number, longitude:number, accuracy:number, heading?:number|null, speed?:number|null, timestamp:number}} raw
 * @param {number} now Unix ms
 * @returns {{ok:true, fix:Fix} | {ok:false, reason:string}}
 */
export function validateFix(raw, now) {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'Keine Positionsdaten' };
  const { latitude, longitude, accuracy, timestamp } = raw;
  if (!isValidCoordinate({ latitude, longitude })) return { ok: false, reason: 'Ungültige Koordinaten' };
  if (!Number.isFinite(accuracy) || accuracy < 0) return { ok: false, reason: 'Ungültige Genauigkeit' };
  if (!Number.isFinite(timestamp) || timestamp < MIN_PLAUSIBLE_TIMESTAMP || timestamp > now + MAX_FUTURE_SKEW_MS) {
    return { ok: false, reason: 'Unplausibler Zeitstempel' };
  }
  const heading = raw.heading;
  const speed = raw.speed;
  return {
    ok: true,
    fix: {
      latitude,
      longitude,
      accuracy,
      // heading 0 is valid; null/NaN/undefined/Infinity are not
      heading: typeof heading === 'number' && Number.isFinite(heading) ? normalizeBearing(heading) : null,
      speed: typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed : null,
      timestamp,
    },
  };
}

/**
 * Circular (vector) mean of bearings. Returns null if the resultant vanishes.
 * @param {number[]} angles degrees
 * @param {number[]} [weights]
 */
export function circularMean(angles, weights) {
  if (!angles.length) return null;
  let s = 0;
  let c = 0;
  angles.forEach((a, i) => {
    const w = weights ? weights[i] : 1;
    const r = (a * Math.PI) / 180;
    s += w * Math.sin(r);
    c += w * Math.cos(r);
  });
  if (Math.hypot(s, c) < 1e-9) return null;
  return normalizeBearing((Math.atan2(s, c) * 180) / Math.PI);
}

/**
 * @typedef {{latitude:number, longitude:number, accuracy:number, heading:number|null, speed:number|null, timestamp:number}} Fix
 * @typedef {{heading:number, source:'native'|'derived'|'held', timestamp:number, ageMs:number}} HeadingEstimate
 */

export class HeadingEstimator {
  constructor(options = {}) {
    this.opts = { ...HEADING, ...options };
    this.reset();
  }

  reset() {
    /** @type {Fix[]} ring buffer (RAM only) */
    this.buffer = [];
    /** @type {{t:number, heading:number}[]} */
    this.samples = [];
    /** @type {{heading:number, source:'native'|'derived', timestamp:number}|null} */
    this.lastReliable = null;
    this.rejectedJumps = 0;
  }

  /** Latest accepted fix or null. */
  get latestFix() {
    return this.buffer.length ? this.buffer[this.buffer.length - 1] : null;
  }

  /**
   * Feeds a validated fix. Returns {accepted, jump}.
   * @param {Fix} fix
   */
  addFix(fix) {
    const prev = this.latestFix;
    if (prev && fix.timestamp <= prev.timestamp) return { accepted: false, jump: false };

    if (prev) {
      const dt = (fix.timestamp - prev.timestamp) / 1000;
      const d = haversineDistance(prev, fix);
      const tolerance = prev.accuracy + fix.accuracy;
      if (d > tolerance && d / dt > this.opts.maxPlausibleSpeed) {
        this.rejectedJumps += 1;
        if (this.rejectedJumps < 3) return { accepted: false, jump: true };
        // Persistent "jump": the receiver really relocated → restart derivation.
        this.buffer = [];
        this.samples = [];
      }
    }
    this.rejectedJumps = 0;

    this.buffer.push(fix);
    const cutoff = fix.timestamp - this.opts.bufferMs;
    while (this.buffer.length > this.opts.bufferMax || (this.buffer.length > 1 && this.buffer[0].timestamp < cutoff)) {
      this.buffer.shift();
    }

    const candidate = this.#candidateHeading(fix);
    if (candidate) this.#addSample(candidate.heading, candidate.source, fix.timestamp);
    return { accepted: true, jump: false };
  }

  /** Bearing from the most recent sufficiently distant earlier fix, or null. */
  #derivedBearing(fix) {
    for (let i = this.buffer.length - 2; i >= 0; i -= 1) {
      const q = this.buffer[i];
      if (fix.timestamp - q.timestamp < this.opts.minDerivedTimeMs) continue;
      const minDist = Math.max(this.opts.minDerivedDistance, (q.accuracy + fix.accuracy) / 2);
      const d = haversineDistance(q, fix);
      if (d >= minDist) return initialBearing(q, fix);
    }
    return null;
  }

  #candidateHeading(fix) {
    const speedKnown = fix.speed !== null;
    // Known speed below the threshold → treat as standstill (no new heading, held instead).
    if (speedKnown && fix.speed < this.opts.minNativeSpeed) return null;

    const derived = this.#derivedBearing(fix);
    if (fix.heading !== null) {
      // Movement plausible: via speed if available, otherwise proven by positions.
      if (speedKnown || derived !== null) return { heading: fix.heading, source: 'native' };
    }
    if (derived !== null) return { heading: derived, source: 'derived' };
    return null;
  }

  #addSample(heading, source, t) {
    const current = this.lastReliable?.heading;
    if (current !== undefined && angularDifference(current, heading) > this.opts.directionChangeDeg) {
      // Significant change of direction: do not carry the old direction forward.
      this.samples = [];
    }
    this.samples.push({ t, heading });
    const cutoff = t - this.opts.smoothingWindowMs;
    this.samples = this.samples.filter((s) => s.t >= cutoff);
    const smoothed = circularMean(this.samples.map((s) => s.heading)) ?? heading;
    this.lastReliable = { heading: smoothed, source, timestamp: t };
  }

  /**
   * Current direction of travel or null.
   * @param {number} now Unix ms
   * @param {number} maxHeldMs maximum age of a held heading
   * @returns {HeadingEstimate|null}
   */
  getHeading(now, maxHeldMs) {
    const r = this.lastReliable;
    if (!r) return null;
    const ageMs = Math.max(0, now - r.timestamp);
    const latest = this.latestFix;
    const fresh = Boolean(latest && latest.timestamp === r.timestamp);
    // A heading from the latest fix is limited by the position age check; an older
    // one is a "held" heading and limited by maxHeldMs.
    if (!fresh && ageMs > maxHeldMs) return null;
    if (fresh && ageMs > Math.max(maxHeldMs, this.opts.bufferMs)) return null;
    return { heading: r.heading, source: fresh ? r.source : 'held', timestamp: r.timestamp, ageMs };
  }
}
