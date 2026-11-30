import { createEmptyStore } from '../../src/config/defaults.js';
import { destinationPoint } from '../../src/domain/geometry.js';

export const ORIGIN = { latitude: 50.744812, longitude: 12.675231 };
export const T0 = Date.UTC(2026, 10, 30, 14, 0, 0);

let seq = 0;
export const idGen = () => `id-${++seq}`;

/** Measurement factory placed at `position`. */
export function measurement({ id = idGen(), position = ORIGIN, side = 'right', typeId = null, accuracy = 4, heading = 0, t = T0 } = {}) {
  return {
    id,
    capturedAt: new Date(t).toISOString(),
    position: { ...position },
    side,
    observedTypeId: typeId,
    source: { latitude: position.latitude, longitude: position.longitude, accuracy, timestamp: t, heading, headingSource: 'native', speed: 5 },
    offsetMeters: 3,
    longitudinalOffsetMeters: 0,
    extrapolationMeters: 0,
  };
}

export function light({ id = idGen(), position = ORIGIN, typeId = null, accuracy = 4, manuallyAdjusted = false, measurements } = {}) {
  const ts = new Date(T0).toISOString();
  return {
    id,
    position: { ...position },
    typeId,
    typeUpdatedAt: typeId ? ts : null,
    createdAt: ts,
    updatedAt: ts,
    measurements: measurements ?? [measurement({ position, typeId, accuracy })],
    manuallyAdjusted,
    note: '',
  };
}

export const offset = (p, bearing, m) => destinationPoint(p, bearing, m);

export function store(patch = {}) {
  return { ...createEmptyStore(), ...patch };
}

/** In-memory localStorage replacement with optional failure injection. */
export class MemoryStorage {
  constructor(init = {}) {
    this.map = new Map(Object.entries(init));
    this.failNext = null;
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    if (this.failNext) {
      const e = this.failNext;
      this.failNext = null;
      throw e;
    }
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

export function quotaError() {
  const e = new Error('quota');
  e.name = 'QuotaExceededError';
  e.code = 22;
  return e;
}
