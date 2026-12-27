import { describe, expect, test } from 'vitest';
import { epidemic } from '../src/example';
import { fromFile } from '../src/graph';
import type { Graph } from '../src/graph';
import { Machine, dice } from '../src/machine';
import explorer from './fixtures/explorer.json';
import { Average, draw, run, seeded } from './build';

const shown = (m: Machine, ...ids: string[]) => ids.map((id) => m.shown(id));

describe('nodes', () => {
  test('a group moves on by one node a day, and stays in the last one', () => {
    const m = seeded(draw([['node', 'A', { value: 100 }], ['node', 'B'], ['node', 'C']], 'A.out > B.in', 'B.out > C.in'));
    const days = [shown(m, 'A', 'B', 'C')];
    for (let i = 0; i < 4; i++) days.push(shown(run(m, 1), 'A', 'B', 'C'));
    expect(days).toEqual([[100, 0, 0], [0, 100, 0], [0, 0, 100], [0, 0, 100], [0, 0, 100]]);
  });
  test('the order in which nodes were added makes no difference', () => {
    const m = seeded(draw([['node', 'C'], ['node', 'B'], ['node', 'A', { value: 100 }]], 'A.out > B.in', 'B.out > C.in'));
    expect(shown(run(m, 1), 'A', 'B', 'C')).toEqual([0, 100, 0]);
    expect(shown(run(m, 1), 'A', 'B', 'C')).toEqual([0, 0, 100]);
  });
  test('several arrivals add up', () => {
    const m = seeded(draw([['node', 'A', { value: 5 }], ['node', 'B', { value: 7 }], ['node', 'C', { value: 1 }]], 'A.out > C.in', 'B.out > C.in'));
    expect(run(m, 1).shown('C')).toBe(13);
  });
  test('two nodes can swap their groups', () => {
    const m = seeded(draw([['node', 'A', { value: 5 }], ['node', 'B', { value: 7 }]], 'A.out > B.in', 'B.out > A.in'));
    expect(shown(run(m, 1), 'A', 'B')).toEqual([7, 5]);
  });
});

describe('sources and sinks', () => {
  test('a source and a node count the days, and a sink starts again every day', () => {
    const m = seeded(draw([['source', 'One', { value: 1 }], ['node', 'Days'], ['sink', 'Sink']], 'One.out > Days.in', 'One.out > Sink.in'));
    for (let day = 1; day <= 10; day++) expect(shown(run(m, 1), 'Days', 'Sink')).toEqual([day, 1]);
  });
  test('things that reach a sink leave the machine', () => {
    const m = seeded(draw([['node', 'A', { value: 50 }], ['sink', 'S']], 'A.out > S.in'));
    run(m, 1);
    expect([m.things(), m.history('S').at(-1)]).toEqual([0, 50]);
  });
});

describe('splitters', () => {
  const split = (value: number, chance: number, seed = 1) => {
    const m = seeded(draw([['node', 'N', { value }], ['splitter', 'S', { chance }], ['node', 'A'], ['node', 'B']], 'N.out > S.in', 'S.a > A.in', 'S.b > B.in'), seed);
    return shown(run(m, 1), 'A', 'B') as [number, number];
  };
  test('everything goes to A or else to B', () => {
    for (const chance of [0, 0.01, 0.5, 0.99, 1]) for (const value of [1, 7, 100, 101, 5000, 1e6]) {
      const [a, b] = split(value, chance);
      expect(a + b).toBe(value);
      expect(Number.isInteger(a) && a >= 0 && b >= 0).toBe(true);
    }
  });
  test('0 and 1 leave nothing to luck', () => {
    expect(split(1000, 0)).toEqual([0, 1000]);
    expect(split(1000, 1)).toEqual([1000, 0]);
  });
  // The dice take a different shortcut for small, rare and large groups.
  test.each([[60, 0.3], [100, 0.9], [5000, 0.01], [5000, 0.98], [100_000, 0.3], [100_000, 0.7]])('%d things with the chance %f: average and spread are right', (n, p) => {
    const rolls = Array.from({ length: 3000 }, (_, i) => split(n, p, i * 7919 + 1)[0]);
    const mean = rolls.reduce((a, b) => a + b) / rolls.length, spread = Math.sqrt(rolls.reduce((s, r) => s + (r - mean) ** 2, 0) / rolls.length);
    const should = Math.sqrt(n * p * (1 - p));
    expect(Math.abs(mean - n * p)).toBeLessThan((4 * should) / Math.sqrt(rolls.length));
    expect(spread / should).toBeGreaterThan(0.93);
    expect(spread / should).toBeLessThan(1.07);
  });
  test('a number can grow, but things can’t', () => {
    const number = draw([['source', 'Cases', { value: 10 }], ['source', 'Rate', { value: 2 }], ['adjuster', 'Adj'], ['splitter', 'S'], ['sink', 'New'], ['sink', 'Rest']],
      'Rate.out > Adj.in', 'Adj.chance > S.chance', 'Cases.out > S.in', 'S.a > New.in', 'S.b > Rest.in');
    expect(shown(run(seeded(number), 2), 'New')).toEqual([20]);
    const things = draw([['node', 'N', { value: 10 }], ['source', 'Rate', { value: 2 }], ['adjuster', 'Adj'], ['splitter', 'S'], ['node', 'A'], ['node', 'B']],
      'Rate.out > Adj.in', 'Adj.chance > S.chance', 'N.out > S.in', 'S.a > A.in', 'S.b > B.in');
    expect(shown(run(seeded(things), 1), 'A', 'B')).toEqual([10, 0]);
  });
  test('splitters in a row work within one day', () => {
    const m = new Average(draw([['node', 'N', { value: 100 }], ['splitter', 'S'], ['splitter', 'T'], ['node', 'A'], ['node', 'B'], ['node', 'C']], 'N.out > S.in', 'S.a > A.in', 'S.b > T.in', 'T.a > B.in', 'T.b > C.in'));
    expect(shown(run(m, 1), 'A', 'B', 'C')).toEqual([50, 25, 25]);
  });
});

describe('pumps, adjusters and sensors', () => {
  test('a pump never moves more than there is', () => {
    const m = seeded(draw([['node', 'N', { value: 25 }], ['source', 'Ten', { value: 10 }], ['pump', 'P'], ['node', 'M']], 'Ten.out > P.amount', 'N.pool > P.from', 'P.out > M.in'));
    const days = Array.from({ length: 4 }, () => shown(run(m, 1), 'N', 'M'));
    expect(days).toEqual([[15, 10], [5, 20], [0, 25], [0, 25]]);
  });
  test('a pump takes its part before the node sends the rest on', () => {
    const m = seeded(draw([['node', 'N', { value: 25 }], ['node', 'Next'], ['source', 'Ten', { value: 10 }], ['pump', 'P'], ['node', 'M']], 'N.out > Next.in', 'Ten.out > P.amount', 'N.pool > P.from', 'P.out > M.in'));
    expect(shown(run(m, 1), 'N', 'Next', 'M')).toEqual([0, 15, 10]);
  });
  test('an adjuster uses the typed number until a wire is plugged in', () => {
    const g = draw([['node', 'N', { value: 100 }], ['adjuster', 'Adj', { value: 0.25 }], ['splitter', 'S'], ['node', 'A'], ['node', 'B'], ['source', 'Q', { value: 0.75 }]], 'Adj.chance > S.chance', 'N.out > S.in', 'S.a > A.in', 'S.b > B.in');
    expect(shown(run(new Average(g), 1), 'A', 'B')).toEqual([25, 75]);
    g.wires.push({ id: 'w', from: { node: 'Q', pin: 'out' }, to: { node: 'Adj', pin: 'in' } });
    expect(shown(run(new Average(g), 1), 'A', 'B')).toEqual([75, 25]);
  });
  test('an adjuster that follows slowly gets there in the end', () => {
    const smooth = { on: true, obs: [0, 10] as [number, number], map: [0.2, 0.6] as [number, number], freq: 0.05, damp: 1, response: 0 };
    const m = seeded(draw([['source', 'Q', { value: 10 }], ['adjuster', 'Adj', { smooth }], ['node', 'N'], ['splitter', 'S']], 'Q.out > Adj.in', 'Adj.chance > S.chance', 'N.out > S.in'));
    const early = run(m, 2).chance('S')!, late = run(m, 200).chance('S')!;
    expect(early).toBeGreaterThanOrEqual(0.2);
    expect(early).toBeLessThan(0.4);
    expect(late).toBeCloseTo(0.6, 3);
  });
  test('sensors read each other on the same day, in any order', () => {
    const m = seeded(draw([['dual', 'D', { op: 0 }], ['sensor', 'S'], ['node', 'N', { value: 4 }], ['source', 'Q', { value: 3 }], ['sink', 'K']], 'N.read > S.read', 'S.out > D.a', 'Q.out > D.b', 'D.out > K.in'));
    expect(run(m, 1).history('D')).toEqual([7]);
    expect(m.history('K')).toEqual([7]);
  });
});

describe('while it is edited', () => {
  const pair = () => draw([['node', 'A', { value: 100 }], ['node', 'B']], 'A.out > B.in');
  test('values are worked out before the first day', () => {
    const m = seeded(draw([['source', 'P', { value: 6 }], ['source', 'Q', { value: 3 }], ['dual', 'D', { op: 3 }], ['sink', 'K']], 'P.out > D.a', 'Q.out > D.b', 'D.out > K.in'));
    expect(shown(m, 'D', 'K')).toEqual([2, 2]);
  });
  test('a new wire or setting leaves the groups alone', () => {
    const g = pair(), m = run(seeded(g), 1);
    g.nodes[0]!.value = 40;
    m.build(g);
    expect(shown(m, 'A', 'B')).toEqual([0, 100]);
  });
  test('a typed number goes into the node at once, and only once', () => {
    const g = pair(), m = run(seeded(g), 1);
    g.nodes[0]!.value = 40;
    m.build(g, true);
    expect(shown(m, 'A', 'B')).toEqual([40, 100]);
    run(m, 1);
    m.build(g, true);
    expect(shown(m, 'A', 'B')).toEqual([0, 140]);
  });
  test('reset goes back to the start', () => {
    const g = pair(), m = run(seeded(g), 5);
    m.reset(g, dice(1));
    expect([m.day, ...shown(m, 'A', 'B'), m.history('A').length]).toEqual([0, 100, 0, 0]);
  });
  test('unfinished parts wait instead of failing', () => {
    for (const kind of ['node', 'splitter', 'sensor', 'dual', 'adjuster', 'pump', 'source', 'sink'] as const) expect(() => run(seeded(draw([[kind, 'X']])), 3)).not.toThrow();
  });
});

describe('whole machines', () => {
  test('the epidemic never gains or loses a thing, and the same dice give the same run', () => {
    const g = epidemic(), all = () => {
      const m = seeded(g, 5);
      return Array.from({ length: 200 }, () => {
        expect(run(m, 1).things()).toBe(10_000);
        return g.nodes.map((n) => m.shown(n.id));
      });
    };
    expect(all()).toEqual(all());
    const other = run(seeded(g, 6), 60);
    expect(g.nodes.map((n) => other.shown(n.id))).not.toEqual(all()[59]);
  });

  const network = () => {
    const found = fromFile(JSON.stringify(explorer.graph));
    return 'machine' in found ? found.machine : (null as never);
  };
  const values = explorer.values as Record<string, number[]>;
  test('the explorer’s whole network gives exactly the explorer’s numbers', () => {
    // The explorer lets its parts act in the order of their list.
    class Listed extends Average {
      protected override order(g: Graph) { return [...g.nodes]; }
    }
    const m = new Listed(network());
    explorer.days.forEach((day, i) => {
      run(m, day - m.day);
      for (const id in values) expect(id.startsWith('n') && (m.history(id).at(-1) ?? 0), `${id} on day ${day}`).toBe(values[id]![i]);
    });
  });
  test('the only difference in the order that follows from the wires: a chance counts on the same day', () => {
    // In the explorer's list, some chances are set after the dice were rolled, so they count a day later.
    class SetFirst extends Average {
      protected override order(g: Graph) {
        const adjusters = new Set(g.nodes.filter((n) => n.kind === 'adjuster').map((n) => n.id));
        const first = new Set(g.wires.filter((w) => adjusters.has(w.to.node)).map((w) => w.from.node));
        return [...g.nodes.filter((n) => first.has(n.id)), ...g.nodes.filter((n) => !first.has(n.id))];
      }
    }
    const g = network(), mine = new Average(g), other = new SetFirst(network());
    for (let day = 1; day <= 300; day++) {
      run(mine, 1);
      run(other, 1);
      for (const n of g.nodes) if (n.kind === 'node') expect(Math.abs(mine.shown(n.id)! - other.shown(n.id)!)).toBeLessThan(0.05);
    }
  });
});
