import { describe, expect, it } from 'vitest';
import { assignMeasurement, applyMerge, createLight, estimatePosition, mergeLights, moveLight, typeRelation } from '../../src/domain/streetlights.js';
import { haversineDistance } from '../../src/domain/geometry.js';
import { ORIGIN, T0, light, measurement, offset, store } from './helpers.js';

describe('streetlights', () => {
  it('weighted averaging moves the light towards the more accurate measurement', () => {
    const L = light({ measurements: [measurement({ accuracy: 10 })] });
    const target = offset(ORIGIN, 90, 2);
    const { light: next, positionReview } = assignMeasurement(L, measurement({ position: target, accuracy: 3 }), { now: T0 });
    expect(positionReview).toBe(false);
    const dTarget = haversineDistance(next.position, target);
    expect(dTarget).toBeLessThan(haversineDistance(next.position, ORIGIN));
    expect(next.measurements).toHaveLength(2);
  });

  it('weights are bounded by max(accuracy, 3) – an accuracy of 0.1 m does not dominate', () => {
    const L = light({ measurements: [measurement({ accuracy: 3 })] });
    const next = { ...L, measurements: [...L.measurements, measurement({ position: offset(ORIGIN, 90, 2), accuracy: 0.1 })] };
    const est = estimatePosition(next);
    expect(haversineDistance(est, ORIGIN)).toBeCloseTo(1, 3);
  });

  it('does not move a manually adjusted light', () => {
    const L = moveLight(light(), offset(ORIGIN, 0, 1), T0);
    const { light: next } = assignMeasurement(L, measurement({ position: offset(ORIGIN, 90, 2) }), { now: T0 });
    expect(next.position).toEqual(L.position);
    expect(next.manuallyAdjusted).toBe(true);
  });

  it('flags a suspicious position jump (> 3 m) instead of moving', () => {
    const L = light({ measurements: [measurement({ accuracy: 10 })] });
    const { light: next, positionReview } = assignMeasurement(L, measurement({ position: offset(ORIGIN, 0, 8), accuracy: 3 }), { now: T0 });
    expect(positionReview).toBe(true);
    expect(next.position).toEqual(L.position);
  });

  it('is idempotent for an already assigned measurement id', () => {
    const L = light();
    const { light: next } = assignMeasurement(L, L.measurements[0], { now: T0 });
    expect(next).toBe(L);
  });

  it('type rules: untyped never overwrites; untyped light adopts; conflict needs explicit choice', () => {
    expect(typeRelation('standard', null)).toBe('keep');
    expect(typeRelation(null, 'standard')).toBe('adopt');
    expect(typeRelation('standard', 'standard')).toBe('same');
    expect(typeRelation('standard', 'christmas_star')).toBe('conflict');
    const typed = light({ typeId: 'standard' });
    expect(assignMeasurement(typed, measurement(), { now: T0 }).light.typeId).toBe('standard');
    expect(assignMeasurement(light(), measurement({ typeId: 'standard' }), { now: T0 }).light.typeId).toBe('standard');
    expect(() => assignMeasurement(typed, measurement({ typeId: 'christmas_star' }), { now: T0 })).toThrow();
    const adopted = assignMeasurement(typed, measurement({ typeId: 'christmas_star' }), { now: T0 + 1000, typeResolution: 'adopt' }).light;
    expect(adopted.typeId).toBe('christmas_star');
    expect(adopted.measurements[0].observedTypeId).toBe('standard'); // history unchanged
  });

  it('createLight copies the measurement type', () => {
    const l = createLight(measurement({ typeId: 'christmas_star' }), { id: 'x', now: T0 });
    expect(l).toMatchObject({ id: 'x', typeId: 'christmas_star', manuallyAdjusted: false, note: '' });
  });

  it('merge keeps one id, unites measurements by id, keeps notes and rewrites distinctPairs', () => {
    const A = { ...light({ typeId: 'standard' }), note: 'Mast 12' };
    const shared = A.measurements[0];
    const B = { ...light({ position: offset(ORIGIN, 0, 2) }), note: 'defekt' };
    B.measurements = [...B.measurements, shared];
    const C = light({ position: offset(ORIGIN, 0, 30) });
    const merged = mergeLights(A, B, { typeId: 'standard', position: 'keep', now: T0 });
    expect(merged.id).toBe(A.id);
    expect(merged.measurements).toHaveLength(2);
    expect(merged.note).toBe('Mast 12\ndefekt');
    const s = applyMerge(store({ lights: [A, B, C], distinctPairs: [[B.id, C.id], [A.id, B.id]] }), merged, B.id);
    expect(s.lights.map((l) => l.id)).toEqual([A.id, C.id]);
    expect(s.distinctPairs).toEqual([[A.id, C.id].sort()]);
  });
});
