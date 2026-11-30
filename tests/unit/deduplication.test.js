import { describe, expect, it } from 'vitest';
import { decideCapture, findDuplicatePairs } from '../../src/domain/deduplication.js';
import { computeLampPosition } from '../../src/domain/geometry.js';
import { ORIGIN, light, measurement, offset, store } from './helpers.js';

describe('decideCapture', () => {
  it('creates a new light when no candidate exists', () => {
    expect(decideCapture(measurement(), store()).action).toBe('create');
  });

  it('assigns the same lamp captured again (good accuracy, near, single candidate)', () => {
    const L = light();
    const d = decideCapture(measurement({ position: offset(ORIGIN, 45, 1.5) }), store({ lights: [L] }));
    expect(d).toMatchObject({ action: 'assign', lightId: L.id });
  });

  it('matches an opposite-direction pass (other side, reversed heading) to the same lamp', () => {
    // Pass 1: northbound, lamp across the road on the LEFT at 7 m.
    // Pass 2: southbound in the opposite lane (4 m west), same lamp now on the RIGHT at 3 m.
    const lamp1 = computeLampPosition(ORIGIN, 0, 'left', 7);
    const lane2 = offset(ORIGIN, 270, 4);
    const lamp2 = computeLampPosition(lane2, 180, 'right', 3);
    const L = light({ position: lamp1 });
    const m = measurement({ position: lamp2, side: 'right', heading: 180 });
    expect(decideCapture(m, store({ lights: [L] }))).toMatchObject({ action: 'assign', lightId: L.id });
  });

  it('flags a type conflict for review instead of creating a second lamp', () => {
    const L = light({ typeId: 'standard' });
    const d = decideCapture(measurement({ typeId: 'christmas_star', position: offset(ORIGIN, 0, 1) }), store({ lights: [L] }));
    expect(d.action).toBe('review');
    expect(d.reasons).toContain('Typkonflikt');
  });

  it('untyped measurement next to a typed lamp is assigned (no conflict)', () => {
    const L = light({ typeId: 'standard' });
    expect(decideCapture(measurement({ position: offset(ORIGIN, 0, 1) }), store({ lights: [L] })).action).toBe('assign');
  });

  it('two lamps facing each other across the road stay separate (outside review radius)', () => {
    const left = computeLampPosition(ORIGIN, 0, 'left', 7);
    const right = computeLampPosition(ORIGIN, 0, 'right', 3);
    const L = light({ position: left });
    expect(decideCapture(measurement({ position: right }), store({ lights: [L] })).action).toBe('create');
  });

  it('several candidates → review', () => {
    const A = light({ position: offset(ORIGIN, 0, 1) });
    const B = light({ position: offset(ORIGIN, 180, 5) });
    const d = decideCapture(measurement(), store({ lights: [A, B] }));
    expect(d.action).toBe('review');
    expect(d.candidates.map((c) => c.lightId)).toEqual([A.id, B.id]);
  });

  it('poor accuracy of the new measurement → review', () => {
    const L = light();
    expect(decideCapture(measurement({ accuracy: 9 }), store({ lights: [L] })).action).toBe('review');
  });

  it('existing light without any good measurement → review', () => {
    const L = light({ accuracy: 12 });
    expect(decideCapture(measurement(), store({ lights: [L] })).action).toBe('review');
  });

  it('boundaries: ≤3 m assign, >3 m and ≤8 m review, >8 m create', () => {
    const L = light();
    const s = store({ lights: [L] });
    expect(decideCapture(measurement({ position: offset(ORIGIN, 0, 2.99) }), s).action).toBe('assign');
    expect(decideCapture(measurement({ position: offset(ORIGIN, 0, 3.01) }), s).action).toBe('review');
    expect(decideCapture(measurement({ position: offset(ORIGIN, 0, 7.99) }), s).action).toBe('review');
    expect(decideCapture(measurement({ position: offset(ORIGIN, 0, 8.01) }), s).action).toBe('create');
  });

  it('distinctPairs do not exempt future measurements', () => {
    const A = light();
    const B = light({ position: offset(ORIGIN, 0, 2) });
    const d = decideCapture(measurement({ position: offset(ORIGIN, 0, 1) }), store({ lights: [A, B], distinctPairs: [[A.id, B.id]] }));
    expect(d.action).toBe('review');
  });

  it('open captures nearby lead to review and are listed as candidates', () => {
    const p = measurement();
    const d = decideCapture(measurement({ position: offset(ORIGIN, 0, 1) }), store({ pendingCaptures: [p] }));
    expect(d.action).toBe('review');
    expect(d.pendingCandidates[0].measurementId).toBe(p.id);
  });
});

describe('findDuplicatePairs', () => {
  it('finds pairs within review radius, sorted by distance', () => {
    const A = light();
    const B = light({ position: offset(ORIGIN, 0, 5) });
    const C = light({ position: offset(ORIGIN, 0, 50) });
    expect(findDuplicatePairs([A, B, C], 8)).toEqual([{ a: A.id, b: B.id, distance: expect.closeTo(5, 6) }]);
  });

  it('skips pairs marked as distinct', () => {
    const A = light();
    const B = light({ position: offset(ORIGIN, 0, 5) });
    expect(findDuplicatePairs([A, B], 8, [[B.id, A.id]])).toEqual([]);
  });

  it('no transitive clustering: A~B and B~C but not A~C yields exactly two pairs', () => {
    const A = light();
    const B = light({ position: offset(ORIGIN, 0, 6) });
    const C = light({ position: offset(ORIGIN, 0, 12) });
    const pairs = findDuplicatePairs([A, B, C], 8);
    expect(pairs).toHaveLength(2);
    expect(pairs.some((p) => [p.a, p.b].includes(A.id) && [p.a, p.b].includes(C.id))).toBe(false);
  });
});
