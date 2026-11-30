/**
 * Data contract (SPECIFICATION §8) as JSDoc and pure functions for the
 * configurable lamp types (§9).
 *
 * @typedef {'left'|'right'} Side
 * @typedef {{latitude:number, longitude:number}} Coordinate
 * @typedef {{id:string, name:string, color:string, icon:string, enabled:boolean, sortOrder:number}} LampType
 * @typedef {Coordinate & {accuracy:number, timestamp:number, heading:number, headingSource:'native'|'derived'|'held', speed:number|null}} MeasurementSource
 * @typedef {{
 *   id:string, capturedAt:string, position:Coordinate, side:Side, observedTypeId:string|null,
 *   source:MeasurementSource, offsetMeters:number, longitudinalOffsetMeters:number, extrapolationMeters:number
 * }} Measurement
 * @typedef {{
 *   id:string, position:Coordinate, typeId:string|null, typeUpdatedAt:string|null, createdAt:string,
 *   updatedAt:string, measurements:Measurement[], manuallyAdjusted:boolean, note:string
 * }} StreetLight
 * @typedef {{
 *   offsetLeftMeters:number, offsetRightMeters:number, longitudinalOffsetMeters:number,
 *   maxAccuracyMeters:number, maxPositionAgeMs:number, maxHeldHeadingAgeMs:number,
 *   extrapolationEnabled:boolean, dedup:{nearMeters:number, reviewMeters:number},
 *   typeClassification:{enabled:boolean, defaultTypeId:string, types:LampType[]}
 * }} Settings
 * @typedef {{
 *   schemaVersion:number, revision:number, lights:StreetLight[], settings:Settings,
 *   distinctPairs:[string,string][], pendingCaptures:Measurement[],
 *   lastFullExportRevision:number|null, lastFullExportAt:string|null
 * }} Store
 */
import { DEFAULT_ICON, ICONS, LIMITS, UNTYPED_COLOR } from '../config/defaults.js';

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const isValidColor = (c) => typeof c === 'string' && COLOR_RE.test(c);
export const isValidIcon = (i) => typeof i === 'string' && Object.hasOwn(ICONS, i);
export const isValidTypeId = (id) => typeof id === 'string' && ID_RE.test(id);

/** Enabled types sorted by sortOrder. */
export function activeTypes(classification) {
  return sortTypes(classification.types.filter((t) => t.enabled));
}

export function sortTypes(types) {
  return [...types].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'));
}

export function findType(settings, typeId) {
  if (typeId == null) return null;
  return settings.typeClassification.types.find((t) => t.id === typeId) ?? null;
}

/** Display info for a light/measurement type (works for null and unknown ids). */
export function typeDisplay(settings, typeId) {
  const t = findType(settings, typeId);
  if (t) return { id: t.id, name: t.name, color: t.color, icon: isValidIcon(t.icon) ? t.icon : DEFAULT_ICON, enabled: t.enabled };
  if (typeId == null) return { id: null, name: 'Ohne Typ', color: UNTYPED_COLOR, icon: DEFAULT_ICON, enabled: true };
  return { id: typeId, name: `Unbekannter Typ (${typeId})`, color: UNTYPED_COLOR, icon: 'question', enabled: false };
}

/**
 * Determines the capture button layout (SPECIFICATION §4.2).
 * @returns {{mode:'untyped'|'single'|'grid'|'select', types:LampType[]}}
 */
export function captureLayout(settings) {
  const tc = settings.typeClassification;
  if (!tc.enabled) return { mode: 'untyped', types: [] };
  const types = activeTypes(tc);
  if (types.length <= 1) return { mode: 'single', types };
  if (types.length === 2) return { mode: 'grid', types };
  return { mode: 'select', types };
}

/** Type id stored with a new capture: null when typing is disabled. */
export function resolveCaptureType(settings, requestedTypeId) {
  const tc = settings.typeClassification;
  if (!tc.enabled) return null;
  const active = activeTypes(tc);
  const t = active.find((x) => x.id === requestedTypeId) ?? active.find((x) => x.id === tc.defaultTypeId) ?? active[0];
  return t ? t.id : null;
}

/** Slug-based immutable id, unique among existing ids. */
export function generateTypeId(name, existingIds, randomSuffix = () => Math.random().toString(36).slice(2, 6)) {
  const base =
    String(name)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'typ';
  let id = /^[a-z0-9]/.test(base) ? base : `t_${base}`;
  while (existingIds.includes(id)) id = `${base}_${randomSuffix()}`;
  return id;
}

/** Validates a single type; returns list of error strings. */
export function validateType(t) {
  const errors = [];
  if (!isValidTypeId(t.id)) errors.push(`Ungültige Typ-ID: ${t.id}`);
  if (typeof t.name !== 'string' || !t.name.trim()) errors.push('Typname fehlt');
  else if (t.name.length > LIMITS.typeNameMax) errors.push('Typname zu lang');
  if (!isValidColor(t.color)) errors.push(`Ungültige Farbe für ${t.name}`);
  if (!isValidIcon(t.icon)) errors.push(`Ungültiges Symbol für ${t.name}`);
  if (typeof t.enabled !== 'boolean') errors.push('enabled muss boolesch sein');
  if (!Number.isFinite(t.sortOrder)) errors.push('Ungültige Sortierung');
  return errors;
}

/** All references to a type: lights, historical measurements and open captures. */
export function countTypeReferences(store, typeId) {
  let lights = 0;
  let measurements = 0;
  let pending = 0;
  for (const l of store.lights) {
    if (l.typeId === typeId) lights += 1;
    for (const m of l.measurements) if (m.observedTypeId === typeId) measurements += 1;
  }
  for (const m of store.pendingCaptures) if (m.observedTypeId === typeId) pending += 1;
  return { lights, measurements, pending, total: lights + measurements + pending };
}

/**
 * Deletion is only allowed for types that are referenced nowhere (not even in
 * historical measurements). Used types are archived (enabled = false) instead.
 */
export function canDeleteType(store, typeId) {
  return countTypeReferences(store, typeId).total === 0;
}
