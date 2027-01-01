import { describe, expect, test } from 'vitest';
import { Doc } from '../src/doc';
import { EXAMPLES } from '../src/examples';
import { addFrames, makeFrame } from '../src/frames';
import { emptyGraph, fromFile, machineFile, nodeFile, readGraph, tidy } from '../src/graph';
import { KINDS } from '../src/kinds';
import { MAX_AMOUNT, labelOf, readTick, setTick } from '../src/tick';
import type { Tick, Unit } from '../src/tick';
import { draw, run, seeded } from './build';

const of = (name?: string, amount?: number, unit: Unit = 'day'): Tick => ({ ...(name ? { name } : {}), ...(amount ? { time: { amount, unit } } : {}) });
const after = (ticks: number, tick?: Tick) => labelOf({ tick }).time(ticks);

describe('what a tick is called', () => {
  test.each([
    ['a plain tick', undefined, 'tick', 'Tick', null],
    ['10 minutes', of('', 10, 'minute'), 'tick', 'Tick', '1 day 7 h 40 min'],
    ['5 seconds', of('', 5, 'second'), 'tick', 'Tick', '15 min 50 s'],
    ['1 second', of('', 1, 'second'), 'second', 'Second', null],
    ['1 day', of('', 1, 'day'), 'day', 'Day', null],
    ['1 week', of('', 1, 'week'), 'week', 'Week', null],
    ['pulse', of('pulse'), 'pulse', 'pulse', null],
    ['pulse, 10 minutes', of('pulse', 10, 'minute'), 'pulse', 'pulse', '1 day 7 h 40 min'],
  ])('%s', (_, tick, name, title, time) => {
    const label = labelOf({ tick });
    expect([label.name, label.title, label.time(190)]).toEqual([name, title, time]);
  });
  test('a typed word is shown as typed, and hides the time only when it is the unit itself', () => {
    expect(labelOf({ tick: of('PULSE of 9') }).title).toBe('PULSE of 9');
    expect([after(3, of('Day', 1, 'day')), after(3, of('day', 2, 'day')), after(3, of('round', 1, 'day'))]).toEqual([null, '6 days', '3 days']);
  });
  test('the name follows the time, until a word is typed in', () => {
    const g = emptyGraph(), name = () => labelOf(g).name;
    setTick(g, { time: { amount: 1, unit: 'day' } });
    expect(name()).toBe('day');
    setTick(g, { time: { amount: 10, unit: 'minute' } });
    expect(name()).toBe('tick');
    setTick(g, { name: 'pulse' });
    setTick(g, { time: { amount: 1, unit: 'week' } });
    expect([name(), g.tick]).toEqual(['pulse', { name: 'pulse', time: { amount: 1, unit: 'week' } }]);
    setTick(g, { name: '' });
    expect(name()).toBe('week');
    setTick(g, { time: undefined });
    expect([name(), 'tick' in g]).toEqual(['tick', false]);
  });
});

describe('the time that has passed', () => {
  test.each([
    [0, of('', 10, 'minute'), '0 min'],
    [1, of('', 0.5, 'second'), '0.5 s'],
    [3, of('', 0.5, 'second'), '1.5 s'],
    [3, of('', 0.1, 'hour'), '18 min'],
    [3, of('', 1 / 3, 'hour'), '1 h'],
    [1, of('', 1e-4, 'second'), '0.0001 s'],
    [24, of('', 2, 'hour'), '2 days'],
    [90_061, of('x', 1, 'second'), '1 day 1 h 1 min'],
    [86_461, of('x', 1, 'second'), '1 day 1 min 1 s'],
    [12, of('x', 1, 'week'), '12 weeks'],
    [14, of('x', 1, 'day'), '14 days'],
    [366, of('x', 1, 'day'), '1 year 1 day'],
    [2000, of('x', 1, 'year'), '2,000 years'],
  ])('%d ticks of %o', (ticks, tick, want) => expect(after(ticks, tick)).toBe(want));
});

describe('ticks in files', () => {
  const machine = (g: ReturnType<typeof emptyGraph>) => {
    const found = fromFile(machineFile(g));
    if (!('machine' in found)) throw new Error('not a machine');
    return found.machine;
  };
  test('they survive export and import', () => {
    for (const tick of [of('pulse'), of('', 0.5, 'second'), of('pulse', 10, 'minute')]) expect(machine({ ...draw([['node', 'A']]), tick }).tick).toEqual(tick);
  });
  test('damaged ones are repaired or left out', () => {
    for (const bad of [null, 7, 'day', [], {}, { name: '   ' }, { name: 5 }, { time: 5 }, { time: { amount: 0, unit: 'day' } }, { time: { amount: -1, unit: 'day' } }, { time: { amount: '1', unit: 'day' } }, { time: { amount: Infinity, unit: 'day' } }, { time: { amount: 1, unit: 'constructor' } }, { time: { amount: 1 } }]) expect(readTick(bad), JSON.stringify(bad)).toBeUndefined();
    expect(readTick({ name: '  a very long name for a tick  ', time: { amount: 1e99, unit: 'day', more: 1 }, more: 1 })).toEqual({ name: 'a very long name for', time: { amount: MAX_AMOUNT, unit: 'day' } });
    expect(readTick({ name: '<b>x</b>', time: { amount: 1, unit: 'moon' } })).toEqual({ name: '<b>x</b>' });
  });
  test('nothing is saved for a plain tick, so a machine from before stays the same', () => {
    const g = draw([['node', 'A']]), before = machineFile(g);
    expect(before).not.toMatch(/"tick"|"frames"/);
    expect(machineFile(machine(g))).toBe(before);
    setTick(g, { name: 'pulse' });
    expect(machineFile(g)).not.toBe(before);
    setTick(g, { name: '' });
    expect(machineFile(g)).toBe(before);
  });
  test('the order of changes doesn’t matter when two graphs are compared', () => {
    const frame = makeFrame({ x: 0, y: 0, w: 320, h: 192 }), a = emptyGraph(), b = emptyGraph();
    addFrames(a, [frame]);
    setTick(a, { name: 'pulse' });
    setTick(b, { name: 'pulse' });
    addFrames(b, [frame]);
    expect(JSON.stringify(tidy(a))).toBe(JSON.stringify(tidy(b)));
  });
  test('a custom node has none, because it can be used in any machine', () => {
    const graph = { ...draw([['node', 'A']]), tick: of('pulse') }, found = fromFile(nodeFile({ id: 'x', updated: 1, graph }));
    expect('node' in found && found.node.graph.tick).toBeUndefined();
    expect(readGraph({ nodes: [], wires: [], tick: of('pulse') }, true).tick).toBeUndefined();
  });
  test('undo brings the last one back', () => {
    const doc = new Doc(() => {});
    doc.edit((g) => setTick(g, { name: 'pulse' }));
    doc.undo();
    expect(labelOf(doc.graph).title).toBe('Tick');
    doc.redo();
    expect(labelOf(doc.graph).title).toBe('pulse');
  });
});

describe('only a label', () => {
  test('the examples count in days, and one in weeks', () => {
    expect(EXAMPLES.map((e) => labelOf(e.open()).title)).toEqual(['Day', 'Day', 'Week', 'Day', 'Day']);
  });
  test('the hints of the parts are right for every machine', () => {
    expect(Object.values(KINDS).flatMap((k) => [k.what, ...k.pins.map((p) => p.hint)]).filter((t) => /\bdays?\b|today/i.test(t))).toEqual([]);
  });
  test.each(EXAMPLES.map((e) => [e.name, e] as const))('“%s” gives the same numbers with frames and another tick', (_, e) => {
    const plain = e.open(), dressed = { ...structuredClone(plain), tick: of('pulse', 10, 'minute'), frames: [makeFrame({ x: 0, y: 0, w: 320, h: 192 })] };
    delete plain.tick;
    const a = run(seeded(plain), 200), b = run(seeded(dressed), 200);
    for (const n of plain.nodes) expect(b.history(n.id), n.name).toEqual(a.history(n.id));
  });
});
