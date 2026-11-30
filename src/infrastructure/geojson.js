/**
 * GeoJSON export (RFC 7946) and restore (SPECIFICATION §13).
 * Building/parsing is pure; `deliverFile` is the only browser adapter.
 */
import { SCHEMA_VERSION } from '../config/defaults.js';
import { isValidCoordinate } from '../domain/geometry.js';
import { findType } from '../domain/types.js';
import { bestAccuracy } from '../domain/measurements.js';
import { migrateStore, validateStore } from './storage.js';

export const GEOJSON_MIME = 'application/geo+json';
export const APP_MEMBER = 'streetlight_mapper';
/** Pseudo type id used by export filters for lights without a type. */
export const NO_TYPE = '__none__';

const pad = (n, l = 2) => String(n).padStart(l, '0');

/** streetlights_YYYY-MM-DD_HHmmss.geojson (local time of the device) */
export function exportFileName(date = new Date()) {
  return `streetlights_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.geojson`;
}

function lightToFeature(light, settings) {
  const t = findType(settings, light.typeId);
  const props = {
    type: 'street_lamp',
    lamp_type: light.typeId ?? null,
    lamp_type_name: light.typeId ? (t?.name ?? null) : null,
    created_at: light.createdAt,
    updated_at: light.updatedAt,
    type_updated_at: light.typeUpdatedAt,
    measurement_count: light.measurements.length,
    gps_accuracy_best: bestAccuracy(light.measurements),
    manually_adjusted: light.manuallyAdjusted,
    note: light.note,
    measurements: light.measurements,
  };
  if (t) {
    props['marker-color'] = t.color;
    props['marker-symbol'] = t.icon;
  }
  return {
    type: 'Feature',
    id: light.id,
    geometry: { type: 'Point', coordinates: [light.position.longitude, light.position.latitude] },
    properties: props,
  };
}

/**
 * @param {import('../domain/types.js').Store} store persisted, confirmed state
 * @param {{typeIds?: string[]|null, full?: boolean, now?: Date}} opts
 *   typeIds: optional filter (use NO_TYPE for lights without type). A filtered export is never a full backup.
 */
export function buildFeatureCollection(store, { typeIds = null, full = false, now = new Date() } = {}) {
  const filter = typeIds ? new Set(typeIds) : null;
  const lights = filter ? store.lights.filter((l) => filter.has(l.typeId ?? NO_TYPE)) : store.lights;
  const fc = { type: 'FeatureCollection', features: lights.map((l) => lightToFeature(l, store.settings)) };
  if (full && !filter) {
    fc[APP_MEMBER] = {
      app: 'StreetLight Mapper',
      schemaVersion: store.schemaVersion,
      exportedAt: now.toISOString(),
      revision: store.revision,
      settings: store.settings,
      distinctPairs: store.distinctPairs,
      pendingCaptures: store.pendingCaptures,
    };
  }
  return fc;
}

export function serialize(fc) {
  return JSON.stringify(fc, null, 1);
}

/**
 * Parses an import file.
 * @param {string} text
 * @param {{knownTypeIds?: string[], idGen?: () => string, now?: number}} opts
 * @returns {{ok:false, errors:string[]} |
 *   {ok:true, kind:'backup', store:import('../domain/types.js').Store, summary:object} |
 *   {ok:true, kind:'generic', lights:import('../domain/types.js').StreetLight[], summary:object}}
 */
export function parseImport(text, { knownTypeIds = [], idGen = () => crypto.randomUUID(), now = Date.now() } = {}) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['Datei ist kein gültiges JSON'] };
  }
  if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    return { ok: false, errors: ['Keine GeoJSON-FeatureCollection'] };
  }
  const meta = data[APP_MEMBER];
  if (meta && typeof meta === 'object') return parseBackup(data, meta);
  return parseGeneric(data, { knownTypeIds, idGen, now });
}

function parseBackup(data, meta) {
  const errors = [];
  if (!Number.isInteger(meta.schemaVersion)) errors.push('Sicherung ohne Schema-Version');
  else if (meta.schemaVersion > SCHEMA_VERSION) errors.push(`Sicherung stammt aus neuerer App-Version (Schema ${meta.schemaVersion})`);
  if (errors.length) return { ok: false, errors };

  const lights = [];
  data.features.forEach((f, i) => {
    const c = f?.geometry?.coordinates;
    const p = f?.properties ?? {};
    if (f?.type !== 'Feature' || f.geometry?.type !== 'Point' || !Array.isArray(c) || c.length < 2) {
      errors.push(`Feature ${i}: kein Point-Feature`);
      return;
    }
    lights.push({
      id: f.id,
      position: { latitude: c[1], longitude: c[0] },
      typeId: p.lamp_type ?? null,
      typeUpdatedAt: p.type_updated_at ?? null,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      measurements: p.measurements,
      manuallyAdjusted: p.manually_adjusted,
      note: p.note,
    });
  });
  if (errors.length) return { ok: false, errors };

  const mig = migrateStore({
    schemaVersion: meta.schemaVersion,
    revision: Number.isInteger(meta.revision) ? meta.revision : 0,
    lights,
    settings: meta.settings,
    distinctPairs: meta.distinctPairs,
    pendingCaptures: meta.pendingCaptures,
    lastFullExportRevision: null,
    lastFullExportAt: null,
  });
  if (!mig.ok) return { ok: false, errors: [mig.error] };
  const v = validateStore(mig.store);
  if (v.length) return { ok: false, errors: v.slice(0, 20) };
  return {
    ok: true,
    kind: 'backup',
    store: mig.store,
    summary: {
      lights: lights.length,
      measurements: lights.reduce((n, l) => n + l.measurements.length, 0),
      pending: mig.store.pendingCaptures.length,
      exportedAt: typeof meta.exportedAt === 'string' ? meta.exportedAt : null,
    },
  };
}

function parseGeneric(data, { knownTypeIds, idGen, now }) {
  const errors = [];
  const lights = [];
  const ids = new Set();
  const ts = new Date(now).toISOString();
  let unknownTypes = 0;
  data.features.forEach((f, i) => {
    if (f?.type !== 'Feature' || f.geometry?.type !== 'Point') {
      errors.push(`Feature ${i}: kein Point-Feature`);
      return;
    }
    const [lon, lat] = f.geometry.coordinates ?? [];
    if (!isValidCoordinate({ latitude: lat, longitude: lon })) {
      errors.push(`Feature ${i}: ungültige Koordinaten`);
      return;
    }
    const p = f.properties && typeof f.properties === 'object' ? f.properties : {};
    let typeId = typeof p.lamp_type === 'string' ? p.lamp_type : null;
    if (typeId && !knownTypeIds.includes(typeId)) {
      unknownTypes += 1; // never invent types silently
      typeId = null;
    }
    let id = typeof f.id === 'string' && f.id ? f.id : idGen();
    if (ids.has(id)) id = idGen();
    ids.add(id);
    const noteSrc = typeof p.note === 'string' ? p.note : typeof p.name === 'string' ? p.name : '';
    lights.push({
      id,
      position: { latitude: lat, longitude: lon },
      typeId,
      typeUpdatedAt: typeId ? ts : null,
      createdAt: ts,
      updatedAt: ts,
      measurements: [],
      manuallyAdjusted: false,
      note: noteSrc.slice(0, 1000),
    });
  });
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) };
  if (lights.length === 0) return { ok: false, errors: ['Keine Point-Features gefunden'] };
  return { ok: true, kind: 'generic', lights, summary: { lights: lights.length, measurements: 0, pending: 0, unknownTypes } };
}

/**
 * Hands the file to the OS: native share sheet (iOS) if files can be shared,
 * otherwise a download via object URL. Must be called from a user gesture.
 * NOTE: neither outcome proves the file was stored permanently.
 * @returns {Promise<'shared'|'downloaded'|'cancelled'>}
 */
export async function deliverFile(text, filename, { nav = globalThis.navigator, doc = globalThis.document } = {}) {
  const file = new File([text], filename, { type: GEOJSON_MIME });
  if (nav?.canShare && nav.share) {
    let shareable = false;
    try {
      shareable = nav.canShare({ files: [file] });
    } catch {
      shareable = false;
    }
    if (shareable) {
      try {
        await nav.share({ files: [file], title: filename });
        return 'shared';
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled';
        // other share errors → fall back to download
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    doc.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  return 'downloaded';
}
