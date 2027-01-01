// A small epidemic (susceptible, exposed, infectious, recovered) that uses all eight parts.
import { connect, emptyGraph, makeNode } from './graph';
import type { GNode, Graph } from './graph';
import type { Kind } from './kinds';

export function epidemic(): Graph {
  const g = emptyGraph('Small epidemic');
  g.tick = { time: { amount: 1, unit: 'day' } };
  const add = (kind: Kind, name: string, x: number, y: number, more: Partial<GNode> = {}) => {
    const n = Object.assign(makeNode(kind, x, y, name), more);
    g.nodes.push(n);
    return n;
  };
  const wire = (a: GNode, from: string, b: GNode, to: string) => {
    const v = connect(g, { node: a.id, pin: from }, { node: b.id, pin: to });
    if (!v.ok) throw new Error(`${a.name} to ${b.name}: ${v.message}`);
  };

  const S = add('node', 'Susceptible', 0, 0, { value: 9990 });
  const pump = add('pump', 'Infections', 256, 0);
  const E = add('node', 'Exposed', 512, 0, { value: 10 });
  const ill = add('splitter', 'Incubation', 768, 0, { chance: 0.25, routes: ['Falls ill', 'Not yet'] });
  const I = add('node', 'Infectious', 1040, 0);
  const heal = add('splitter', 'Recovery', 1296, 0, { chance: 0.2, routes: ['Recovers', 'Still ill'] });
  const R = add('node', 'Recovered', 1568, 0);

  const total = add('sink', 'Total', 1296, 416);
  const share = add('dual', 'Susceptible share', -544, 336, { op: 3 });
  const rate = add('source', 'Infection rate', -544, 576, { value: 0.5 });
  const force = add('dual', 'Chance to infect', -288, 416, { op: 2 });
  const adjust = add('adjuster', 'Spread', -32, 448);
  const count = add('sensor', 'Infectious today', -32, 320);
  const spread = add('splitter', 'Transmission', 272, 384, { routes: ['Infected', 'Not infected'] });
  const counts = [S, E, I, R].map((n, i) => add('sensor', `Count ${n.name.toLowerCase()}`, [544, 800, 1040, 1040][i]!, [336, 336, 336, 480][i]!));

  wire(pump, 'out', E, 'in');
  wire(E, 'out', ill, 'in');
  wire(ill, 'a', I, 'in');
  wire(ill, 'b', E, 'in');
  wire(I, 'out', heal, 'in');
  wire(heal, 'a', R, 'in');
  wire(heal, 'b', I, 'in');
  [S, E, I, R].forEach((n, i) => {
    wire(n, 'read', counts[i]!, 'read');
    wire(counts[i]!, 'out', total, 'in');
  });
  wire(S, 'read', share, 'a');
  wire(total, 'read', share, 'b');
  wire(share, 'out', force, 'a');
  wire(rate, 'out', force, 'b');
  wire(force, 'out', adjust, 'in');
  wire(adjust, 'chance', spread, 'chance');
  wire(I, 'read', count, 'read');
  wire(count, 'out', spread, 'in');
  wire(spread, 'a', pump, 'amount');
  wire(S, 'pool', pump, 'from');
  return g;
}
