// The machine as it is drawn: nodes and wires, the rules for connecting them, and what is still missing.
import { readFrames } from './frames';
import type { Frame } from './frames';
import { KINDS, PORT_TYPES, TYPES, VALUE_PIN, portPin } from './kinds';
import type { Kind, Pin, PortType, WireType } from './kinds';
import { OPS } from './ops';
import { readTick } from './tick';
import type { Tick } from './tick';

/** How an adjuster follows its signal: slowly, and mapped from one range to another. */
export interface Smooth {
  on: boolean;
  obs: [number, number];
  map: [number, number];
  freq: number;
  damp: number;
  response: number;
}

export interface GNode {
  id: string;
  kind: Kind;
  name: string;
  x: number;
  y: number;
  /** node: things at the start. source: the setting. adjuster: stands in for the signal while none is plugged in. input: what comes in while the custom node is being tried out */
  value: number;
  /** dual: the place of the equation in OPS */
  op: number;
  /** splitter: the chance of going to A. The rest goes to B. */
  chance: number;
  /** splitter: what A and B are called */
  routes: [a: string, b: string];
  /** adjuster */
  smooth: Smooth;
  /** custom: which definition it uses */
  def?: string;
  /** custom: the settings that differ from those inside the definition */
  values?: Record<string, number>;
  /** input, output: what runs through */
  port?: PortType;
}
export interface End { node: string; pin: string }
export interface Wire { id: string; from: End; to: End }
export interface Graph {
  name: string;
  nodes: GNode[];
  wires: Wire[];
  /** the custom nodes used here. Every graph carries its own copy, so a file is always complete. */
  defs: Def[];
  /** custom node: what can be seen of it from outside, in this order */
  shown?: Shown[];
  /** custom node: what it does, and its color */
  what?: string;
  color?: string;
  /** titled boxes behind the parts. Left out when there are none. */
  frames?: Frame[];
  /** machine: what one round of the engine is. Left out for a plain tick without a time. */
  tick?: Tick;
}
/** Something inside a custom node that is shown on its surface: a socket or a setting of a part, or a port (without a key). */
export interface Shown { node: string; key: string; name: string }
/** A custom node: a graph with a surface. */
export interface Def { id: string; updated: number; graph: Graph }

export const uid = () => Math.random().toString(36).slice(2, 10);
export const UNTITLED = 'Untitled machine';
export const emptyGraph = (name = UNTITLED): Graph => ({ name, nodes: [], wires: [], defs: [] });
export const defOf = (g: Graph, n: GNode) => g.defs.find((d) => d.id === n.def);
export const colorOf = (g: Graph, n: GNode) => (n.kind === 'custom' && defOf(g, n)?.graph.color) || KINDS[n.kind].color;

export function makeNode(kind: Kind, x: number, y: number, name = KINDS[kind].name): GNode {
  return {
    id: uid(), kind, name, x, y,
    value: kind === 'source' || kind === 'input' ? 1 : kind === 'adjuster' ? 0.5 : 0,
    op: 2,
    chance: 0.5,
    routes: ['A', 'B'],
    smooth: { on: false, obs: [0, 1], map: [0, 1], freq: 0.1, damp: 1, response: 0 },
    ...(kind === 'input' || kind === 'output' ? { port: 'number' as const } : {}),
  };
}

/** The pins of a part. The two ways out of a splitter carry the names they were given, and a custom node has the ports of its graph, from top to bottom. */
export function pinsOf(g: Graph, n: GNode): Pin[] {
  if (n.kind === 'input') return [portPin('out', 'out', n.port!, 'To the inside')];
  if (n.kind === 'output') return [portPin('in', 'in', n.port!, 'From the inside')];
  if (n.kind === 'custom') return facesOf(g, n).flatMap((f) => (f.pin && !f.used ? { ...f.pin, id: f.id, label: f.name } : []));
  return KINDS[n.kind].pins.map((p) => (n.kind === 'splitter' && (p.id === 'a' || p.id === 'b') ? { ...p, label: n.routes[p.id === 'a' ? 0 : 1] } : p));
}
// The surface of a custom node

export interface Setting { value: number; min?: number; max?: number }
export interface Face {
  id: string;
  node: string;
  key: string;
  name: string;
  /** ports have no key */
  port: boolean;
  /** the socket, if it has one */
  pin: Pin | null;
  /** the number that can be typed in, if there is one */
  setting: Setting | null;
  /** a wire inside takes up this socket, so it can't be used from outside */
  used: boolean;
}
const faceId = (s: { node: string; key: string }) => (s.key ? `${s.node}.${s.key}` : s.node);

/** The number behind a socket or setting of a part. */
export function settingOf(g: Graph, n: GNode, key: string): Setting | null {
  if (n.kind === 'node' && key === 'start') return { value: n.value, min: 0 };
  if ((n.kind === 'source' && key === 'value') || (n.kind === 'adjuster' && key === 'in')) return { value: n.value };
  if (n.kind === 'splitter' && key === 'chance') return { value: n.chance, min: 0, max: 1 };
  if (n.kind !== 'custom') return null;
  const inner = facesOf(g, n).find((f) => f.id === key)?.setting;
  return inner ? { ...inner, value: n.values?.[key] ?? inner.value } : null;
}
export function setSetting(n: GNode, key: string, value: number) {
  if (n.kind === 'custom') n.values = { ...n.values, [key]: value };
  else if (n.kind === 'splitter') n.chance = value;
  else n.value = value;
}

/** What a graph shows on the surface when it is used as a custom node, in order. New ports come last, from top to bottom. */
export function surfaceOf(g: Graph): Face[] {
  const wired = new Set(g.wires.flatMap((w) => [faceId({ node: w.from.node, key: w.from.pin }), faceId({ node: w.to.node, key: w.to.pin })]));
  const listed = g.shown ?? [], known = new Set(listed.map(faceId));
  const rest = g.nodes.filter((n) => n.port && !known.has(n.id)).sort((a, b) => a.y - b.y || a.x - b.x);
  return [...listed, ...rest.map((n) => ({ node: n.id, key: '', name: '' }))].flatMap((s): Face[] => {
    const n = findNode(g, s.node), id = faceId(s);
    if (!n || !!n.port === !!s.key) return [];
    if (n.port) return [{ id, node: n.id, key: '', name: n.name, port: true, pin: portPin(id, n.kind === 'input' ? 'in' : 'out', n.port, n.name), setting: null, used: false }];
    const pin = n.kind === 'source' && s.key === 'value' ? VALUE_PIN : pinsOf(g, n).find((p) => p.id === s.key) ?? null, setting = settingOf(g, n, s.key);
    return pin || setting ? [{ id, node: n.id, key: s.key, name: s.name, port: false, pin, setting, used: !!pin && !pin.many && wired.has(id) }] : [];
  });
}
export const facesOf = (g: Graph, n: GNode): Face[] => {
  const def = defOf(g, n);
  return def ? surfaceOf(def.graph) : [];
};
export const isShown = (g: Graph, node: string, key: string) => !!g.shown?.some((s) => s.node === node && s.key === key);
export function orderSurface(g: Graph, ids: string[]) {
  const faces = surfaceOf(g);
  g.shown = ids.flatMap((id) => faces.find((f) => f.id === id) ?? []).map(({ node, key, port, name }) => ({ node, key, name: port ? '' : name }));
}
/** Shows a socket or setting on the surface, or hides it again. */
export function toggleShown(g: Graph, node: string, key: string) {
  const on = isShown(g, node, key), n = findNode(g, node)!;
  orderSurface(g, surfaceOf(g).map((f) => f.id));
  if (on) g.shown = g.shown!.filter((s) => s.node !== node || s.key !== key);
  else {
    const label = n.kind === 'custom' ? facesOf(g, n).find((f) => f.id === key)?.name : key === 'start' ? 'start' : pinsOf(g, n).find((p) => p.id === key)?.label;
    // The main socket of a part goes by the name of the part.
    const main = key === 'value' || (n.kind === 'adjuster' && key === 'in') || (key === 'out' && n.kind !== 'node');
    g.shown!.push({ node, key, name: (main || !label ? n.name : `${n.name} ${n.kind === 'custom' || n.kind === 'splitter' ? label : label.toLowerCase()}`).slice(0, 80) });
  }
}

export const findNode = (g: Graph, id: string) => g.nodes.find((n) => n.id === id);
export function findPin(g: Graph, end: End) {
  const n = findNode(g, end.node);
  return n && pinsOf(g, n).find((p) => p.id === end.pin);
}
export const same = (a: End, b: End) => a.node === b.node && a.pin === b.pin;
export const wiresAt = (g: Graph, end: End) => g.wires.filter((w) => same(w.from, end) || same(w.to, end));
export const wireInto = (g: Graph, node: string, pin: string) => g.wires.find((w) => w.to.node === node && w.to.pin === pin);
export const wireFrom = (g: Graph, node: string, pin: string) => g.wires.find((w) => w.from.node === node && w.from.pin === pin);

/** What comes into each splitter, directly or through other splitters. Those inside custom nodes are included. */
export function splitterFlows(drawn: Graph): Map<string, Set<'things' | 'number'>> {
  const g = flatten(drawn).graph;
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const flows = new Map(g.nodes.filter((n) => n.kind === 'splitter').map((n) => [n.id, new Set<'things' | 'number'>()]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const w of g.wires) {
      const into = w.to.pin === 'in' ? flows.get(w.to.node) : undefined;
      if (!into) continue;
      const n = byId.get(w.from.node)!, k = n.kind;
      const things = n.port ? n.port === 'things' : k === 'node' || k === 'pump';
      const comes = k === 'splitter' ? flows.get(w.from.node)! : [things ? 'things' as const : 'number' as const];
      for (const t of comes) if (!into.has(t)) changed = !!into.add(t);
    }
  }
  return flows;
}

/** The type of a pin right now. Splitters and sinks take on the type of what is plugged in. */
export function typeOf(g: Graph, end: End, flows = splitterFlows(g)): WireType {
  const n = findNode(g, end.node), pin = findPin(g, end);
  if (!n || !pin) return 'any';
  if (pin.type !== 'any') return pin.type;
  const inner = n.kind === 'custom' ? resolve(g, end)?.node ?? '' : n.id;
  if (n.kind === 'splitter' || flows.has(inner)) return [...(flows.get(inner) ?? [])][0] ?? 'any';
  const types = new Set(g.wires.filter((w) => same(w.to, end)).map((w) => typeOf(g, w.from, flows)));
  return types.size === 1 ? [...types][0]! : 'any';
}

function hasLoop(g: Graph, kinds: Kind[], pins: string[]): boolean {
  const inside = new Set(g.nodes.filter((n) => kinds.includes(n.kind)).map((n) => n.id));
  const next = new Map<string, string[]>();
  for (const w of g.wires) {
    if (inside.has(w.from.node) && inside.has(w.to.node) && pins.includes(w.to.pin)) next.set(w.from.node, [...(next.get(w.from.node) ?? []), w.to.node]);
  }
  const done = new Set<string>(), open = new Set<string>();
  const visit = (id: string): boolean => {
    if (open.has(id)) return true;
    if (done.has(id)) return false;
    open.add(id);
    const found = (next.get(id) ?? []).some(visit);
    open.delete(id);
    done.add(id);
    return found;
  };
  return [...inside].some(visit);
}

/** Why the wires of a machine can't work, if they can't. */
function conflict(g: Graph): string | null {
  const flows = splitterFlows(g);
  for (const f of flows.values()) if (f.size > 1) return 'A splitter can’t mix things and numbers';
  for (const w of g.wires) {
    const into = findPin(g, w.to)!;
    if (findPin(g, w.from)?.type !== 'any') continue;
    const carries = typeOf(g, w.from, flows);
    if (carries !== 'any' && !into.accepts!.includes(carries)) return `This splitter carries ${carries === 'things' ? 'things' : 'numbers'}, but ${into.label} needs ${carries === 'things' ? 'a number' : 'things'}`;
  }
  const flat = flatten(g).graph;
  for (const w of flat.wires) {
    if ((w.from.pin === 'a' || w.from.pin === 'b') && flows.get(w.from.node)?.has('things') && !findPin(flat, w.to)?.accepts?.includes('things')) return 'Things would end up inside a custom node where a number is needed';
  }
  if (hasLoop(flat, ['splitter', 'pump'], ['in', 'amount'])) return 'This would go round forever within one tick. Put a node in between';
  if (hasLoop(flat, ['sensor', 'dual'], ['read', 'a', 'b'])) return 'A sensor can’t read itself';
  return null;
}

export type Verdict = { ok: true; message: string; wire: Wire; replaces: Wire[] } | { ok: false; message: string };

/** Checks whether two pins fit together, in either direction. */
export function tryConnect(g: Graph, a: End, b: End): Verdict {
  const pa = findPin(g, a), pb = findPin(g, b);
  const no = (message: string): Verdict => ({ ok: false, message });
  if (!pa || !pb || same(a, b)) return no('Drop on a pin, or on empty space to add a part');
  if (pa.dir === pb.dir) return no(pa.dir === 'in' ? 'Both of these are inputs' : 'Both of these are outputs');
  const [from, to, out, into] = pa.dir === 'out' ? [a, b, pa, pb] : [b, a, pb, pa];
  const type = typeOf(g, from);
  if (g.wires.some((w) => same(w.from, from) && same(w.to, to))) return no('Already connected');
  if (!into.accepts!.includes(out.type) || !(type === 'any' || into.accepts!.includes(type))) {
    if (into.accepts!.includes('reading') && (type === 'things' || type === 'number')) return no(`${into.label} looks at a part. Use its ${findNode(g, from.node)?.kind === 'node' ? 'Count' : 'Total or Moved'} pin`);
    if (type === 'reading') return no('A reading needs a sensor or a dual sensor');
    return no(`${TYPES[type].name} doesn’t fit into ${into.label} (${into.accepts!.filter((t) => t !== 'any').map((t) => TYPES[t].name.toLowerCase()).join(' or ')})`);
  }
  const wire: Wire = { id: uid(), from, to };
  const replaces = g.wires.filter((w) => (!out.many && same(w.from, from)) || (!into.many && same(w.to, to)));
  const problem = conflict({ ...g, wires: [...g.wires.filter((w) => !replaces.includes(w)), wire] });
  if (problem) return no(problem);
  return { ok: true, message: replaces.length ? 'Replace the connection' : `Connect ${out.label} to ${into.label}`, wire, replaces };
}

export function connect(g: Graph, a: End, b: End): Verdict {
  const v = tryConnect(g, a, b);
  if (v.ok) g.wires = [...g.wires.filter((w) => !v.replaces.includes(w)), v.wire];
  return v;
}

export function removeNodes(g: Graph, ids: Set<string>) {
  g.nodes = g.nodes.filter((n) => !ids.has(n.id));
  g.wires = g.wires.filter((w) => !ids.has(w.from.node) && !ids.has(w.to.node));
  if (g.shown) g.shown = g.shown.filter((s) => !ids.has(s.node));
}

/** What keeps a part from doing its job. The machine runs anyway; the part just waits. */
export function issuesOf(g: Graph, n: GNode, flows = splitterFlows(g)): string[] {
  const has = (pin: string) => isShown(g, n.id, pin) || !!wireInto(g, n.id, pin), sends = (pin: string) => isShown(g, n.id, pin) || !!wireFrom(g, n.id, pin);
  const out: string[] = [];
  const need = (ok: boolean, text: string) => { if (!ok) out.push(text); };
  switch (n.kind) {
    case 'sensor': need(has('read'), 'Reads nothing yet'); break;
    case 'dual': need(has('a') && has('b'), 'Needs both A and B'); break;
    case 'adjuster': need(sends('chance'), 'Sets no chance yet'); break;
    case 'pump':
      need(has('from'), 'Needs a node to take things from');
      need(has('amount'), 'Needs an amount');
      need(sends('out'), 'Needs a place to send things');
      break;
    case 'custom':
      need(!!defOf(g, n), 'The inside of this node is missing');
      for (const f of facesOf(g, n)) {
        if (!f.pin || f.used || f.setting) continue;
        const inner = f.port ? null : findNode(defOf(g, n)!.graph, f.node)!.kind;
        // A node or a sink inside can do without wires.
        if (inner === 'node' || inner === 'sink') continue;
        if (f.pin.dir === 'in') need(has(f.id), `Nothing is plugged into “${f.name}”`);
        else if (typeOf(g, { node: n.id, pin: f.id }, flows) === 'things') need(sends(f.id), `Nothing takes what comes out of “${f.name}”`);
      }
      break;
    case 'input': need(sends('out'), 'Not used inside yet'); break;
    case 'output': need(has('in'), 'Nothing goes out here yet'); break;
    case 'sink': need(has('in'), 'Nothing flows in yet'); break;
    case 'splitter': {
      need(has('in'), 'Nothing flows in yet');
      if (!flows.get(n.id)?.has('things')) break;
      for (const [i, pin] of ['a', 'b'].entries()) if (!sends(pin)) out.push(`Things leave the machine at “${n.routes[i]}”`);
      break;
    }
  }
  return out;
}

// Custom nodes

export interface Flat {
  /** only the eight parts */
  graph: Graph;
  /** which drawn wires each of its wires runs through */
  paths: Map<string, string[]>;
  /** the custom nodes of the outer graph: the groups inside, and where each output comes from */
  groups: { id: string; nodes: string[]; outputs: Map<string, End> }[];
}

/** Follows a socket of a custom node to the part or port inside that it belongs to. */
export function resolve(g: Graph, end: End, prefix = ''): End | null {
  const n = findNode(g, end.node);
  if (n?.kind !== 'custom') return { node: prefix + end.node, pin: end.pin };
  const def = defOf(g, n), face = def && surfaceOf(def.graph).find((f) => f.id === end.pin);
  if (!face) return null;
  const inside = `${prefix}${n.id}/`;
  return face.port ? { node: inside + face.node, pin: face.pin!.dir === 'in' ? 'in' : 'out' } : resolve(def.graph, { node: face.node, pin: face.key }, inside);
}

/** Takes all custom nodes apart, so that the engine only sees the eight parts. The id of an inner part starts with the
 * ids of the custom nodes around it. Ports disappear, and the wires on both sides of them become one. */
export function flatten(g: Graph): Flat {
  if (!g.nodes.some((n) => n.kind === 'custom' || n.port)) return { graph: g, paths: new Map(g.wires.map((w) => [w.id, [w.id]])), groups: [] };
  const nodes: GNode[] = [], raw: Wire[] = [], ports = new Set<string>(), wires: Wire[] = [], paths = new Map<string, string[]>();
  const walk = (g: Graph, prefix: string, values: Record<string, number> = {}) => {
    const pins = new Map<string, string>(), set = new Map<string, GNode>();
    // Each copy of a custom node has its own settings.
    if (prefix) for (const f of surfaceOf(g)) {
      const value = values[f.id];
      if (value === undefined || !f.setting) continue;
      const n = set.get(f.node) ?? { ...findNode(g, f.node)! };
      setSetting(n, f.key, value);
      set.set(f.node, n);
    }
    for (const plain of g.nodes) {
      const n = set.get(plain.id) ?? plain, id = prefix + n.id;
      if (n.kind === 'custom') {
        const def = defOf(g, n);
        if (def) walk(def.graph, `${id}/`, n.values);
      } else if (n.port && prefix) ports.add(id);
      else if (n.kind === 'input') {
        // While a custom node is being edited, its ports stand in for what will be outside.
        if (n.port === 'chance') {
          nodes.push({ ...n, id, kind: 'adjuster' }, { ...n, id: `${id}~`, kind: 'source' });
          raw.push({ id: `${id}~`, from: { node: `${id}~`, pin: 'out' }, to: { node: id, pin: 'in' } });
          pins.set(n.id, 'chance');
        } else {
          nodes.push({ ...n, id, kind: n.port === 'pool' ? 'node' : 'source' });
          if (n.port === 'pool') pins.set(n.id, 'pool');
        }
      } else if (n.kind === 'output') {
        if (n.port === 'reading') {
          nodes.push({ ...n, id, kind: 'sensor' });
          pins.set(n.id, 'read');
        } else if (n.port === 'things' || n.port === 'number') nodes.push({ ...n, id, kind: 'sink' });
      } else nodes.push({ ...n, id });
    }
    for (const w of g.wires) {
      const from = resolve(g, w.from, prefix), to = resolve(g, w.to, prefix);
      if (from && to) raw.push({ id: prefix + w.id, from: { node: from.node, pin: pins.get(w.from.node) ?? from.pin }, to: { node: to.node, pin: pins.get(w.to.node) ?? to.pin } });
    }
  };
  walk(g, '');
  // A source whose value comes through a wire only passes it on.
  for (const w of raw) if (w.to.pin === 'value') ports.add(w.to.node);
  const parts = nodes.filter((n) => !ports.has(n.id));
  const known = new Set(parts.map((n) => n.id)), leaving = new Map<string, Wire[]>(), arriving = new Map<string, Wire[]>();
  const put = (map: Map<string, Wire[]>, key: string, w: Wire) => { map.has(key) ? map.get(key)!.push(w) : map.set(key, [w]); };
  for (const w of raw) {
    if (ports.has(w.from.node)) put(leaving, w.from.node, w);
    if (ports.has(w.to.node)) put(arriving, w.to.node, w);
  }
  const follow = (from: End, w: Wire, path: string[]) => {
    if (path.includes(w.id)) return;
    path = [...path, w.id];
    if (ports.has(w.to.node)) for (const next of leaving.get(w.to.node) ?? []) follow(from, next, path);
    else if (known.has(w.to.node)) {
      const id = path.join('+');
      wires.push({ id, from, to: w.to });
      paths.set(id, path);
    }
  };
  for (const w of raw) if (known.has(w.from.node)) follow(w.from, w, []);
  const origin = (port: string, seen: string[] = []): End | null => {
    for (const w of seen.includes(port) ? [] : arriving.get(port) ?? []) {
      const from = ports.has(w.from.node) ? origin(w.from.node, [...seen, port]) : w.from;
      if (from) return from;
    }
    return null;
  };
  const groups = g.nodes.filter((n) => n.kind === 'custom').map((n) => {
    const outputs = new Map<string, End>();
    for (const p of pinsOf(g, n)) {
      const end = p.dir === 'out' && resolve(g, { node: n.id, pin: p.id }), from = end && (ports.has(end.node) ? origin(end.node) : end);
      if (from) outputs.set(p.id, from);
    }
    return { id: n.id, nodes: parts.filter((p) => p.kind === 'node' && p.id.startsWith(`${n.id}/`)).map((p) => p.id), outputs };
  });
  return { graph: { name: '', nodes: parts, wires, defs: [] }, paths, groups };
}

/** Whether a graph uses a custom node, at any depth. */
export const uses = (g: Graph, id: string): boolean => g.defs.some((d) => d.id === id || uses(d.graph, id));

/** Removes the wires that no longer fit, such as after a port was changed. */
export function repair(g: Graph) {
  const wires = g.wires;
  g.wires = [];
  for (const w of wires) {
    const v = tryConnect(g, w.from, w.to);
    if (v.ok && !v.replaces.length) g.wires.push(w);
  }
}

/** Takes over newer versions of the custom nodes in a graph, at any depth. */
export function updateDefs(g: Graph, latest: (id: string) => Def | undefined, around: string[] = []): boolean {
  let changed = false;
  g.defs.forEach((d, i) => {
    if (around.includes(d.id)) return;
    const newer = latest(d.id);
    if (newer && newer.updated > d.updated) {
      g.defs[i] = structuredClone(newer);
      changed = true;
    }
    if (updateDefs(g.defs[i]!.graph, latest, [...around, d.id])) changed = true;
  });
  if (changed) repair(g);
  return changed;
}

/** Makes sure that a graph has a custom node before one is placed in it. */
export function bringDef(g: Graph, def: Def) {
  const i = g.defs.findIndex((d) => d.id === def.id);
  if (i < 0) g.defs.push(structuredClone(def));
  else if (g.defs[i]!.updated < def.updated) {
    g.defs[i] = structuredClone(def);
    repair(g);
  }
}

// Files

const MACHINE = 'markov-machine', NODE = 'markov-node';
/** Leaves out custom nodes that are not used any more, and whatever is empty. What is optional always comes last, because
 * the text of two graphs is compared to find out whether something changed. */
export function tidy(g: Graph): Graph {
  const used = new Set(g.nodes.map((n) => n.def)), { frames, tick, ...rest } = g;
  return { ...rest, defs: g.defs.filter((d) => used.has(d.id)).map((d) => ({ ...d, graph: tidy(d.graph) })), ...(frames?.length ? { frames } : {}), ...(tick ? { tick } : {}) };
}
export const machineFile = (g: Graph) => JSON.stringify({ format: MACHINE, version: 3, ...tidy(g) }, null, 2);
export const nodeFile = (d: Def) => JSON.stringify({ format: NODE, version: 1, id: d.id, updated: d.updated, graph: tidy(d.graph) }, null, 2);

/** Reads an exported file. */
export function fromFile(text: string): { machine: Graph } | { node: Def } {
  const data = JSON.parse(text);
  if (data?.format === MACHINE) return { machine: readGraph(data) };
  const node = data?.format === NODE && readDef(data, 0);
  if (!node) throw new Error('This file holds neither a machine nor a custom node.');
  return { node };
}
export function readDef(data: any, depth = 0): Def | null {
  if (depth > 20 || typeof data?.id !== 'string' || !data.id || !data.graph) return null;
  return { id: data.id.slice(0, 80), updated: typeof data.updated === 'number' && Number.isFinite(data.updated) ? Math.min(data.updated, Date.now()) : 0, graph: readGraph(data.graph, true, depth + 1) };
}

/** Keeps only what fits the rules, because a file can hold anything. */
export function readGraph(data: any, inside = false, depth = 0): Graph {
  if (!Array.isArray(data?.nodes) || !Array.isArray(data.wires)) throw new Error('This file is damaged.');
  const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
  const str = (v: unknown, or: string) => (typeof v === 'string' && v ? v.slice(0, 80) : or);
  const range = (v: unknown, or: [number, number]): [number, number] => (Array.isArray(v) ? [num(v[0], or[0]), num(v[1], or[1])] : or);
  const g = emptyGraph(str(data.name, inside ? 'Custom node' : UNTITLED)), seen = new Set<string>(), renamed = new Map<string, string>();
  if (typeof data.what === 'string') g.what = data.what.slice(0, 300);
  if (/^#[0-9a-f]{6}$/i.test(data.color)) g.color = data.color;
  for (const d of Array.isArray(data.defs) ? data.defs : []) {
    const def = readDef(d, depth);
    if (def && !g.defs.some((o) => o.id === def.id)) g.defs.push(def);
  }
  for (const d of data.nodes) {
    if (!d || !Object.hasOwn(KINDS, d.kind) || ((d.kind === 'input' || d.kind === 'output') && !inside)) continue;
    const n = makeNode(d.kind, num(d.x, 0), num(d.y, 0));
    n.id = str(d.id, n.id).replaceAll(/[/+~]/g, '_');
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    n.name = str(d.name, n.name);
    n.value = num(d.value, n.value);
    if (n.kind === 'node') n.value = Math.max(0, n.value);
    if (n.kind === 'custom') n.def = str(d.def, '');
    if (n.port && PORT_TYPES.includes(d.port)) n.port = d.port;
    if (n.kind === 'custom' && d.values && typeof d.values === 'object') n.values = Object.fromEntries(Object.entries(d.values).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])));
    n.op = Object.hasOwn(OPS, d.op) && typeof d.op === 'number' ? d.op : n.op;
    n.chance = Math.min(1, Math.max(0, num(d.chance, n.chance)));
    if (Array.isArray(d.routes)) n.routes = [str(d.routes[0], 'A'), str(d.routes[1], 'B')];
    if (Array.isArray(d.outcomes)) fromOutcomes(n, d.outcomes, data.wires, renamed);
    const s = d.smooth;
    if (s) n.smooth = { on: s.on === true, obs: range(s.obs, [0, 1]), map: range(s.map, [0, 1]), freq: Math.max(0.001, num(s.freq, 0.1)), damp: Math.max(0, num(s.damp, 1)), response: num(s.response, 0) };
    g.nodes.push(n);
  }
  if (inside && Array.isArray(data.shown)) {
    g.shown = [];
    for (const s of data.shown) {
      const one = { node: str(s?.node, '').replaceAll(/[/+~]/g, '_'), key: typeof s?.key === 'string' ? s.key.slice(0, 200) : '', name: str(s?.name, '') };
      if (!isShown(g, one.node, one.key)) g.shown.push(one);
    }
    // Only what really exists.
    const ids = new Set(surfaceOf(g).map((f) => f.id));
    g.shown = g.shown.filter((s) => ids.has(faceId(s)));
  }
  for (const w of data.wires) {
    const end = (e: End): End => ({ node: String(e.node).replaceAll(/[/+~]/g, '_'), pin: renamed.get(`${e.node} ${e.pin}`) ?? String(e.pin) });
    const v = w?.from && w?.to && connect(g, end(w.from), end(w.to));
    const id = str(w?.id, '').replaceAll(/[/+~]/g, '_');
    // Keeping the id makes it possible to tell whether something changed since the last save.
    if (v && v.ok && id && !g.wires.some((o) => o.id === id)) v.wire.id = id;
  }
  const frames = readFrames(data.frames);
  if (frames.length) g.frames = frames;
  // A custom node can be used in any machine, so it has no tick of its own.
  const tick = inside ? undefined : readTick(data.tick);
  if (tick) g.tick = tick;
  return g;
}

/** In the first version of the file, a splitter had a list of outcomes, each with its own chance. One with the chance 1 got the rest. */
function fromOutcomes(n: GNode, list: ({ id?: string; name?: string; chance?: number } | null)[], wires: (Partial<Wire> | null)[], renamed: Map<string, string>) {
  const adjusted = (id?: string) => wires.some((w) => w?.to?.node === n.id && w.to.pin === `c:${id}`);
  const b = list.findLast((o, i) => i > 0 && !adjusted(o?.id) && (o?.chance ?? 0) >= 1) ?? list[1], a = list.find((o) => o !== b);
  if (typeof a?.chance === 'number') n.chance = Math.min(1, Math.max(0, a.chance));
  n.routes = [String(a?.name ?? 'A').slice(0, 80), String(b?.name ?? 'B').slice(0, 80)];
  renamed.set(`${n.id} c:${a?.id}`, 'chance').set(`${n.id} o:${a?.id}`, 'a').set(`${n.id} o:${b?.id}`, 'b');
}
