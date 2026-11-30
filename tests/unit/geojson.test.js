import { describe, expect, it } from 'vitest';
import { createDefaultSettings } from '../../src/config/defaults.js';
import { APP_MEMBER, NO_TYPE, buildFeatureCollection, exportFileName, parseImport, serialize } from '../../src/infrastructure/geojson.js';
import { validateStore } from '../../src/infrastructure/storage.js';
import { ORIGIN, light, measurement, offset, store } from './helpers.js';
import fixture from '../fixtures/generic-points.json';

function sample() {
  const settings = createDefaultSettings();
  const A = { ...light({ typeId: 'christmas_star' }), note: 'Rathaus' };
  const B = light({ position: offset(ORIGIN, 0, 30) });
  return store({ settings, lights: [A, B], pendingCaptures: [measurement({ position: offset(ORIGIN, 0, 2) })], distinctPairs: [[A.id, B.id]], revision: 7 });
}

describe('GeoJSON export', () => {
  it('produces a FeatureCollection with [lon, lat], one feature per light, id = stable id', () => {
    const s = sample();
    const fc = buildFeatureCollection(s);
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(2);
    expect(fc.crs).toBeUndefined();
    const f = fc.features[0];
    expect(f.id).toBe(s.lights[0].id);
    expect(f.geometry).toEqual({ type: 'Point', coordinates: [s.lights[0].position.longitude, s.lights[0].position.latitude] });
    expect(f.properties).toMatchObject({
      type: 'street_lamp',
      lamp_type: 'christmas_star',
      lamp_type_name: 'Laterne mit Weihnachtsstern',
      'marker-color': '#DC2626',
      'marker-symbol': 'star',
      measurement_count: 1,
      gps_accuracy_best: 4,
      manually_adjusted: false,
      note: 'Rathaus',
    });
    expect(f.properties.measurements).toHaveLength(1);
  });

  it('untyped lights get null type fields', () => {
    const f = buildFeatureCollection(sample()).features[1];
    expect(f.properties.lamp_type).toBeNull();
    expect(f.properties.lamp_type_name).toBeNull();
  });

  it('never exports open captures as confirmed features', () => {
    const s = sample();
    const fc = buildFeatureCollection(s, { full: true });
    const ids = fc.features.map((f) => f.id);
    expect(ids).not.toContain(s.pendingCaptures[0].id);
    expect(fc[APP_MEMBER].pendingCaptures).toHaveLength(1);
  });

  it('filters by type (incl. "no type"); filtered export is not a full backup', () => {
    const s = sample();
    expect(buildFeatureCollection(s, { typeIds: ['christmas_star'], full: true }).features).toHaveLength(1);
    expect(buildFeatureCollection(s, { typeIds: [NO_TYPE] }).features[0].properties.lamp_type).toBeNull();
    expect(buildFeatureCollection(s, { typeIds: ['christmas_star'], full: true })[APP_MEMBER]).toBeUndefined();
  });

  it('full export → import round-trip is lossless', () => {
    const s = sample();
    const parsed = parseImport(serialize(buildFeatureCollection(s, { full: true })));
    expect(parsed.ok).toBe(true);
    expect(parsed.kind).toBe('backup');
    expect(validateStore(parsed.store)).toEqual([]);
    expect(parsed.store.lights).toEqual(s.lights);
    expect(parsed.store.settings).toEqual(s.settings);
    expect(parsed.store.distinctPairs).toEqual(s.distinctPairs);
    expect(parsed.store.pendingCaptures).toEqual(s.pendingCaptures);
    expect(parsed.summary).toMatchObject({ lights: 2, measurements: 2, pending: 1 });
  });

  it('file name pattern', () => {
    expect(exportFileName(new Date(2026, 10, 30, 14, 3, 9))).toBe('streetlights_2026-11-30_140309.geojson');
  });
});

describe('GeoJSON import', () => {
  it('rejects invalid files', () => {
    expect(parseImport('nope').ok).toBe(false);
    expect(parseImport('{"type":"Feature"}').ok).toBe(false);
    expect(parseImport(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }] })).ok).toBe(false);
    const fc = buildFeatureCollection(sample(), { full: true });
    fc[APP_MEMBER].schemaVersion = 99;
    expect(parseImport(JSON.stringify(fc)).errors[0]).toMatch(/neuerer/);
    const broken = buildFeatureCollection(sample(), { full: true });
    broken.features[0].properties.measurements = 'x';
    expect(parseImport(JSON.stringify(broken)).ok).toBe(false);
  });

  it('imports generic point collections without inventing types', () => {
    let n = 0;
    const r = parseImport(JSON.stringify(fixture), { knownTypeIds: ['standard'], idGen: () => `gen-${++n}` });
    expect(r.ok).toBe(true);
    expect(r.kind).toBe('generic');
    expect(r.lights).toHaveLength(3);
    expect(r.lights[0]).toMatchObject({ id: 'osm-1', typeId: 'standard', note: 'Laterne Markt' });
    expect(r.lights[1].typeId).toBeNull(); // unknown type dropped, not invented
    expect(r.summary.unknownTypes).toBe(1);
    expect(r.lights[2].id).toBe('gen-1');
    expect(r.lights[0].position).toEqual({ latitude: 50.7448, longitude: 12.6752 });
  });
});
