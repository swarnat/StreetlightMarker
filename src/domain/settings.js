/**
 * Settings validation (SPECIFICATION §11). Pure functions.
 */
import { LIMITS, createDefaultSettings } from '../config/defaults.js';
import { activeTypes, validateType } from './types.js';

function num(value, min, max, label, errors) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push(`${label}: keine gültige Zahl`);
    return;
  }
  if (value < min || value > max) errors.push(`${label}: erlaubt ${min} bis ${max}`);
}

/**
 * @param {import('./types.js').Settings} s
 * @returns {string[]} error messages (empty = valid)
 */
export function validateSettings(s) {
  const errors = [];
  if (!s || typeof s !== 'object') return ['Einstellungen fehlen'];
  num(s.offsetLeftMeters, LIMITS.offsetMin, LIMITS.offsetMax, 'Abstand links (m)', errors);
  num(s.offsetRightMeters, LIMITS.offsetMin, LIMITS.offsetMax, 'Abstand rechts (m)', errors);
  num(s.longitudinalOffsetMeters, LIMITS.longitudinalMin, LIMITS.longitudinalMax, 'Längskorrektur (m)', errors);
  num(s.maxAccuracyMeters, LIMITS.accuracyMin, LIMITS.accuracyMax, 'Max. GPS-Ungenauigkeit (m)', errors);
  num(s.maxPositionAgeMs, LIMITS.positionAgeMinMs, LIMITS.positionAgeMaxMs, 'Max. Positionsalter (ms)', errors);
  num(s.maxHeldHeadingAgeMs, LIMITS.heldHeadingMinMs, LIMITS.heldHeadingMaxMs, 'Max. Alter gehaltene Richtung (ms)', errors);
  if (typeof s.extrapolationEnabled !== 'boolean') errors.push('Extrapolation: boolescher Wert erwartet');

  const d = s.dedup;
  if (!d || typeof d !== 'object') errors.push('Deduplizierung fehlt');
  else {
    num(d.nearMeters, 0, LIMITS.dedupMax, 'Nahbereich (m)', errors);
    num(d.reviewMeters, 0, LIMITS.dedupMax, 'Prüfbereich (m)', errors);
    if (Number.isFinite(d.nearMeters) && Number.isFinite(d.reviewMeters) && d.nearMeters > d.reviewMeters) {
      errors.push('Nahbereich darf nicht größer als Prüfbereich sein');
    }
  }

  const tc = s.typeClassification;
  if (!tc || typeof tc !== 'object' || !Array.isArray(tc.types)) {
    errors.push('Typkonfiguration fehlt');
    return errors;
  }
  const ids = new Set();
  for (const t of tc.types) {
    errors.push(...validateType(t));
    if (ids.has(t.id)) errors.push(`Doppelte Typ-ID: ${t.id}`);
    ids.add(t.id);
  }
  if (typeof tc.enabled !== 'boolean') errors.push('Typisierung: boolescher Wert erwartet');
  if (typeof tc.defaultTypeId !== 'string') errors.push('Standardtyp fehlt');
  if (tc.enabled) {
    const active = activeTypes(tc);
    if (active.length === 0) errors.push('Bei aktiver Typisierung muss mindestens ein Typ aktiv sein');
    else if (!active.some((t) => t.id === tc.defaultTypeId)) errors.push('Standardtyp muss ein aktiver Typ sein');
  } else if (tc.types.length && !ids.has(tc.defaultTypeId)) {
    errors.push('Standardtyp verweist auf unbekannten Typ');
  }
  return errors;
}

/**
 * Completes partially stored settings with defaults (used during migration).
 * Never drops stored types.
 */
export function withSettingDefaults(stored) {
  const def = createDefaultSettings();
  if (!stored || typeof stored !== 'object') return def;
  const merged = { ...def, ...stored };
  merged.dedup = { ...def.dedup, ...(stored.dedup ?? {}) };
  const tc = stored.typeClassification ?? {};
  merged.typeClassification = {
    ...def.typeClassification,
    ...tc,
    types: Array.isArray(tc.types) ? tc.types.map((t) => ({ ...t })) : def.typeClassification.types,
  };
  return merged;
}
