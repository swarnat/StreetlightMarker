import { describe, expect, it } from 'vitest';
import { HeadingEstimator, circularMean, validateFix } from '../../src/domain/heading.js';
import { destinationPoint } from '../../src/domain/geometry.js';
import { ORIGIN, T0 } from './helpers.js';

const fix = (p, t, extra = {}) => ({ latitude: p.latitude, longitude: p.longitude, accuracy: 4, heading: null, speed: null, timestamp: t, ...extra });

/** Drive along `bearing` with `speed` m/s, one fix per second. */
function drive(est, { start = ORIGIN, bearing, speed, seconds, t0 = T0, native = false }) {
  let p = start;
  let t = t0;
  for (let i = 0; i < seconds; i += 1) {
    est.addFix(fix(p, t, native ? { heading: bearing, speed } : { speed: native === null ? null : speed }));
    p = destinationPoint(p, bearing, speed);
    t += 1000;
  }
  return { p, t };
}

describe('validateFix', () => {
  it('accepts heading 0 as valid', () => {
    const v = validateFix(fix(ORIGIN, T0, { heading: 0, speed: 3 }), T0);
    expect(v.ok).toBe(true);
    expect(v.fix.heading).toBe(0);
  });
  it('treats null and NaN heading as invalid (null)', () => {
    expect(validateFix(fix(ORIGIN, T0, { heading: null }), T0).fix.heading).toBeNull();
    expect(validateFix(fix(ORIGIN, T0, { heading: NaN }), T0).fix.heading).toBeNull();
  });
  it('normalizes speed to m/s or null', () => {
    expect(validateFix(fix(ORIGIN, T0, { speed: NaN }), T0).fix.speed).toBeNull();
    expect(validateFix(fix(ORIGIN, T0, { speed: -1 }), T0).fix.speed).toBeNull();
    expect(validateFix(fix(ORIGIN, T0, { speed: 0 }), T0).fix.speed).toBe(0);
  });
  it('rejects invalid coordinates, accuracy and timestamps', () => {
    expect(validateFix(fix({ latitude: 91, longitude: 0 }, T0), T0).ok).toBe(false);
    expect(validateFix(fix({ latitude: NaN, longitude: 0 }, T0), T0).ok).toBe(false);
    expect(validateFix(fix(ORIGIN, T0, { accuracy: -1 }), T0).ok).toBe(false);
    expect(validateFix(fix(ORIGIN, T0, { accuracy: Infinity }), T0).ok).toBe(false);
    expect(validateFix(fix(ORIGIN, 0), T0).ok).toBe(false);
    expect(validateFix(fix(ORIGIN, T0 + 3600_000), T0).ok).toBe(false);
  });
});

describe('circularMean', () => {
  it('smooths 359° and 1° to 0°, not 180°', () => {
    const m = circularMean([359, 1]);
    expect(Math.min(m, 360 - m)).toBeLessThan(1e-9);
  });
  it('returns null for opposite angles', () => {
    expect(circularMean([0, 180])).toBeNull();
  });
});

describe('HeadingEstimator', () => {
  it('uses native heading when moving fast enough', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0, { heading: 0, speed: 10 }));
    const h = est.getHeading(T0, 10000);
    expect(h.source).toBe('native');
    expect(h.heading).toBe(0);
  });

  it('ignores native heading when speed is below 1.5 m/s (standstill → no heading)', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0, { heading: 45, speed: 0.3 }));
    expect(est.getHeading(T0, 10000)).toBeNull();
  });

  it('derives a bearing from separated fixes when no native heading exists', () => {
    const est = new HeadingEstimator();
    drive(est, { bearing: 90, speed: 4, seconds: 4, native: null });
    const h = est.getHeading(T0 + 3000, 10000);
    expect(h.source).toBe('derived');
    expect(Math.abs(h.heading - 90)).toBeLessThan(0.5);
  });

  it('does not derive a bearing from tiny movements below 5 m', () => {
    const est = new HeadingEstimator();
    drive(est, { bearing: 90, speed: 0.5, seconds: 5, native: null });
    expect(est.getHeading(T0 + 4000, 10000)).toBeNull();
  });

  it('smooths 359°/1° native headings circularly', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0, { heading: 359, speed: 10 }));
    est.addFix(fix(destinationPoint(ORIGIN, 0, 10), T0 + 1000, { heading: 1, speed: 10 }));
    const h = est.getHeading(T0 + 1000, 10000).heading;
    expect(Math.min(h, 360 - h)).toBeLessThan(0.01);
  });

  it('detects a reversal and does not carry the old direction forward', () => {
    const est = new HeadingEstimator();
    const { p, t } = drive(est, { bearing: 0, speed: 10, seconds: 3, native: true });
    est.addFix(fix(p, t, { heading: 180, speed: 10 }));
    expect(est.getHeading(t, 10000).heading).toBe(180);
  });

  it('holds the last heading during a short standstill, marked as held, max 10 s', () => {
    const est = new HeadingEstimator();
    const { p, t } = drive(est, { bearing: 30, speed: 10, seconds: 3, native: true });
    est.addFix(fix(p, t, { heading: null, speed: 0 }));
    const held = est.getHeading(t, 10000);
    expect(held.source).toBe('held');
    expect(held.heading).toBeCloseTo(30, 6);
    expect(est.getHeading(t - 1000 + 10000, 10000)).not.toBeNull();
    expect(est.getHeading(t - 1000 + 10001, 10000)).toBeNull();
  });

  it('rejects implausible GPS jumps', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0, { heading: 0, speed: 10 }));
    const r = est.addFix(fix(destinationPoint(ORIGIN, 0, 5000), T0 + 1000, { heading: 0, speed: 10 }));
    expect(r.jump).toBe(true);
    expect(r.accepted).toBe(false);
    expect(est.latestFix.timestamp).toBe(T0);
  });

  it('ignores out-of-order (stale) fixes', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0 + 2000, { heading: 0, speed: 10 }));
    expect(est.addFix(fix(ORIGIN, T0 + 1000, { heading: 90, speed: 10 })).accepted).toBe(false);
  });

  it('returns null for outdated data', () => {
    const est = new HeadingEstimator();
    est.addFix(fix(ORIGIN, T0, { heading: 10, speed: 10 }));
    expect(est.getHeading(T0 + 60_000, 10000)).toBeNull();
  });

  it('keeps the ring buffer bounded', () => {
    const est = new HeadingEstimator();
    drive(est, { bearing: 0, speed: 2, seconds: 100, native: true });
    expect(est.buffer.length).toBeLessThanOrEqual(60);
    expect(est.buffer.at(-1).timestamp - est.buffer[0].timestamp).toBeLessThanOrEqual(15000);
  });
});
