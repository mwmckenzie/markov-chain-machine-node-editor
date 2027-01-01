import { describe, expect, test } from 'vitest';
import { Doc } from '../src/doc';
import { EXAMPLES } from '../src/examples';
import { FRAME_COLORS, MIN_H, MIN_W, addFrames, around, holds, makeFrame, removeFrames } from '../src/frames';
import { bringDef, connect, emptyGraph, findNode, flatten, fromFile, issuesOf, machineFile, nodeFile, orderSurface, pinsOf, readGraph, removeNodes, setSetting, settingOf, surfaceOf, tidy, toggleShown, tryConnect, typeOf, updateDefs, uses } from '../src/graph';
import type { Graph } from '../src/graph';
import { KINDS, PARTS, TYPES } from '../src/kinds';
import type { Kind, PortType } from '../src/kinds';
import { add, Average, define, draw, run, seeded, wire } from './build';

const reopen = (g: Graph) => {
  const found = fromFile(machineFile(g));
  if (!('machine' in found)) throw new Error('not a machine');
  return found.machine;
};
const refuse = (g: Graph, from: string, to: string) => {
  const end = (t: string) => ({ node: t.split('.')[0]!, pin: t.split('.')[1]! }), v = tryConnect(g, end(from), end(to));
  return v.ok ? 'fits' : v.message;
};

describe('parts and wires', () => {
  test('there are exactly eight parts, each with its own color', () => {
    expect(PARTS).toEqual(['node', 'splitter', 'sensor', 'dual', 'adjuster', 'pump', 'source', 'sink']);
    expect(new Set(PARTS.map((k) => KINDS[k].color)).size).toBe(8);
    expect(new Set(Object.values(TYPES).map((t) => t.color)).size).toBe(6);
  });
  test('every output fits exactly the inputs it should', () => {
    const g = draw(PARTS.flatMap((k): [Kind, string][] => [[k, k], [k, `${k}2`]]));
    const fits: Record<string, string[]> = {};
    for (const from of PARTS) for (const p of pinsOf(g, findNode(g, from)!)) if (p.dir === 'out') {
      fits[`${from}.${p.id}`] = PARTS.flatMap((to) => pinsOf(g, findNode(g, `${to}2`)!).filter((q) => q.dir === 'in' && refuse(g, `${from}.${p.id}`, `${to}2.${q.id}`) === 'fits').map((q) => `${to}.${q.id}`));
    }
    const flow = ['node.in', 'splitter.in', 'sink.in'], look = ['sensor.read', 'dual.a', 'dual.b'];
    const number = ['node.in', 'splitter.in', 'sensor.read', 'dual.a', 'dual.b', 'adjuster.in', 'pump.amount', 'sink.in'];
    const open = ['node.in', 'splitter.in', 'adjuster.in', 'pump.amount', 'sink.in'];
    expect(fits).toEqual({
      'node.out': flow, 'node.pool': ['pump.from'], 'node.read': look,
      'splitter.read': look, 'splitter.a': open, 'splitter.b': open,
      'sensor.out': number, 'dual.out': number, 'source.out': number,
      'adjuster.chance': ['splitter.chance'], 'pump.out': flow, 'pump.read': look, 'sink.read': look,
    });
  });
  test('wires can be drawn from either end, and refused ones say why', () => {
    const g = draw([['node', 'A'], ['node', 'B'], ['sensor', 'S']]);
    expect(refuse(g, 'B.in', 'A.out')).toBe('fits');
    expect(refuse(g, 'A.out', 'B.out')).toBe('Both of these are outputs');
    expect(refuse(g, 'A.out', 'S.read')).toMatch('Use its Count pin');
  });
  test('an output for things takes one wire, and a new one replaces it', () => {
    const g = draw([['node', 'A'], ['node', 'B'], ['node', 'C']], 'A.out > B.in');
    wire(g, 'A.out > C.in');
    expect(g.wires.map((w) => w.to.node)).toEqual(['C']);
  });
  test('a splitter takes on the type of what comes in, and never mixes', () => {
    const g = draw([['node', 'N'], ['source', 'Q'], ['splitter', 'S'], ['adjuster', 'Adj']]);
    expect(typeOf(g, { node: 'S', pin: 'a' })).toBe('any');
    wire(g, 'N.out > S.in');
    expect(typeOf(g, { node: 'S', pin: 'a' })).toBe('things');
    expect(refuse(g, 'Q.out', 'S.in')).toMatch('can’t mix');
    expect(refuse(g, 'S.a', 'Adj.in')).not.toBe('fits');
  });
  test('circles need a node in between', () => {
    const g = draw([['splitter', 'S'], ['splitter', 'T'], ['sensor', 'P'], ['sensor', 'Q'], ['node', 'N']], 'S.a > T.in', 'P.out > Q.read');
    expect(refuse(g, 'T.a', 'S.in')).toMatch('round forever');
    expect(refuse(g, 'Q.out', 'P.read')).toMatch('can’t read itself');
    wire(g, 'T.a > N.in', 'N.out > S.in');
  });
  test('unfinished parts say what they need', () => {
    const g = draw([['node', 'N'], ['splitter', 'S'], ['dual', 'D'], ['adjuster', 'J'], ['pump', 'P'], ['source', 'Q'], ['sink', 'K']], 'N.out > S.in');
    const all = Object.fromEntries(g.nodes.map((n) => [n.id, issuesOf(g, n).length]));
    expect(all).toEqual({ N: 0, S: 2, D: 1, J: 1, P: 3, Q: 0, K: 1 });
  });
});

/** Counts days, shows the count, how much a day adds, and the first day. */
function counter() {
  const g = draw([['source', 'One', { value: 1 }], ['node', 'Days']], 'One.out > Days.in');
  for (const [node, key] of [['Days', 'read'], ['One', 'value'], ['Days', 'start']] as const) toggleShown(g, node, key);
  return g;
}

describe('custom nodes', () => {
  test('a day counter can be reused, and every copy has its own numbers', () => {
    const g = emptyGraph();
    define(g, 'counter', counter());
    add(g, 'custom', 'X', { def: 'counter' });
    add(g, 'custom', 'Y', { def: 'counter', values: { 'One.value': 7, 'Days.start': 90 } });
    const m = run(seeded(g), 3);
    expect([m.shown('X'), m.shown('Y'), m.output('Y', 'Days.read')]).toEqual([3, 111, 111]);
    expect(settingOf(g, g.nodes[0]!, 'One.value')).toEqual({ value: 1 });
  });
  test('a wire takes the place of a number on the surface', () => {
    const g = emptyGraph();
    define(g, 'counter', counter());
    add(g, 'custom', 'X', { def: 'counter', values: { 'One.value': 7 } });
    add(g, 'source', 'Q', { value: 2 });
    wire(g, 'Q.out > X.One.value');
    expect(run(seeded(g), 3).shown('X')).toBe(6);
  });
  test('a season node with the day counter inside follows the wave', () => {
    const season = emptyGraph('Season');
    define(season, 'counter', counter());
    add(season, 'custom', 'C', { def: 'counter' });
    add(season, 'source', 'Year', { value: 365 });
    add(season, 'dual', 'Wave', { op: 12 });
    wire(season, 'C.Days.read > Wave.a', 'Year.out > Wave.b');
    toggleShown(season, 'Wave', 'out');
    const g = emptyGraph();
    define(g, 'season', season);
    add(g, 'custom', 'S', { def: 'season' });
    const m = seeded(reopen(g));
    for (const day of [0, 91, 200, 365]) expect(run(m, day - m.day).output('S', 'Wave.out')).toBeCloseTo(Math.sin((2 * Math.PI * day) / 365), 4);
  });
  test('each type of port passes on what it should', () => {
    // Moves some things from the pool at the input, splits them, and reports on it.
    const inside = draw([
      ['input', 'pool', { port: 'pool' }], ['input', 'amount', { port: 'number' }], ['input', 'chance', { port: 'chance' }], ['input', 'things', { port: 'things' }], ['input', 'look', { port: 'reading' }],
      ['pump', 'P'], ['splitter', 'S'], ['sensor', 'R'], ['output', 'a', { port: 'things' }], ['output', 'b', { port: 'things' }], ['output', 'moved', { port: 'reading' }], ['output', 'seen', { port: 'number' }]],
    'pool.out > P.from', 'amount.out > P.amount', 'P.out > S.in', 'things.out > S.in', 'chance.out > S.chance', 'S.a > a.in', 'S.b > b.in', 'P.read > moved.in', 'look.out > R.read', 'R.out > seen.in');
    const parts: Parameters<typeof draw>[0] = [['node', 'N', { value: 100 }], ['node', 'More', { value: 60 }], ['source', 'Q', { value: 40 }], ['adjuster', 'J', { value: 0.25 }], ['node', 'A'], ['node', 'B'], ['sensor', 'M'], ['sink', 'K']];
    const g = draw(parts);
    define(g, 'x', inside);
    add(g, 'custom', 'X', { def: 'x' });
    wire(g, 'N.pool > X.pool', 'Q.out > X.amount', 'J.chance > X.chance', 'More.out > X.things', 'N.read > X.look', 'X.a > A.in', 'X.b > B.in', 'X.moved > M.read', 'X.seen > K.in');
    const flat = draw([...parts, ['pump', 'P'], ['splitter', 'S'], ['sensor', 'R']],
      'N.pool > P.from', 'Q.out > P.amount', 'P.out > S.in', 'More.out > S.in', 'J.chance > S.chance', 'S.a > A.in', 'S.b > B.in', 'P.read > M.read', 'N.read > R.read', 'R.out > K.in');
    expect(g.nodes.flatMap((n) => issuesOf(g, n))).toEqual([]);
    const m = new Average(g), n = new Average(flat);
    for (let day = 0; day < 6; day++) {
      run(m, 1);
      run(n, 1);
      for (const [, id] of parts) expect(m.shown(id), `${id} on day ${m.day}`).toBe(n.shown(id));
    }
    expect(m.shown('A')! + m.shown('B')! + m.shown('N')!).toBe(160);
  });
  test('ports refuse the wrong type', () => {
    const types: PortType[] = ['things', 'number', 'reading', 'pool', 'chance'];
    const g = draw([['node', 'N'], ['source', 'Q'], ['adjuster', 'J']]);
    types.forEach((port) => {
      define(g, port, draw([['input', port, { port }]]));
      add(g, 'custom', `X${port}`, { def: port });
    });
    const fits = (from: string) => types.filter((t) => refuse(g, from, `X${t}.${t}`) === 'fits');
    expect(fits('N.out')).toEqual(['things']);
    expect(fits('N.pool')).toEqual(['pool']);
    expect(fits('N.read')).toEqual(['reading']);
    expect(fits('Q.out')).toEqual(['number', 'reading']);
    expect(fits('J.chance')).toEqual(['chance']);
  });
  test('the surface can be named, sorted and hidden', () => {
    const g = counter();
    expect(surfaceOf(g).map((f) => f.name)).toEqual(['Days count', 'One', 'Days start']);
    orderSurface(g, ['One.value', 'Days.start', 'Days.read']);
    g.shown![0]!.name = 'Per day';
    toggleShown(g, 'Days', 'start');
    expect(surfaceOf(g).map((f) => f.name)).toEqual(['Per day', 'Days count']);
    removeNodes(g, new Set(['One']));
    expect(surfaceOf(g).map((f) => f.id)).toEqual(['Days.read']);
  });
  test('a socket that is wired inside is not offered outside', () => {
    const g = draw([['source', 'Q'], ['adjuster', 'J']]);
    toggleShown(g, 'J', 'in');
    wire(g, 'Q.out > J.in');
    expect(surfaceOf(g)[0]!.used).toBe(true);
    const outer = emptyGraph();
    define(outer, 'x', g);
    expect(pinsOf(outer, add(outer, 'custom', 'X', { def: 'x' }))).toEqual([]);
  });
  test('a newer version counts everywhere, at any depth, and keeps the numbers of each copy', () => {
    const middle = emptyGraph('Middle');
    define(middle, 'counter', counter());
    add(middle, 'custom', 'C', { def: 'counter', values: { 'Days.start': 5 } });
    const g = emptyGraph();
    define(g, 'middle', middle);
    add(g, 'custom', 'M', { def: 'middle' });
    const graph = counter();
    setSetting(findNode(graph, 'One')!, 'value', 10);
    expect(updateDefs(g, (id) => (id === 'counter' ? { id, updated: 2, graph } : undefined))).toBe(true);
    expect(run(seeded(g), 2).shown('M')).toBe(25);
    expect([uses(g, 'counter'), uses(counter(), 'middle')]).toEqual([true, false]);
  });
  test('an older version never replaces a newer one', () => {
    const g = emptyGraph();
    define(g, 'c', counter(), 5);
    bringDef(g, { id: 'c', updated: 3, graph: emptyGraph('Old') });
    expect(g.defs[0]!.graph.nodes).toHaveLength(2);
  });
  test('taken apart, only the eight parts are left', () => {
    for (const e of EXAMPLES) expect(flatten(e.open()).graph.nodes.every((n) => PARTS.includes(n.kind as never))).toBe(true);
  });
});

describe('files', () => {
  test.each(EXAMPLES.map((e) => [e.name, e] as const))('“%s” stays the same after export and import', (_, e) => {
    const g = tidy(e.open());
    expect(reopen(g)).toEqual(g);
  });
  test('custom nodes have their own files', () => {
    const def = { id: 'counter', updated: 5, graph: counter() }, found = fromFile(nodeFile(def));
    expect('node' in found && found.node).toEqual(def);
  });
  test('nodes that are not used stay out of the file', () => {
    const g = emptyGraph();
    define(g, 'counter', counter());
    expect(reopen(g).defs).toEqual([]);
  });
  test('damaged files are refused or repaired', () => {
    expect(() => fromFile('no json')).toThrow(SyntaxError);
    expect(() => fromFile('{}')).toThrow('neither');
    expect(() => fromFile('null')).toThrow('neither');
    expect(() => fromFile('{"format":"markov-machine"}')).toThrow('damaged');
    const g = readGraph({
      nodes: [null, { kind: 'rocket' }, { kind: 'constructor' }, { id: 'a', kind: 'node', value: -5, x: 'left' }, { id: 'a', kind: 'node' }, { id: 'd', kind: 'dual', op: 999 }, { id: 's', kind: 'splitter', chance: 7 }],
      wires: [null, {}, { from: { node: 'a', pin: 'out' }, to: { node: 'gone', pin: 'in' } }, { from: { node: 'a', pin: 'out' }, to: { node: 'd', pin: 'a' } }, { id: 'good', from: { node: 'a', pin: 'out' }, to: { node: 's', pin: 'in' } }],
    });
    expect(g.nodes.map((n) => [n.id, n.value, n.x, n.op, n.chance])).toEqual([['a', 0, 0, 2, 0.5], ['d', 0, 0, 2, 0.5], ['s', 0, 0, 2, 1]]);
    expect(g.wires.map((w) => w.id)).toEqual(['good']);
  });
  test('files from the first version still open', () => {
    const g = readGraph({
      nodes: [{ id: 'n', kind: 'node', value: 100 }, { id: 's', kind: 'splitter', outcomes: [{ id: 'x', name: 'Ill', chance: 0.25 }, { id: 'y', name: 'Well', chance: 1 }] }, { id: 'a', kind: 'node' }, { id: 'b', kind: 'node' }],
      wires: [['n', 'out', 's', 'in'], ['s', 'o:x', 'a', 'in'], ['s', 'o:y', 'b', 'in']].map(([a, p, b, q]) => ({ from: { node: a, pin: p }, to: { node: b, pin: q } })),
    });
    const m = run(new Average(g), 1);
    expect([m.shown('a'), m.shown('b'), findNode(g, 's')!.routes]).toEqual([25, 75, ['Ill', 'Well']]);
  });
});

describe('frames', () => {
  const box = { x: 16, y: 32, w: 400, h: 240 };
  test('there is a small palette, without the colors of the wire types', () => {
    const wires = new Set(Object.values(TYPES).map((t) => t.color));
    expect(Object.values(FRAME_COLORS).filter((c) => wires.has(c))).toEqual([]);
  });
  test('they survive export and import, in machines and in custom nodes', () => {
    const g = draw([['node', 'A']]), inside = counter();
    addFrames(g, [{ ...makeFrame(box, 'Gut', 'rust'), id: 'f' }, makeFrame(box)]);
    addFrames(inside, [makeFrame(box, 'Inside')]);
    define(g, 'counter', inside);
    add(g, 'custom', 'X', { def: 'counter' });
    expect(reopen(g)).toEqual(g);
    expect(reopen(g).frames![0]).toEqual({ id: 'f', name: 'Gut', color: 'rust', ...box });
    const def = { id: 'counter', updated: 5, graph: inside }, found = fromFile(nodeFile(def));
    expect('node' in found && found.node).toEqual(def);
  });
  test('damaged ones are repaired or left out', () => {
    const g = readGraph({ nodes: [], wires: [], frames: [null, 7, [], { id: 'a', name: '  ', x: 'left', y: null, w: -5, h: 1e99, color: 'constructor' }, { id: 'a' }, { id: 'b', name: 'x'.repeat(200), w: 320, h: Infinity, color: '#8fe35a', extra: 1 }] });
    expect(g.frames).toEqual([
      { id: 'a', name: 'Frame', x: 0, y: 0, w: MIN_W, h: 1e6, color: 'indigo' },
      { id: 'b', name: 'x'.repeat(80), x: 0, y: 0, w: 320, h: 192, color: 'indigo' },
    ]);
    expect(Object.keys(readGraph({ nodes: [], wires: [], frames: 'none' }))).not.toContain('frames');
  });
  test('without frames, nothing about them is saved', () => {
    const g = draw([['node', 'A']]), before = machineFile(g), f = makeFrame(box);
    addFrames(g, [f]);
    expect(machineFile(g)).not.toBe(before);
    removeFrames(g, new Set([f.id]));
    expect(machineFile(g)).toBe(before);
    expect(machineFile({ ...g, frames: [] })).toBe(before);
  });
  test('one fits around its parts, on the grid, and holds only what is completely inside', () => {
    const parts = [{ x: 5, y: 10, w: 168, h: 200 }, { x: 300, y: 40, w: 168, h: 90 }], f = around(parts);
    expect([f.x, f.y, f.w, f.h].every((v) => v % 16 === 0)).toBe(true);
    expect(parts.every((p) => holds(f, p))).toBe(true);
    expect(holds(f, { ...parts[0]!, x: f.x - 1 })).toBe(false);
    expect(around([{ x: 0, y: 0, w: 1, h: 1 }])).toMatchObject({ w: MIN_W, h: MIN_H });
    expect(holds(around([f]), f)).toBe(true);
  });
  test('deleting one leaves the parts, and undo brings it back', () => {
    const doc = new Doc(() => {}, draw([['node', 'A']])), f = makeFrame(box);
    doc.edit((g) => addFrames(g, [f]));
    doc.select([], null, [f.id]);
    expect([doc.selected.size, doc.only, doc.any]).toEqual([0, undefined, true]);
    doc.deleteSelected();
    expect([doc.graph.nodes.length, doc.graph.frames, doc.frames.size]).toEqual([1, undefined, 0]);
    doc.undo();
    expect(doc.graph.frames).toEqual([f]);
    doc.undo();
    expect(doc.graph.frames).toBeUndefined();
  });
  test.each(EXAMPLES.map((e) => [e.name, e] as const))('“%s” gives the same numbers with and without them', (_, e) => {
    const plain = e.open(), framed = structuredClone(plain), a = seeded(plain), b = seeded(framed);
    for (let day = 1; day <= 60; day++) {
      // Drawing a frame while the machine runs builds the engine again.
      addFrames(framed, [makeFrame(box)]);
      b.build(framed);
      run(a, 1);
      run(b, 1);
      for (const n of plain.nodes) expect(b.shown(n.id), `${n.name} on day ${day}`).toBe(a.shown(n.id));
    }
  });
});

describe('undo', () => {
  test('goes back and forth, one step at a time', () => {
    const doc = new Doc(() => {});
    doc.edit((g) => add(g, 'node', 'A'));
    doc.hold(); // a drag is one step, however many moves it has
    for (let x = 1; x <= 5; x++) doc.edit(() => { doc.node('A')!.x = x; });
    doc.release();
    doc.undo();
    expect(doc.node('A')!.x).toBe(0);
    doc.undo();
    expect([doc.graph.nodes.length, doc.canUndo]).toEqual([0, false]);
    doc.redo();
    doc.redo();
    expect([doc.node('A')!.x, doc.canRedo]).toEqual([5, false]);
  });
  test('deleting a part takes its wires along, and undo brings both back', () => {
    const doc = new Doc(() => {}, draw([['node', 'A'], ['node', 'B']], 'A.out > B.in'));
    doc.select(['A']);
    doc.deleteSelected();
    expect([doc.graph.nodes.length, doc.graph.wires.length, doc.selected.size]).toEqual([1, 0, 0]);
    doc.undo();
    expect([doc.graph.nodes.length, doc.graph.wires.length]).toEqual([2, 1]);
  });
  test('undo and redo during a drag do nothing, and lose nothing', () => {
    const doc = new Doc(() => {}), names = () => doc.graph.nodes.map((n) => n.id).join('');
    for (const id of ['A', 'B', 'C']) doc.edit((g) => add(g, 'node', id));
    doc.undo();
    doc.hold();
    for (let i = 0; i < 3; i++) {
      doc.undo();
      doc.redo();
    }
    expect(names()).toBe('AB');
    doc.release(); // nothing was moved
    expect([doc.canUndo, doc.canRedo]).toEqual([true, true]);
    doc.redo();
    expect(names()).toBe('ABC');
    for (let i = 0; i < 3; i++) doc.undo();
    expect([names(), doc.canUndo]).toEqual(['', false]);
  });
  test('nothing changed is not a step', () => {
    const doc = new Doc(() => {}, draw([['node', 'A']]));
    doc.edit(() => {});
    expect(doc.canUndo).toBe(false);
    expect(connect(doc.graph, { node: 'A', pin: 'out' }, { node: 'A', pin: 'pool' }).ok).toBe(false);
  });
});
