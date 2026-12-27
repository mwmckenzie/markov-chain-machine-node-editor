// Short ways to draw a machine in a test.
import { bringDef, connect, emptyGraph, makeNode, pinsOf } from '../src/graph';
import type { GNode, Graph } from '../src/graph';
import type { Kind } from '../src/kinds';
import { Machine, dice } from '../src/machine';

/** The name of a part is its id as well. */
export function add(g: Graph, kind: Kind, id: string, more: Partial<GNode> = {}): GNode {
  const n = Object.assign(makeNode(kind, 0, 0, id), { id }, more);
  g.nodes.push(n);
  return n;
}
/** 'A.out > B.in', or the name of a socket on a custom node, such as 'X.Chance > S.chance' */
export function wire(g: Graph, ...wires: string[]) {
  for (const text of wires) {
    const [from, to] = text.split(' > ').map((end) => {
      const dot = end.indexOf('.'), node = end.slice(0, dot), name = end.slice(dot + 1);
      const pins = pinsOf(g, g.nodes.find((n) => n.id === node)!);
      return { node, pin: (pins.find((p) => p.id === name) ?? pins.find((p) => p.label === name))?.id ?? name };
    });
    const v = connect(g, from!, to!);
    if (!v.ok) throw new Error(`${text}: ${v.message}`);
  }
}
export function draw(parts: [Kind, string, Partial<GNode>?][], ...wires: string[]): Graph {
  const g = emptyGraph('Test');
  for (const [kind, id, more] of parts) add(g, kind, id, more);
  wire(g, ...wires);
  return g;
}
export const define = (g: Graph, id: string, graph: Graph, updated = 1) => bringDef(g, { id, updated, graph });

/** Every roll gives exactly the average. */
export class Average extends Machine {
  protected override roll(pool: number, chance: number) { return chance === 1 ? pool : Math.fround(pool * chance); }
}
export function run(m: Machine, days: number) {
  for (let i = 0; i < days; i++) m.runDay();
  return m;
}
export const seeded = (g: Graph, seed = 1) => new Machine(g, dice(seed));
