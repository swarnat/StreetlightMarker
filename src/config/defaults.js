/**
 * Central configuration and default values.
 * All numeric thresholds are suggested starting values (see SPECIFICATION §20),
 * not validated field measurements.
 */

export const STORAGE_KEY = 'streetlight-mapper.state.v1';
export const SCHEMA_VERSION = 1;

/** Earth radius in metres used for all spherical calculations. */
export const EARTH_RADIUS_M = 6371000;

/** Map provider – exchangeable via configuration. Attribution is always shown. */
export const MAP_PROVIDER = Object.freeze({
  id: 'osm',
  name: 'OpenStreetMap',
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende',
  maxZoom: 19,
  initialZoom: 18,
  fallbackCenter: [51.1657, 10.4515], // Germany, used until the first GPS fix
  fallbackZoom: 6,
});

export const GPS_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 10000,
});

export const HEADING = Object.freeze({
  /** Minimum speed (m/s) for trusting native heading when speed is known. */
  minNativeSpeed: 1.5,
  /** Minimum distance (m) between fixes for a derived bearing. */
  minDerivedDistance: 5,
  /** Minimum time separation (ms) between fixes for a derived bearing. */
  minDerivedTimeMs: 1000,
  /** Fixes implying a higher speed than this (m/s ≈ 250 km/h) are rejected as jumps. */
  maxPlausibleSpeed: 70,
  /** Ring buffer: keep fixes for this long … */
  bufferMs: 15000,
  /** … and at most this many. */
  bufferMax: 60,
  /** Smoothing window for reliable headings. */
  smoothingWindowMs: 3000,
  /** A change larger than this (degrees) resets smoothing (turn / reversal). */
  directionChangeDeg: 60,
});

/** Auto-assignment needs this accuracy (m) for the new and at least one existing measurement. */
export const AUTO_ASSIGN_MAX_ACCURACY = 5;
/** Automatic position averaging must not move a light more than this per assignment (m). */
export const MAX_AUTO_POSITION_SHIFT = 3;
/** Lock against accidental double taps on the same button (ms). */
export const DOUBLE_TAP_LOCK_MS = 300;
/** In-memory undo stack size. */
export const UNDO_LIMIT = 20;
/** Interval of the readiness re-evaluation timer (ms). */
export const READINESS_TICK_MS = 500;
/** Maximum time extrapolation (s) when enabled. */
export const MAX_EXTRAPOLATION_S = 1;
/** Warn when the serialized state exceeds this many bytes (LocalStorage is typically ~5 MB). */
export const STORAGE_WARN_BYTES = 3.5 * 1024 * 1024;
/** In-memory track (optional) – only the last N points, never persisted. */
export const TRACK_MAX_POINTS = 300;

export const LIMITS = Object.freeze({
  offsetMin: 0,
  offsetMax: 50,
  longitudinalMin: -50,
  longitudinalMax: 50,
  accuracyMin: 1,
  accuracyMax: 100,
  positionAgeMinMs: 500,
  positionAgeMaxMs: 60000,
  heldHeadingMinMs: 0,
  heldHeadingMaxMs: 60000,
  dedupMax: 30,
  typeNameMax: 60,
  noteMax: 1000,
});

/**
 * Local, safe icon selection. Only these keys are ever rendered; each maps to
 * static SVG path data that is created with DOM APIs (never from user HTML).
 */
export const ICONS = Object.freeze({
  lightbulb: { label: 'Glühbirne', path: 'M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zm-3 18h6v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z' },
  star: { label: 'Stern', path: 'M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z' },
  circle: { label: 'Kreis', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z' },
  square: { label: 'Quadrat', path: 'M4 4h16v16H4z' },
  triangle: { label: 'Dreieck', path: 'M12 3l10 18H2z' },
  diamond: { label: 'Raute', path: 'M12 2l10 10-10 10L2 12z' },
  flag: { label: 'Fahne', path: 'M5 2h2v20H5zm3 1h11l-3 4.5 3 4.5H8z' },
  bolt: { label: 'Blitz', path: 'M13 2L4 14h7l-1 8 9-12h-7z' },
  tree: { label: 'Baum', path: 'M12 2l7 9h-4l5 6h-7v5h-2v-5H4l5-6H5z' },
  question: { label: 'Unbekannt', path: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 16h-2v-2h2zm2.1-7.7l-.9.9c-.7.7-1.2 1.3-1.2 2.8h-2v-.5c0-1.1.5-2.1 1.2-2.8l1.2-1.3a2 2 0 1 0-3.4-1.4H8a4 4 0 1 1 7.1 2.3z' },
});

export const DEFAULT_ICON = 'circle';
export const UNTYPED_COLOR = '#64748B';

export const DEFAULT_TYPES = Object.freeze([
  Object.freeze({ id: 'standard', name: 'Normale Straßenlaterne', color: '#EAB308', icon: 'lightbulb', enabled: true, sortOrder: 0 }),
  Object.freeze({ id: 'christmas_star', name: 'Laterne mit Weihnachtsstern', color: '#DC2626', icon: 'star', enabled: true, sortOrder: 1 }),
]);

/** @returns {import('../domain/types.js').Settings} fresh, mutable default settings */
export function createDefaultSettings() {
  return {
    offsetLeftMeters: 7,
    offsetRightMeters: 3,
    longitudinalOffsetMeters: 0,
    maxAccuracyMeters: 15,
    maxPositionAgeMs: 3000,
    maxHeldHeadingAgeMs: 10000,
    extrapolationEnabled: false,
    dedup: { nearMeters: 3, reviewMeters: 8 },
    typeClassification: {
      enabled: false,
      defaultTypeId: 'standard',
      types: DEFAULT_TYPES.map((t) => ({ ...t })),
    },
  };
}

/** @returns {import('../domain/types.js').Store} */
export function createEmptyStore() {
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    lights: [],
    settings: createDefaultSettings(),
    distinctPairs: [],
    pendingCaptures: [],
    lastFullExportRevision: null,
    lastFullExportAt: null,
  };
}
