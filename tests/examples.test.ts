import { describe, expect, test } from 'vitest';
import { EXAMPLES } from '../src/examples';
import { issuesOf } from '../src/graph';
import { dice, Machine } from '../src/machine';
import { Average, run } from './build';

const open = (name: string) => {
  const g = EXAMPLES.find((e) => e.name.includes(name))!.open();
  return { g, id: (part: string) => g.nodes.find((n) => n.name === part)!.id };
};
/** The average over many runs. */
function average(name: string, part: string, days: number, runs = 400) {
  const { g, id } = open(name);
  let sum = 0;
  for (let i = 0; i < runs; i++) sum += run(new Machine(g, dice(i * 7919 + 1)), days).shown(id(part))!;
  return sum / runs;
}

describe('examples', () => {
  test.each(EXAMPLES.map((e) => [e.name, e] as const))('“%s” is finished and runs', (_, e) => {
    const g = e.open();
    expect(e.about).toBeTruthy();
    expect(g.nodes.flatMap((n) => issuesOf(g, n))).toEqual([]);
    expect(() => run(new Machine(g), 100)).not.toThrow();
  });
  test('the first one uses all eight parts', () => expect(new Set(EXAMPLES[0]!.open().nodes.map((n) => n.kind)).size).toBe(8));

  test('a cold: every ill person is one more try', () => {
    const { g, id } = open('catching a cold'), m = new Average(g);
    let healthy = 995, ill = 5;
    for (let day = 0; day < 20; day++) {
      const caught = healthy * (1 - (1 - 0.002) ** ill);
      [healthy, ill] = [healthy - caught, caught];
      expect(run(m, 1).shown(id('Healthy'))).toBeCloseTo(healthy, 1);
      expect(m.shown(id('Ill'))).toBeCloseTo(ill, 1);
    }
    expect(average('catching a cold', 'Recovered', 40)).toBeGreaterThan(780);
  });
  test('weekly steps: the same as seven days with a steady rate', () => {
    for (const weeks of [1, 2, 5]) expect(Math.abs(average('weekly', 'Working', weeks) - 1000 * Math.exp(-0.7 * weeks))).toBeLessThan(3.5);
  });
  test('light bulbs: older ones fail more often', () => {
    for (const day of [10, 20, 40]) expect(Math.abs(average('light bulbs', 'Lit', day) - 1000 * Math.exp((-0.002 * day * (day - 1)) / 2))).toBeLessThan(3.5);
  });
  test('seasons: the chance follows the year', () => {
    const { g, id } = open('Seasons'), m = new Average(g);
    for (const day of [0, 91, 182, 274, 365, 400]) expect(run(m, day - m.day).chance(id('Catches a cold?'))).toBeCloseTo(0.05 + 0.04 * Math.sin((2 * Math.PI * day) / 365), 4);
  });
});
