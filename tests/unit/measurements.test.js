import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../../src/config/defaults.js';
import { haversineDistance } from '../../src/domain/geometry.js';
import { createMeasurement, evaluateReadiness } from '../../src/domain/measurements.js';
import { ORIGIN, T0 } from './helpers.js';

const fix = { ...ORIGIN, accuracy: 4, heading: 0, speed: 10, timestamp: T0 };
const heading = { heading: 0, source: 'native', timestamp: T0, ageMs: 0 };

describe('readiness', () => {
  const settings = createDefaultSettings();
  it('ok with fresh accurate fix and heading', () => {
    expect(evaluateReadiness({ fix, heading, settings, now: T0 + 500 }).ok).toBe(true);
  });
  it('blocks without GPS, stale fix, poor accuracy or missing heading', () => {
    expect(evaluateReadiness({ fix: null, heading: null, settings, now: T0 }).reasons).toContain('Noch keine GPS-Position');
    expect(evaluateReadiness({ fix, heading, settings, now: T0 + 3001 }).reasons[0]).toMatch(/veraltet/);
    expect(evaluateReadiness({ fix: { ...fix, accuracy: 16 }, heading, settings, now: T0 }).reasons[0]).toMatch(/ungenau/);
    expect(evaluateReadiness({ fix, heading: null, settings, now: T0 }).reasons).toContain('Keine zuverlässige Fahrtrichtung');
    expect(evaluateReadiness({ fix, heading, settings, now: T0, gpsActive: false }).ok).toBe(false);
  });
});

describe('createMeasurement', () => {
  const settings = createDefaultSettings();
  it('creates an immutable snapshot with source data and used settings', () => {
    const m = createMeasurement({ fix, heading, side: 'left', typeId: null, settings, now: T0 + 200, id: 'm1' });
    expect(Object.isFrozen(m)).toBe(true);
    expect(Object.isFrozen(m.source)).toBe(true);
    expect(m).toMatchObject({ id: 'm1', side: 'left', offsetMeters: 7, longitudinalOffsetMeters: 0, extrapolationMeters: 0, observedTypeId: null });
    expect(m.source).toMatchObject({ accuracy: 4, heading: 0, headingSource: 'native', speed: 10, timestamp: T0 });
    expect(m.capturedAt).toBe(new Date(T0 + 200).toISOString());
    expect(haversineDistance(ORIGIN, m.position)).toBeCloseTo(7, 6);
    expect(() => {
      m.position.latitude = 0;
    }).toThrow();
  });

  it('extrapolation is off by default and bounded to 1 s when on', () => {
    const on = { ...settings, extrapolationEnabled: true };
    const m = createMeasurement({ fix, heading, side: 'right', typeId: null, settings: on, now: T0 + 5000, id: 'm2' });
    expect(m.extrapolationMeters).toBe(10);
    expect(m.source.latitude).toBe(ORIGIN.latitude); // original GPS kept
    const held = createMeasurement({ fix, heading: { ...heading, source: 'held' }, side: 'right', typeId: null, settings: on, now: T0 + 500, id: 'm3' });
    expect(held.extrapolationMeters).toBe(0);
  });

  it('rejects invalid sides', () => {
    expect(() => createMeasurement({ fix, heading, side: 'up', typeId: null, settings, now: T0, id: 'x' })).toThrow();
  });
});
