import { describe, expect, it, vi } from 'vitest';
import { createGeolocationAdapter, mapGeolocationError } from '../../src/infrastructure/gps.js';
import { createWakeLock } from '../../src/infrastructure/wake-lock.js';

describe('Geolocation adapter', () => {
  it('starts only one watcher with the required options and stops it', () => {
    const geolocation = { watchPosition: vi.fn(() => 42), clearWatch: vi.fn() };
    const gps = createGeolocationAdapter({ geolocation, secure: true });
    gps.start(() => {}, () => {});
    gps.start(() => {}, () => {});
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(1);
    expect(geolocation.watchPosition.mock.calls[0][2]).toEqual({ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
    expect(gps.active).toBe(true);
    gps.stop();
    expect(geolocation.clearWatch).toHaveBeenCalledWith(42);
    expect(gps.active).toBe(false);
  });

  it('maps permission, unavailable and timeout separately', () => {
    expect(mapGeolocationError({ code: 1 }).kind).toBe('permission');
    expect(mapGeolocationError({ code: 2 }).kind).toBe('unavailable');
    expect(mapGeolocationError({ code: 3 }).kind).toBe('timeout');
  });

  it('refuses to start without HTTPS', () => {
    const onError = vi.fn();
    createGeolocationAdapter({ geolocation: { watchPosition: vi.fn() }, secure: false }).start(() => {}, onError);
    expect(onError.mock.calls[0][0].kind).toBe('insecure');
  });

  it('passes positions as plain objects (heading/speed may be null)', () => {
    let cb;
    const geolocation = { watchPosition: (ok) => ((cb = ok), 1), clearWatch() {} };
    const onPos = vi.fn();
    createGeolocationAdapter({ geolocation, secure: true }).start(onPos, () => {});
    cb({ coords: { latitude: 1, longitude: 2, accuracy: 3, heading: null, speed: null }, timestamp: 5 });
    expect(onPos).toHaveBeenCalledWith({ latitude: 1, longitude: 2, accuracy: 3, heading: null, speed: null, timestamp: 5 });
  });
});

describe('wake lock', () => {
  it('tolerates missing support and request errors', async () => {
    const doc = { visibilityState: 'visible', addEventListener() {} };
    const changes = [];
    const unsupported = createWakeLock({ nav: {}, doc, onChange: (c) => changes.push(c) });
    await unsupported.enable();
    expect(changes.at(-1).error).toBeTruthy();
    const failing = createWakeLock({ nav: { wakeLock: { request: () => Promise.reject(new Error('nope')) } }, doc, onChange: (c) => changes.push(c) });
    await failing.enable();
    expect(failing.active).toBe(false);
  });

  it('re-acquires on visibilitychange', async () => {
    let handler;
    const doc = { visibilityState: 'visible', addEventListener: (_e, h) => (handler = h) };
    const request = vi.fn(async () => ({ addEventListener() {}, release: async () => {} }));
    const wl = createWakeLock({ nav: { wakeLock: { request } }, doc });
    await wl.enable();
    expect(wl.active).toBe(true);
    await wl.disable();
    await wl.enable();
    expect(request).toHaveBeenCalledTimes(2);
    handler();
    expect(request).toHaveBeenCalledTimes(2); // still held → no duplicate request
  });
});
