import { describe, expect, it } from 'vitest';
import {
  angularDifference,
  computeLampPosition,
  destinationPoint,
  haversineDistance,
  initialBearing,
  normalizeBearing,
  normalizeLongitude,
  sideBearing,
} from '../../src/domain/geometry.js';
import { ORIGIN } from './helpers.js';

describe('geometry', () => {
  it.each([
    [0, 'north'],
    [90, 'east'],
    [180, 'south'],
    [270, 'west'],
  ])('destination point at bearing %i (%s) keeps distance and bearing', (bearing) => {
    const p = destinationPoint(ORIGIN, bearing, 100);
    expect(haversineDistance(ORIGIN, p)).toBeCloseTo(100, 6);
    expect(angularDifference(initialBearing(ORIGIN, p), bearing)).toBeLessThan(1e-6);
  });

  it('north moves latitude only, east moves longitude only', () => {
    const n = destinationPoint(ORIGIN, 0, 50);
    expect(n.latitude).toBeGreaterThan(ORIGIN.latitude);
    expect(n.longitude).toBeCloseTo(ORIGIN.longitude, 10);
    const e = destinationPoint(ORIGIN, 90, 50);
    expect(e.longitude).toBeGreaterThan(ORIGIN.longitude);
    expect(e.latitude).toBeCloseTo(ORIGIN.latitude, 6);
  });

  it('left = heading+270, right = heading+90', () => {
    expect(sideBearing(0, 'left')).toBe(270);
    expect(sideBearing(0, 'right')).toBe(90);
    expect(sideBearing(350, 'right')).toBe(80);
    expect(sideBearing(100, 'left')).toBe(10);
  });

  it('heading north: left lamp lies west, right lamp east, with configured distances', () => {
    const l = computeLampPosition(ORIGIN, 0, 'left', 7);
    const r = computeLampPosition(ORIGIN, 0, 'right', 3);
    expect(l.longitude).toBeLessThan(ORIGIN.longitude);
    expect(r.longitude).toBeGreaterThan(ORIGIN.longitude);
    expect(haversineDistance(ORIGIN, l)).toBeCloseTo(7, 6);
    expect(haversineDistance(ORIGIN, r)).toBeCloseTo(3, 6);
  });

  it('heading south swaps sides', () => {
    const l = computeLampPosition(ORIGIN, 180, 'left', 7);
    expect(l.longitude).toBeGreaterThan(ORIGIN.longitude);
  });

  it('applies longitudinal correction first (negative = against travel direction)', () => {
    const p = computeLampPosition(ORIGIN, 0, 'right', 0, -5);
    expect(p.latitude).toBeLessThan(ORIGIN.latitude);
    expect(haversineDistance(ORIGIN, p)).toBeCloseTo(5, 6);
    const q = computeLampPosition(ORIGIN, 0, 'right', 3, 4);
    expect(haversineDistance(ORIGIN, q)).toBeCloseTo(5, 3); // 3-4-5 triangle
  });

  it('0 m offset returns the origin', () => {
    const p = computeLampPosition(ORIGIN, 123, 'left', 0, 0);
    expect(p.latitude).toBe(ORIGIN.latitude);
    expect(p.longitude).toBe(ORIGIN.longitude);
  });

  it('normalizes longitude to [-180, 180) and bearings to [0, 360)', () => {
    expect(normalizeLongitude(180)).toBe(-180);
    expect(normalizeLongitude(-180)).toBe(-180);
    expect(normalizeLongitude(190)).toBe(-170);
    expect(normalizeLongitude(-190)).toBe(170);
    expect(normalizeLongitude(540)).toBe(-180);
    expect(normalizeBearing(360)).toBe(0);
    expect(normalizeBearing(-90)).toBe(270);
    expect(normalizeBearing(725)).toBe(5);
  });

  it('destination across the antimeridian stays normalized', () => {
    const p = destinationPoint({ latitude: 0, longitude: 179.9999 }, 90, 100);
    expect(p.longitude).toBeLessThan(0);
    expect(p.longitude).toBeGreaterThanOrEqual(-180);
  });

  it('distance is symmetric, zero for identical points and finite across the antimeridian', () => {
    const b = destinationPoint(ORIGIN, 33, 250);
    expect(haversineDistance(ORIGIN, b)).toBeCloseTo(haversineDistance(b, ORIGIN), 9);
    expect(haversineDistance(ORIGIN, ORIGIN)).toBe(0);
    const d = haversineDistance({ latitude: 0, longitude: 179.9999 }, { latitude: 0, longitude: -179.9999 });
    expect(d).toBeCloseTo(22.24, 1);
  });

  it('angular difference handles wrap-around', () => {
    expect(angularDifference(359, 1)).toBe(2);
    expect(angularDifference(0, 180)).toBe(180);
  });
});
