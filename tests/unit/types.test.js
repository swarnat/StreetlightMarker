import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../../src/config/defaults.js';
import { validateSettings } from '../../src/domain/settings.js';
import { canDeleteType, captureLayout, countTypeReferences, generateTypeId, resolveCaptureType, typeDisplay } from '../../src/domain/types.js';
import { light, measurement, store } from './helpers.js';

const withTypes = (enabled, mutate = (t) => t) => {
  const s = createDefaultSettings();
  s.typeClassification.enabled = enabled;
  s.typeClassification.types = mutate(s.typeClassification.types);
  return s;
};

describe('type configuration', () => {
  it('is preconfigured and enabled initially (2 types → 4 buttons)', () => {
    const s = createDefaultSettings();
    expect(s.typeClassification.enabled).toBe(true);
    expect(s.typeClassification.types.map((t) => t.id)).toEqual(['standard', 'christmas_star']);
    expect(captureLayout(s).mode).toBe('grid');
    expect(resolveCaptureType(s, 'christmas_star')).toBe('christmas_star');
  });

  it('typing switched off → untyped capture', () => {
    const s = createDefaultSettings();
    s.typeClassification.enabled = false;
    expect(captureLayout(s).mode).toBe('untyped');
    expect(resolveCaptureType(s, 'christmas_star')).toBeNull();
  });

  it('layout: one type → single, two → grid, more → select', () => {
    expect(captureLayout(withTypes(true, (ts) => [ts[0], { ...ts[1], enabled: false }])).mode).toBe('single');
    expect(captureLayout(withTypes(true)).mode).toBe('grid');
    expect(captureLayout(withTypes(true, (ts) => [...ts, { id: 'led', name: 'LED', color: '#2563EB', icon: 'bolt', enabled: true, sortOrder: 2 }])).mode).toBe('select');
  });

  it('default type initializes the selection; requested active type wins', () => {
    const s = withTypes(true);
    s.typeClassification.defaultTypeId = 'christmas_star';
    expect(resolveCaptureType(s, null)).toBe('christmas_star');
    expect(resolveCaptureType(s, 'standard')).toBe('standard');
  });

  it('enabled classification requires an active valid default type', () => {
    expect(validateSettings(withTypes(true))).toEqual([]);
    expect(validateSettings(withTypes(true, (ts) => ts.map((t) => ({ ...t, enabled: false }))))).toContain('Bei aktiver Typisierung muss mindestens ein Typ aktiv sein');
    const s = withTypes(true, (ts) => [ts[0], { ...ts[1], enabled: false }]);
    s.typeClassification.defaultTypeId = 'christmas_star';
    expect(validateSettings(s)).toContain('Standardtyp muss ein aktiver Typ sein');
  });

  it('disabling keeps the full type configuration', () => {
    const s = withTypes(false);
    expect(validateSettings(s)).toEqual([]);
    expect(s.typeClassification.types).toHaveLength(2);
  });

  it('rejects unsafe icons, invalid colors and duplicate ids', () => {
    const s = withTypes(false, (ts) => [{ ...ts[0], icon: '<img onerror=alert(1)>' }, { ...ts[1], color: 'red' }, { ...ts[0] }]);
    const errors = validateSettings(s).join('\n');
    expect(errors).toMatch(/Symbol/);
    expect(errors).toMatch(/Farbe/);
    expect(errors).toMatch(/Doppelte Typ-ID/);
  });

  it('validates numeric ranges and dedup radii', () => {
    const s = createDefaultSettings();
    expect(validateSettings({ ...s, offsetLeftMeters: -1 })).not.toEqual([]);
    expect(validateSettings({ ...s, longitudinalOffsetMeters: 51 })).not.toEqual([]);
    expect(validateSettings({ ...s, longitudinalOffsetMeters: -50 })).toEqual([]);
    expect(validateSettings({ ...s, maxAccuracyMeters: 0 })).not.toEqual([]);
    expect(validateSettings({ ...s, dedup: { nearMeters: 9, reviewMeters: 8 } })).not.toEqual([]);
    expect(validateSettings({ ...s, dedup: { nearMeters: 3, reviewMeters: 31 } })).not.toEqual([]);
  });

  it('used types (incl. historical measurements) cannot be deleted', () => {
    const L = light({ typeId: null, measurements: [measurement({ typeId: 'christmas_star' })] });
    const st = store({ lights: [L] });
    expect(countTypeReferences(st, 'christmas_star')).toMatchObject({ lights: 0, measurements: 1 });
    expect(canDeleteType(st, 'christmas_star')).toBe(false);
    expect(canDeleteType(st, 'standard')).toBe(true);
  });

  it('generates immutable slug ids and displays unknown/untyped neutrally', () => {
    expect(generateTypeId('LED Laterne Groß', ['standard'])).toBe('led_laterne_gross');
    expect(generateTypeId('standard', ['standard'], () => 'abcd')).toBe('standard_abcd');
    const s = createDefaultSettings();
    expect(typeDisplay(s, null).name).toBe('Ohne Typ');
    expect(typeDisplay(s, 'gone').icon).toBe('question');
  });
});
