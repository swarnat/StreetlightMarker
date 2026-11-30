/**
 * GPS adapters (SPECIFICATION §6.1). Both expose the same interface so the app
 * can be driven by real Geolocation or by a simulation (tests, demos):
 *   start(onPosition, onError) / stop() / get active
 * onPosition receives plain {latitude, longitude, accuracy, heading, speed, timestamp}.
 * onError receives {kind: 'permission'|'timeout'|'unavailable'|'unsupported'|'insecure', message}.
 */
import { GPS_OPTIONS } from '../config/defaults.js';

export function mapGeolocationError(err) {
  switch (err?.code) {
    case 1:
      return { kind: 'permission', message: 'Standortzugriff verweigert. Bitte in den iOS-Einstellungen für Safari bzw. die Web-App erlauben.' };
    case 2:
      return { kind: 'unavailable', message: 'Position derzeit nicht verfügbar (kein GPS-Empfang?).' };
    case 3:
      return { kind: 'timeout', message: 'Zeitüberschreitung beim Warten auf GPS.' };
    default:
      return { kind: 'unavailable', message: err?.message || 'Unbekannter GPS-Fehler' };
  }
}

export function toPlainPosition(pos) {
  const c = pos.coords;
  return {
    latitude: c.latitude,
    longitude: c.longitude,
    accuracy: c.accuracy,
    heading: c.heading,
    speed: c.speed,
    timestamp: pos.timestamp,
  };
}

export function createGeolocationAdapter({ geolocation = globalThis.navigator?.geolocation, secure = globalThis.isSecureContext } = {}) {
  let watchId = null;
  return {
    kind: 'geolocation',
    get active() {
      return watchId !== null;
    },
    start(onPosition, onError) {
      if (watchId !== null) return; // never run multiple parallel watchers
      if (secure === false) {
        onError({ kind: 'insecure', message: 'GPS erfordert HTTPS (oder localhost).' });
        return;
      }
      if (!geolocation) {
        onError({ kind: 'unsupported', message: 'Dieses Gerät/dieser Browser unterstützt keine Ortung.' });
        return;
      }
      watchId = geolocation.watchPosition(
        (pos) => onPosition(toPlainPosition(pos)),
        (err) => onError(mapGeolocationError(err)),
        { ...GPS_OPTIONS },
      );
    },
    stop() {
      if (watchId !== null) geolocation.clearWatch(watchId);
      watchId = null;
    },
  };
}

/**
 * Injectable simulation adapter. Feed positions with push(); errors with fail().
 */
export function createSimulatedGpsAdapter() {
  let handlers = null;
  return {
    kind: 'simulation',
    get active() {
      return handlers !== null;
    },
    start(onPosition, onError) {
      if (handlers) return;
      handlers = { onPosition, onError };
    },
    stop() {
      handlers = null;
    },
    push(position) {
      handlers?.onPosition({ heading: null, speed: null, timestamp: Date.now(), ...position });
    },
    fail(kind, message = kind) {
      handlers?.onError({ kind, message });
    },
  };
}
