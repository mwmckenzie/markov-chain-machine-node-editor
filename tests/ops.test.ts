import { describe, expect, test } from 'vitest';
import { OPS, combine } from '../src/ops';
import { draw, run, seeded } from './build';

// The place in the list is saved in files, so this list may grow but never change its order.
const KNOWN: [label: string, a: number, b: number, result: number][] = [
  ['A + B', 2, 3, 5], ['A − B', 2, 3, -1], ['A × B', 2, 3, 6], ['A ÷ B', 6, 3, 2],
  ['A ^ B', 2, 10, 1024], ['A × ln B', 2, Math.E, 2], ['log A, base B', 100, 10, 2],
  ['Max(A, B)', 2, 3, 3], ['Min(A, B)', 2, 3, 2], ['A > B', 3, 2, 1],
  ['A mod B', 17, 7, 3], ['Floor(A ÷ B)', 17, 7, 2], ['Wave(A, B)', 1, 4, 1],
  ['Once in B tries', 0.1, 2, 0.19], ['Rate A over B', 0.5, 2, 1 - Math.exp(-1)],
];

describe('equations', () => {
  test('all are here, in the order that files rely on', () => expect(OPS.map((o) => o.label)).toEqual(KNOWN.map((k) => k[0])));
  test.each(KNOWN)('%s: %f and %f', (label, a, b, result) => {
    const op = OPS.findIndex((o) => o.label === label);
    expect(combine(op, a, b)).toBeCloseTo(result, 5);
    const m = seeded(draw([['source', 'A', { value: a }], ['source', 'B', { value: b }], ['dual', 'D', { op }]], 'A.out > D.a', 'B.out > D.b'));
    expect(m.shown('D')).toBeCloseTo(result, 5);
    expect(run(m, 1).history('D')[0]).toBeCloseTo(result, 5);
  });
  test('without an answer, the result is 0, and never something that is not a number', () => {
    expect([combine(3, 1, 0), combine(10, 1, 0), combine(11, 1, 0), combine(12, 1, 0), combine(5, 1, 0), combine(6, 5, 1)]).toEqual([0, 0, 0, 0, 0, 0]);
    const odd = [-1e30, -2.5, -1, 0, 0.5, 1, 7, 1e30];
    for (let op = 0; op < OPS.length; op++) for (const a of odd) for (const b of odd) expect(Number.isFinite(combine(op, a, b))).toBe(true);
  });
  test('the two chances always stay between 0 and 1', () => {
    for (const op of [13, 14]) for (const a of [-1, 0, 0.3, 1, 5]) for (const b of [-2, 0, 1, 50]) {
      expect(combine(op, a, b)).toBeGreaterThanOrEqual(0);
      expect(combine(op, a, b)).toBeLessThanOrEqual(1);
    }
  });
});
