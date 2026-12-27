// The simulation engine, taken from markov-chain-sim-explorer-v3 (src/machine.ts), which is a port of the C# modules of
// MarkovChainSim. It keeps their order of events and their single-precision numbers. What is new:
// - it is built from the drawn graph, with all custom nodes taken apart, and can be rebuilt while it runs without losing its numbers
// - parts that are not fully connected wait instead of failing
// - the order in which parts act follows from the wires, not from the order in which they were added
import type { Flat, GNode, Graph, Smooth } from './graph';
import { flatten, splitterFlows, wireFrom, wireInto } from './graph';
import type { Kind } from './kinds';
import { combine } from './ops';

const f = Math.fround;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const HISTORY = 20000;
const trim = (history: number[]) => { if (history.length > HISTORY * 1.1) history.splice(0, history.length - HISTORY); };

/** How many of `n` whole things go through with chance `p` (0 to 1). */
function hits(random: () => number, n: number, p: number): number {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (p > 0.5) return n - hits(random, n, 1 - p);
  let count = 0;
  if (n <= 100) {
    for (let i = 0; i < n; i++) if (random() < p) count++;
  } else if (n * p < 200) {
    // Jumps from one hit to the next. The result is the same as rolling for each thing, but faster.
    const miss = Math.log1p(-p);
    for (let i = Math.floor(Math.log(1 - random()) / miss); i < n; i += 1 + Math.floor(Math.log(1 - random()) / miss)) count++;
  } else {
    // For large groups the bell curve is as good as exact.
    const bell = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    count = Math.min(n, Math.max(0, Math.round(n * p + bell * Math.sqrt(n * p * (1 - p)))));
  }
  return count;
}

/** Like RandomUtils.CalculateTransitionCount: a chance of 2.3 is two for sure and a third with a chance of 0.3. */
function draw(random: () => number, pool: number, p: number): number {
  if (p === 1) return pool;
  let count = 0;
  if (p > 1) {
    const times = Math.trunc(p);
    count = f(pool * times);
    p = f(p - times);
  }
  const whole = Math.trunc(pool), rest = f(pool - whole);
  count = f(count + hits(random, whole, p));
  if (rest > 0 && random() < p) count = f(count + rest);
  return count;
}

/** Gives the same numbers for the same start (mulberry32). */
export function dice(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Follows a value like a spring with a damper (SecondOrderDynamicsFloat). */
class Follower {
  private prior = 0;
  y = 0;
  private yDelta = 0;
  private readonly k1: number;
  private readonly k2: number;
  private readonly k3: number;

  constructor({ freq, damp, response }: Smooth, private readonly step = 1) {
    const pi = f(Math.PI);
    const w = f(f(2 * pi) * f(freq));
    const z = f(damp);
    this.k1 = f(z / f(pi * f(freq)));
    const k2 = f(1 / f(w * w));
    this.k3 = f(f(f(response) * z) / w);
    const T = f(step);
    // Keeps the spring stable when a step is long.
    this.k2 = Math.max(k2, f(f(f(T * T) / 2) + f(f(T * this.k1) / 2)), f(T * this.k1));
    if (f(w * T) >= z) {
      const d = f(w * f(Math.sqrt(Math.abs(f(f(z * z) - 1)))));
      const t1 = f(Math.exp(f(f(-z * w) * T)));
      const alpha = f(f(2 * t1) * f(z <= 1 ? Math.cos(f(T * d)) : Math.cosh(f(T * d))));
      this.k2 = f(T * f(T / f(f(1 + f(t1 * t1)) - alpha)));
    }
  }

  update(x: number): number {
    const T = f(this.step);
    const xDelta = f(f(x - this.prior) / T);
    this.prior = x;
    this.y = f(this.y + f(T * this.yDelta));
    const pull = f(f(f(x + f(this.k3 * xDelta)) - this.y) - f(this.k1 * this.yDelta));
    this.yDelta = f(this.yDelta + f(f(T * pull) / this.k2));
    return this.y;
  }
}

interface Part {
  key: string;
  kind: Kind | 'connector';
  /** connectors it sends through */
  out: number[];
  /** connector: where it leads. A number can go to several parts when it leaves a custom node. */
  to: number[];
  /** sink, splitter, adjuster: the parts that feed it */
  fed: number[];
  reads: number[];
  op: number;
  /** pump: the node it takes things from */
  source: number | null;
  /** adjuster: the connector whose chance it sets */
  target: number | null;
  smooth: Smooth | null;
  /** adjuster: the signal that was typed in, while nothing is plugged in */
  typed: number | null;
  /** splitter: carries things, which can't become more */
  whole: boolean;
}

interface State {
  pool: number;
  /** node: the number at the start, to notice when a new one is typed in */
  start: number;
  /** node: arriving today, joins the pool at the end of the day */
  incoming: number;
  flow: number;
  /** connector */
  chance: number;
  /** sensor, dual, adjuster */
  reading: number;
  follower: Follower | null;
  followed: string;
  history: number[];
}

const sends = (k: Kind) => k === 'node' || k === 'sensor' || k === 'dual' || k === 'source';
/** wires that carry something, as opposed to those that only link parts */
const isPass = (pin: string, to: Kind | undefined) => pin !== 'pool' && pin !== 'chance' && pin !== 'read' && to !== 'sensor' && to !== 'dual';

/** Puts the parts in the order in which they act: a chance is set before the dice are rolled, a pump takes things before
 * their node sends them away, and a sensor is ready before another one reads it. Otherwise the older part goes first. */
function inOrder(g: Graph): GNode[] {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const reach = new Map<string, Set<string>>();
  for (const n of g.nodes) {
    if (!sends(n.kind)) continue;
    const seen = new Set<string>();
    const walk = (id: string) => {
      for (const w of g.wires) {
        const to = byId.get(w.to.node)!;
        if (w.from.node !== id || !isPass(w.from.pin, to.kind) || seen.has(to.id)) continue;
        seen.add(to.id);
        if (to.kind === 'splitter' || to.kind === 'pump') walk(to.id);
      }
    };
    walk(n.id);
    reach.set(n.id, seen);
  }
  const before = new Map(g.nodes.map((n) => [n.id, new Set<string>()]));
  const rule = (first: string, then: string) => { if (first !== then) before.get(then)!.add(first); };
  for (const [x, seen] of reach) {
    for (const id of seen) {
      const p = byId.get(id)!;
      if (p.kind === 'adjuster') {
        const splitter = wireFrom(g, id, 'chance')?.to.node;
        if (splitter) for (const [y, also] of reach) if (also.has(splitter)) rule(x, y);
      } else if (p.kind === 'pump') {
        const from = wireInto(g, id, 'from')?.from.node;
        if (from) rule(x, from);
      }
    }
  }
  for (const w of g.wires) {
    const a = byId.get(w.from.node)!, b = byId.get(w.to.node)!;
    if ((a.kind === 'sensor' || a.kind === 'dual') && (b.kind === 'sensor' || b.kind === 'dual')) rule(a.id, b.id);
  }
  const left = [...g.nodes], order: GNode[] = [], done = new Set<string>();
  while (left.length) {
    // When the rules go round in a circle, the oldest part starts.
    const i = Math.max(0, left.findIndex((n) => [...before.get(n.id)!].every((b) => done.has(b))));
    const [n] = left.splice(i, 1);
    done.add(n!.id);
    order.push(n!);
  }
  return order;
}

export class Machine {
  day = 0;
  private parts: Part[] = [];
  private state: State[] = [];
  private index = new Map<string, number>();
  /** for each drawn wire, the connectors or pumps that show what it carries */
  private carriers = new Map<string, Set<number>>();
  /** for each drawn wire, the part whose number it brings */
  private origins = new Map<string, number>();
  /** custom nodes: the groups inside, and the parts behind the outputs */
  private groups = new Map<string, { nodes: number[]; outputs: Map<string, number>; history: number[] }>();
  private known: (number | null | undefined)[] = [];

  constructor(graph: Graph, private random: () => number = Math.random) {
    this.build(graph);
  }

  reset(graph: Graph, random: () => number) {
    this.day = 0;
    this.random = random;
    this.state = [];
    this.index.clear();
    this.groups.clear();
    this.build(graph);
  }

  /** Builds the machine from the graph. Parts that were there before keep their numbers. After typing, a node whose
   * number at the start is new gets that many things right away. */
  build(drawn: Graph, typed = false) {
    const { graph: g, paths, groups } = flatten(drawn);
    const old = new Map([...this.index].map(([key, i]) => [key, this.state[i]!]));
    this.parts = [];
    this.state = [];
    this.index.clear();
    const add = (key: string, kind: Part['kind'], start: Partial<State>) => {
      this.parts.push({ key, kind, out: [], to: [], fed: [], reads: [], op: 0, source: null, target: null, smooth: null, typed: null, whole: false });
      this.state.push({ ...(old.get(key) ?? { pool: 0, start: 0, incoming: 0, flow: 0, chance: 1, reading: 0, follower: null, followed: '', history: [] }), ...start });
      this.index.set(key, this.parts.length - 1);
      return this.parts.length - 1;
    };
    const nodes = this.order(g);
    for (const n of nodes) {
      const before = old.get(n.id), fresh = n.kind === 'source' || (n.kind === 'node' && (this.day === 0 || !before || (typed && before.start !== n.value)));
      add(n.id, n.kind, { start: n.value, ...(fresh ? { pool: f(n.value) } : {}) });
    }
    const at = (id: string | undefined) => (id === undefined ? null : this.index.get(id) ?? null);
    const kindOf = new Map(g.nodes.map((n) => [n.id, n.kind])), flows = splitterFlows(g);

    for (const n of nodes) {
      const me = this.index.get(n.id)!, part = this.parts[me]!;
      if (n.kind === 'splitter') {
        const adjusted = wireInto(g, n.id, 'chance');
        part.whole = !!flows.get(n.id)?.has('things');
        for (const way of ['a', 'b']) {
          const key = `${n.id}/${way}`, c = add(key, 'connector', {});
          if (way === 'a' && (!adjusted || !old.has(key))) this.state[c]!.chance = f(adjusted ? 0 : n.chance);
          this.parts[c]!.to = g.wires.filter((w) => w.from.node === n.id && w.from.pin === way && isPass(way, kindOf.get(w.to.node))).flatMap((w) => at(w.to.node) ?? []);
          part.out.push(c);
        }
      }
      if (n.kind !== 'splitter') {
        for (const w of g.wires) {
          if (w.from.node !== n.id || !isPass(w.from.pin, kindOf.get(w.to.node))) continue;
          const c = add(w.id, 'connector', { chance: 1 });
          this.parts[c]!.to = [at(w.to.node)!];
          part.out.push(c);
        }
      }
      if (n.kind === 'sensor' || n.kind === 'dual') {
        part.op = n.op;
        part.reads = (n.kind === 'sensor' ? ['read'] : ['a', 'b']).flatMap((pin) => {
          const from = wireInto(g, n.id, pin)?.from;
          return at(from && (from.pin === 'a' || from.pin === 'b') && kindOf.get(from.node) === 'splitter' ? `${from.node}/${from.pin}` : from?.node) ?? [];
        });
      } else if (n.kind === 'pump') part.source = at(wireInto(g, n.id, 'from')?.from.node);
    }
    for (const n of nodes) {
      if (n.kind !== 'adjuster') continue;
      const me = this.index.get(n.id)!, to = wireFrom(g, n.id, 'chance')?.to;
      this.parts[me]!.target = to ? at(`${to.node}/a`) : null;
      const s = this.state[me]!, settings = JSON.stringify([n.smooth.on, n.smooth.freq, n.smooth.damp, n.smooth.response]);
      this.parts[me]!.smooth = n.smooth.on ? { ...n.smooth } : null;
      this.parts[me]!.typed = wireInto(g, n.id, 'in') ? null : f(n.value);
      if (s.followed !== settings) {
        s.followed = settings;
        s.follower = n.smooth.on ? new Follower(n.smooth) : null;
      }
    }
    this.link(g, paths, groups);
  }

  /** Remembers what the drawn wires and custom nodes stand for. */
  private link(g: Graph, paths: Map<string, string[]>, groups: Flat['groups']) {
    const kindOf = new Map(g.nodes.map((n) => [n.id, n.kind]));
    this.known = [];
    this.carriers.clear();
    this.origins.clear();
    for (const w of g.wires) {
      const split = w.from.pin === 'a' || w.from.pin === 'b';
      const i = this.index.get(split ? `${w.from.node}/${w.from.pin}` : w.from.pin === 'pool' ? w.to.node : w.id);
      const from = this.index.get(w.from.node)!, to = this.index.get(w.to.node)!;
      if (isPass(w.from.pin, kindOf.get(w.to.node))) this.parts[to]!.fed.push(split ? -1 : from);
      const origin = split ? i : from;
      if (origin !== undefined) for (const id of paths.get(w.id)!) this.origins.set(id, origin);
      if (i === undefined) continue;
      for (const id of paths.get(w.id)!) {
        if (!this.carriers.has(id)) this.carriers.set(id, new Set());
        this.carriers.get(id)!.add(i);
      }
    }
    const before = new Map(this.groups);
    this.groups.clear();
    for (const { id, nodes, outputs } of groups) {
      const behind = new Map<string, number>();
      for (const [pin, from] of outputs) {
        const i = this.index.get(from.pin === 'a' || from.pin === 'b' ? `${from.node}/${from.pin}` : from.node);
        if (i !== undefined) behind.set(pin, i);
      }
      this.groups.set(id, { nodes: nodes.map((n) => this.index.get(n)!), outputs: behind, history: before.get(id)?.history ?? [] });
    }
  }

  /** What a part would say right now, worked out from the groups and settings as they are, without running a day.
   * Where dice or a pump are involved, it is the number of the last day. */
  private now(i: number): number | null {
    const found = this.known[i];
    if (found !== undefined) return found;
    const p = this.parts[i]!, s = this.state[i]!, last = s.history.at(-1) ?? null;
    this.known[i] = last; // ends the search when parts feed each other in a circle
    const sum = (): number | null => {
      let total = 0;
      for (const from of p.fed) {
        // A pump may take things out of a node before it sends them on.
        if (from < 0 || this.parts[from]!.kind === 'pump' || this.parts.some((q) => q.kind === 'pump' && q.source === from)) return last;
        const v = this.now(from);
        if (v === null) return last;
        total = f(total + v);
      }
      return p.fed.length ? total : last;
    };
    let value = last;
    if (p.kind === 'node' || p.kind === 'source') value = s.pool;
    else if (p.kind === 'connector') value = this.day ? s.flow : null;
    else if (p.kind === 'sensor') value = p.reads.length ? this.now(p.reads[0]!) : null;
    else if (p.kind === 'dual') {
      const [a, b] = p.reads.length < 2 ? [null, null] : [this.now(p.reads[0]!), this.now(p.reads[1]!)];
      if (a === null || b === null) value = null;
      else value = combine(p.op, a, b);
    } else if (p.kind === 'splitter' || p.kind === 'sink') value = sum();
    else if (p.kind === 'adjuster') {
      // One that follows slowly shows where it is. Before the first day, it shows where the signal would lead.
      const signal = p.smooth && s.history.length ? s.follower!.y : p.typed ?? sum();
      value = signal === null ? null : p.smooth ? this.mapped(p.smooth, signal) : signal;
    }
    return (this.known[i] = value);
  }

  /** One day, in the order of the MarkovConductor. */
  runDay() {
    this.takeReadings();
    this.parts.forEach((p, i) => { if (p.typed !== null) this.arrive(i, p.typed); });
    this.sendReadings();
    this.sendPools();
    this.cleanUp();
    this.known = [];
    for (const [id, group] of this.groups) {
      group.history.push(this.shown(id) ?? 0);
      trim(group.history);
    }
  }

  /** The number shown on a part, or nothing if it has none yet. */
  shown(id: string): number | null {
    const group = this.groups.get(id);
    if (group) {
      const [first] = group.outputs.values();
      return group.nodes.length ? group.nodes.reduce((sum, i) => sum + this.state[i]!.pool, 0) : first === undefined ? null : this.now(first);
    }
    const i = this.index.get(id);
    return i === undefined ? null : this.now(i);
  }
  /** whether a custom node shows how many things are inside, and not its first output */
  holds = (id: string): boolean => !!this.groups.get(id)?.nodes.length;
  history = (id: string): readonly number[] => this.groups.get(id)?.history ?? this.state[this.index.get(id) ?? -1]?.history ?? [];
  /** what went through a drawn wire on the last day */
  flow(wire: string): number {
    let sum = 0;
    if (this.day) for (const i of this.carriers.get(wire) ?? []) sum += Math.abs(this.parts[i]!.kind === 'connector' ? this.state[i]!.flow : this.state[i]!.history.at(-1) ?? 0);
    return sum;
  }
  /** the number that a drawn wire brings right now */
  brings(wire: string | undefined): number | null {
    const i = this.origins.get(wire ?? '');
    return i === undefined ? null : this.now(i);
  }
  /** the number at an output of a custom node right now */
  output(id: string, pin: string): number | null {
    const i = this.groups.get(id)?.outputs.get(pin);
    return i === undefined ? null : this.now(i);
  }
  /** the chance of going to A */
  chance(splitter: string): number | null {
    const c = this.index.get(`${splitter}/a`), adjuster = this.parts.findIndex((p) => p.target === c && c !== undefined);
    return adjuster >= 0 ? this.now(adjuster) : c === undefined ? null : this.state[c]!.chance;
  }
  things(): number {
    return this.parts.reduce((sum, p, i) => (p.kind === 'node' ? sum + this.state[i]!.pool : sum), 0);
  }

  private reading(i: number): number {
    const { kind } = this.parts[i]!, s = this.state[i]!;
    if (kind === 'node' || kind === 'source') return s.pool;
    if (kind === 'sensor' || kind === 'dual' || kind === 'connector') return s.reading;
    return s.history.at(-1) ?? 0;
  }

  private takeReadings() {
    for (const [i, p] of this.parts.entries()) if (p.kind === 'connector') {
      this.state[i]!.reading = this.state[i]!.flow; // what went through on the day before
      this.state[i]!.flow = 0;
    }
    this.parts.forEach((p, i) => {
      const s = this.state[i]!;
      if (p.kind === 'sensor') s.reading = p.reads.length ? this.reading(p.reads[0]!) : 0;
      else if (p.kind === 'dual') {
        s.reading = 0;
        if (p.reads.length < 2) return;
        const a = this.reading(p.reads[0]!), b = this.reading(p.reads[1]!);
        s.reading = combine(p.op, a, b);
      }
    });
  }

  private sendReadings() {
    this.parts.forEach((p, i) => {
      if (p.kind === 'sensor' || (p.kind === 'dual' && p.reads.length === 2)) for (const c of p.out) this.pass(c, this.state[i]!.reading);
    });
  }

  private sendPools() {
    this.parts.forEach((p, i) => {
      const s = this.state[i]!;
      if (p.kind === 'source') for (const c of p.out) this.pass(c, s.pool);
      else if (p.kind === 'node') {
        if (p.out.length === 0) s.incoming = f(s.incoming + s.pool);
        else this.pass(p.out[0]!, s.pool);
        s.pool = 0;
      }
    });
  }

  private cleanUp() {
    this.day++;
    this.parts.forEach((p, i) => {
      const s = this.state[i]!;
      if (p.kind === 'connector') return;
      if (p.kind === 'node') {
        s.pool = s.incoming;
        s.incoming = 0;
        s.history.push(s.pool);
      } else if (p.kind === 'sink') {
        s.history.push(s.pool);
        s.pool = 0;
      } else if (p.kind === 'source') s.history.push(s.pool);
      else if (p.kind === 'splitter' || p.kind === 'pump') {
        s.history.push(s.flow);
        s.flow = 0;
      } else s.history.push(s.reading);
      trim(s.history);
    });
  }

  /** Moves a number through a connector to whatever is behind it. That part acts at once. */
  private pass(connector: number, value: number) {
    this.state[connector]!.flow = value;
    for (const to of this.parts[connector]!.to) this.arrive(to, value);
  }

  private arrive(to: number, value: number) {
    const p = this.parts[to]!, s = this.state[to]!;
    switch (p.kind) {
      case 'node':
        s.incoming = f(s.incoming + value);
        break;
      case 'sink':
        s.pool = f(s.pool + value);
        break;
      case 'splitter':
        s.pool = f(s.pool + value);
        s.flow = f(s.flow + value);
        this.split(to);
        break;
      case 'pump': {
        if (p.source === null || !p.out.length) break;
        const from = this.state[p.source]!;
        const amount = Math.max(0, Math.min(value, from.pool));
        from.pool = f(from.pool - amount);
        this.pass(p.out[0]!, amount);
        s.flow = f(s.flow + amount);
        break;
      }
      case 'adjuster':
        s.reading = p.smooth ? this.follow(s, p.smooth, value) : value;
        if (p.target !== null) this.state[p.target]!.chance = s.reading;
        break;
    }
  }

  private follow = (s: State, smooth: Smooth, value: number) => this.mapped(smooth, s.follower!.update(value));
  private mapped({ obs: [lo, hi], map: [from, to] }: Smooth, y: number): number {
    const span = f(f(hi) - f(lo));
    const t = span === 0 ? Number(y >= lo) : clamp01(f(f(y - f(lo)) / span));
    return f(f(from) + f(f(f(to) - f(from)) * t));
  }

  // The tests replace these two, to compare the engine with the explorer.
  protected order(g: Graph): GNode[] { return inOrder(g); }
  protected roll(pool: number, chance: number): number { return draw(this.random, pool, chance); }

  /** One roll for each thing: it goes to A, or else to B. */
  private split(i: number) {
    const s = this.state[i]!, { out: [a, b], whole } = this.parts[i]!, chance = this.state[a!]!.chance;
    // A number can grow here, such as 2.3 new cases for each case. Things can't.
    const count = s.pool > 0 ? this.roll(s.pool, whole ? Math.min(1, chance) : chance) : 0;
    const send = (c: number, value: number) => {
      const earlier = this.state[c]!.flow;
      this.pass(c, value);
      this.state[c]!.flow = f(earlier + value); // a second arrival on the same day adds to what is shown
    };
    send(a!, count);
    send(b!, Math.max(0, f(s.pool - count)));
    s.pool = 0;
  }
}
