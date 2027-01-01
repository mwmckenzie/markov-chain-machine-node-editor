// The canvas: drawing nodes and wires, and everything the mouse does. It follows the graph editor of Unreal Engine.
import { sparkline } from './chart';
import type { Doc } from './doc';
import { choice, equations, format, h, icon, numberBox, pinShape, svg } from './dom';
import { FRAME_COLORS, TITLE, MIN_H, MIN_W, addFrames, around, holds, makeFrame, removeFrames } from './frames';
import type { Box, Frame } from './frames';
import { bringDef, colorOf, connect, facesOf, findPin, isShown, issuesOf, makeNode, pinsOf, removeNodes, repair, same, setSetting, settingOf, splitterFlows, tryConnect, toggleShown, typeOf, uid, wireInto, wiresAt } from './graph';
import type { End, GNode, Graph } from './graph';
import { KINDS, PORT_TYPES, TYPES } from './kinds';
import type { Pin, WireType } from './kinds';
import type { Machine } from './machine';
import { itemOf, openActions, openPalette } from './palette';
import type { Action, Item } from './palette';

/** far enough out for a machine of about 100 parts in a small window */
const MIN_ZOOM = 0.05;
const GRID = 16, SPARK_W = 88, SPARK_H = 20;
const snap = (v: number) => Math.round(v / GRID) * GRID;
type XY = { x: number; y: number };

interface View {
  root: HTMLElement;
  signature: string;
  /** height, to lead wires around it */
  height: number;
  /** the middle of each pin, from the top left corner of the node */
  pins: Map<string, XY>;
  boxes: { sync(): void }[];
  value: HTMLElement;
  spark: SVGElement;
  /** splitter: the chances of A (when an adjuster sets it) and B */
  chances: { a?: HTMLElement; b?: HTMLElement };
  /** boxes that show what a wire brings while one is plugged in */
  fed: [pin: string, box: HTMLInputElement][];
  /** custom nodes: the numbers at the outputs */
  outputs: [pin: string, el: HTMLElement][];
}
interface Line { group: SVGElement; hit: SVGElement; path: SVGElement; flow: SVGElement }

type Drag =
  | { what: 'size'; start: XY; id: string; edge: string; from: Box }
  | { what: 'pan'; button: number; start: XY; from: XY; moved: boolean; target: Element }
  | { what: 'nodes'; start: XY; from: Map<string, XY>; frames: Map<string, XY>; moved: boolean; id: string; add: boolean }
  | { what: 'box'; start: XY; keep: Set<string>; keepFrames: Set<string>; box: HTMLElement }
  | { what: 'wire'; ends: End[]; removed: boolean; over: End | null };

export class Editor {
  private readonly world = h('div', { class: 'world' });
  /** behind the wires and the parts */
  private readonly back = h('div', { class: 'frames' });
  private readonly boxes = new Map<string, HTMLElement>();
  /** From far away, the titles are written once more in front of the parts, so that nothing hides them. The mouse goes through. */
  private readonly labels = h('div', { class: 'frame-labels', 'aria-hidden': 'true' });
  private readonly wires = svg('svg', { class: 'wires', width: 1, height: 1 });
  private readonly loose = svg('g', { class: 'loose' });
  private readonly tip = h('div', { class: 'wire-tip', hidden: true });
  private readonly views = new Map<string, View>();
  private readonly lines = new Map<string, Line>();
  private readonly pan: XY = { x: 0, y: 0 };
  private zoom = 1;
  private drag: Drag | null = null;
  private pointer: XY = { x: 0, y: 0 };
  onZoom: (zoom: number) => void = () => {};
  onOpen: (def: string) => void = () => {};
  /** whether the open graph is a custom node, so that parts of it can be shown on its surface */
  building = false;
  /** what can be placed here */
  items: () => Item[] = () => [];
  /** false when something can't be placed here */
  allows: (item: Item) => boolean = () => true;
  /** Parts change their size when a font arrives or a number grows. The wires have to follow. */
  private readonly sizes = new ResizeObserver((entries) => {
    const ids = new Set<string>();
    for (const { target } of entries) {
      const id = (target as HTMLElement).dataset.id!, v = this.views.get(id);
      if (v?.root !== target) continue;
      this.measure(v);
      ids.add(id);
    }
    if (ids.size) this.route(ids);
  });

  constructor(readonly root: HTMLElement, private doc: Doc, private machine: Machine) {
    this.wires.append(this.loose);
    this.world.append(this.back, this.wires, this.labels);
    root.append(this.world, this.tip);
    root.addEventListener('pointerdown', this.down);
    root.addEventListener('pointermove', this.move);
    root.addEventListener('pointerup', this.up);
    root.addEventListener('pointercancel', () => this.cancel());
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    root.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(Math.exp(-Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) * 0.0025)), { x: e.clientX, y: e.clientY });
    }, { passive: false });
    root.addEventListener('dblclick', (e) => {
      // While the pointer is captured, the event itself only knows the canvas.
      const target = document.elementFromPoint(e.clientX, e.clientY), def = this.doc.node(target?.closest<HTMLElement>('.node')?.dataset.id ?? '')?.def;
      if (!target || target.closest('input, select, button')) return;
      if (def) this.onOpen(def);
      else if (target.closest('.head, .frame-title')) this.onRename();
    });
    this.look();
  }
  onRename: () => void = () => {};

  /** Shows another graph. Gives back what is needed to return to this one. */
  use(doc: Doc, machine: Machine, place?: { pan: XY; zoom: number }) {
    this.cancel();
    const left = { pan: { ...this.pan }, zoom: this.zoom };
    this.doc = doc;
    this.machine = machine;
    for (const v of this.views.values()) {
      this.sizes.unobserve(v.root);
      v.root.remove();
    }
    for (const l of this.lines.values()) l.group.remove();
    this.back.replaceChildren();
    this.views.clear();
    this.lines.clear();
    this.boxes.clear();
    this.sync();
    if (place) {
      Object.assign(this.pan, place.pan);
      this.zoom = place.zoom;
      this.look();
    } else this.fit(true);
    return left;
  }

  // Looking around

  private toWorld(p: XY): XY {
    const box = this.root.getBoundingClientRect();
    return { x: (p.x - box.left - this.pan.x) / this.zoom, y: (p.y - box.top - this.pan.y) / this.zoom };
  }
  private look() {
    this.world.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`;
    // The fine grid disappears when it would be too dense. From even further away, the lines of the coarse one move apart.
    const fine = GRID * this.zoom, coarse = fine * 8;
    this.root.style.setProperty('--fine', `${fine}px`);
    this.root.style.setProperty('--coarse', `${coarse < 12 ? coarse * 8 : coarse}px`);
    this.root.style.setProperty('--at', `${this.pan.x}px ${this.pan.y}px`);
    this.root.classList.toggle('far', this.zoom < 0.45);
    this.titles();
    this.onZoom(this.zoom);
  }
  zoomBy(factor: number, at?: XY) {
    const box = this.root.getBoundingClientRect();
    const p = at ?? { x: box.left + box.width / 2, y: box.top + box.height / 2 }, before = this.toWorld(p);
    this.zoom = Math.min(2, Math.max(MIN_ZOOM, this.zoom * factor));
    if (Math.abs(this.zoom - 1) < 0.03) this.zoom = 1;
    this.pan.x = p.x - box.left - before.x * this.zoom;
    this.pan.y = p.y - box.top - before.y * this.zoom;
    this.look();
  }
  /** Shows the selected parts and frames, or all of them. */
  fit(all = false) {
    const shown = all || !this.doc.any ? this.everything() : this.chosen();
    const { clientWidth: w, clientHeight: ht } = this.root;
    if (!shown.length) {
      Object.assign(this.pan, { x: w / 2, y: ht / 2 });
      this.zoom = 1;
      return this.look();
    }
    const x0 = Math.min(...shown.map((b) => b.x)), y0 = Math.min(...shown.map((b) => b.y));
    const x1 = Math.max(...shown.map((b) => b.x + b.w)), y1 = Math.max(...shown.map((b) => b.y + b.h));
    this.zoom = Math.max(MIN_ZOOM, Math.min(1, (w - 80) / (x1 - x0), (ht - 120) / (y1 - y0)));
    this.pan.x = w / 2 - ((x0 + x1) / 2) * this.zoom;
    this.pan.y = ht / 2 - ((y0 + y1) / 2) * this.zoom;
    this.look();
  }

  // Frames

  /** A part with its size. Only the browser knows how large a part is. */
  private boxOf(n: GNode): Box {
    const { offsetWidth: w, offsetHeight: ht } = this.views.get(n.id)!.root;
    return { x: n.x, y: n.y, w, h: ht };
  }
  private everything = (): Box[] => [...this.doc.graph.nodes.map((n) => this.boxOf(n)), ...(this.doc.graph.frames ?? [])];
  private chosen = (): Box[] => [...[...this.doc.selected].map((id) => this.boxOf(this.doc.node(id)!)), ...[...this.doc.frames].map((id) => this.doc.frame(id)!)];
  /** What is completely inside some frames right now. This is worked out when it is needed, and never saved. */
  private inside(ids: Iterable<string>) {
    const g = this.doc.graph, outer = [...ids].map((id) => this.doc.frame(id)!);
    return {
      nodes: g.nodes.filter((n) => outer.some((f) => holds(f, this.boxOf(n)))),
      frames: (g.frames ?? []).filter((i) => outer.some((f) => f !== i && holds(f, i))),
    };
  }
  /** Draws a frame around what is selected, or an empty one in the middle of the view. */
  addFrame() {
    if (this.drag) return;
    const chosen = this.chosen();
    let box: Box;
    if (chosen.length) box = around(chosen);
    else {
      // From far away it is larger, so that it always looks the same size.
      const r = this.root.getBoundingClientRect(), at = this.toWorld({ x: r.left + r.width / 2, y: r.top + r.height / 2 }), far = Math.max(1, 1 / this.zoom);
      const w = snap(400 * far), ht = snap(240 * far);
      box = { x: snap(at.x - w / 2), y: snap(at.y - ht / 2), w, h: ht };
      while (this.doc.graph.frames?.some((f) => f.x === box.x && f.y === box.y)) {
        box.x += GRID * 2;
        box.y += GRID * 2;
      }
    }
    const f = makeFrame(box);
    this.doc.edit((g) => addFrames(g, [f]));
    this.doc.select([], null, [f.id]);
    this.onRename();
  }
  private fitFrames() {
    const ids = [...this.doc.frames];
    this.doc.edit(() => {
      // Inner frames first, so that the outer ones fit around the result.
      for (const f of ids.map((id) => this.doc.frame(id)!).sort((a, b) => a.w * a.h - b.w * b.h)) {
        const { nodes, frames } = this.inside([f.id]), boxes = [...nodes.map((n) => this.boxOf(n)), ...frames];
        if (boxes.length) Object.assign(f, around(boxes));
      }
    });
  }
  private drawFrames() {
    const all = this.doc.graph.frames ?? [], ids = new Set(all.map((f) => f.id));
    for (const [id, el] of this.boxes) if (!ids.has(id)) {
      el.remove();
      this.boxes.delete(id);
    }
    for (const f of all) {
      let el = this.boxes.get(f.id);
      if (!el) {
        el = h('div', { class: 'frame', 'data-frame': f.id }, h('div', { class: 'frame-title' }, h('span')), ...['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map((edge) => h('div', { class: 'frame-edge', 'data-edge': edge })));
        this.boxes.set(f.id, el);
        this.back.append(el);
      }
      const title = el.firstElementChild as HTMLElement;
      title.firstElementChild!.textContent = title.title = f.name;
      el.style.setProperty('--frame', FRAME_COLORS[f.color]!);
      el.classList.toggle('selected', this.doc.frames.has(f.id));
      this.place(f);
    }
    this.titles();
  }
  private place(f: Frame) {
    Object.assign(this.boxes.get(f.id)!.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
  }
  /** Keeps the titles readable from far away: they get larger, and grow out of their frames at the top. Where the title of
   * a frame inside would cover it, a title moves further up. Smaller frames lie in front of larger ones. */
  private titles() {
    const far = Math.max(1, 1 / this.zoom), row = Math.max(TITLE, 24 * far), done: { f: Frame; top: number }[] = [];
    for (const layer of [this.back, this.labels]) {
      layer.style.setProperty('--far', String(far));
      layer.style.setProperty('--row', `${row}px`);
    }
    const all = [...(this.doc.graph.frames ?? [])].sort((a, b) => a.w * a.h - b.w * b.h);
    all.forEach((f, i) => {
      const el = this.boxes.get(f.id);
      if (!el) return;
      let top = f.y + TITLE - row;
      const covers = (d: (typeof done)[number]) => d.top < top + row && d.f.y + TITLE > top;
      const inner = done.filter((d) => holds(f, d.f));
      for (let d = inner.find(covers); d; d = inner.find(covers)) top = d.top - row;
      done.push({ f, top });
      el.style.setProperty('--bar', `${f.y + TITLE - top}px`);
      el.style.zIndex = String(all.length - i);
    });
    this.labels.replaceChildren(...(row > TITLE ? done : []).reverse().map(({ f, top }) => h('div', { style: `left:${f.x}px;top:${top}px;max-width:${f.w}px;--frame:${FRAME_COLORS[f.color]}` }, f.name)));
  }

  // Drawing

  sync() {
    const g = this.doc.graph, flows = splitterFlows(g), wired = new Set(g.wires.flatMap((w) => [`${w.from.node} ${w.from.pin}`, `${w.to.node} ${w.to.pin}`]));
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const [id, v] of this.views) if (!ids.has(id)) {
      this.sizes.unobserve(v.root);
      v.root.remove();
      this.views.delete(id);
    }
    for (const n of g.nodes) {
      const pins = pinsOf(g, n).map((p) => ({ ...p, type: typeOf(g, { node: n.id, pin: p.id }, flows), wired: wired.has(`${n.id} ${p.id}`) }));
      const issues = issuesOf(g, n, flows);
      const signature = JSON.stringify([n.name, colorOf(g, n), issues, this.building && (g.shown ?? []).filter((s) => s.node === n.id).map((s) => s.key), n.kind === 'custom' && facesOf(g, n).map((f) => [f.id, f.name, f.used, !!f.setting]), pins.map((p) => [p.id, p.label, p.type, p.wired])]);
      let v = this.views.get(n.id);
      if (v?.signature !== signature) {
        const next = this.build(n, pins, issues, signature);
        if (v) {
          this.sizes.unobserve(v.root);
          v.root.replaceWith(next.root);
        }
        else this.world.append(next.root);
        this.views.set(n.id, (v = next));
        this.measure(v);
        this.sizes.observe(v.root);
      }
      v.root.style.left = `${n.x}px`;
      v.root.style.top = `${n.y}px`;
      v.root.classList.toggle('selected', this.doc.selected.has(n.id));
      for (const b of v.boxes) b.sync();
    }
    const lineIds = new Set(g.wires.map((w) => w.id));
    for (const [id, l] of this.lines) if (!lineIds.has(id)) {
      l.group.remove();
      this.lines.delete(id);
    }
    for (const w of g.wires) {
      let l = this.lines.get(w.id);
      if (!l) {
        const hit = svg('path', { class: 'hit' }), path = svg('path', { class: 'path' }), flow = svg('path', { class: 'flow' });
        l = { group: svg('g', { class: 'wire', 'data-wire': w.id }, hit, path, flow), hit, path, flow };
        this.wires.insertBefore(l.group, this.loose);
        this.lines.set(w.id, l);
      }
      const type = typeOf(g, w.from, flows);
      l.group.setAttribute('class', `wire ${type}${this.doc.wire === w.id ? ' selected' : ''}`);
      l.group.style.setProperty('--wire', TYPES[type].color);
    }
    this.drawFrames();
    this.route();
    this.tick();
  }

  /** Finds the middle of every socket, as exactly as the browser draws it. */
  private measure(v: View) {
    const box = v.root.getBoundingClientRect(), zoom = box.width / v.root.offsetWidth || 1;
    v.height = v.root.offsetHeight;
    v.pins.clear();
    for (const el of v.root.querySelectorAll<HTMLElement>('.pin[data-pin]')) {
      const dot = el.querySelector('.dot')!.getBoundingClientRect();
      v.pins.set(el.dataset.pin!, { x: (dot.left + dot.width / 2 - box.left) / zoom, y: (dot.top + dot.height / 2 - box.top) / zoom });
    }
  }

  private build(n: GNode, pins: (Pin & { wired: boolean })[], issues: string[], signature: string): View {
    const { id, kind } = n, boxes: View['boxes'] = [], chances: View['chances'] = {};
    const fed: View['fed'] = [], outputs: View['outputs'] = [];
    const keep = <T extends HTMLElement & { sync(): void }>(b: T) => (boxes.push(b), b);
    const change = (fn: (n: GNode) => void) => this.doc.edit(() => fn(this.doc.node(id)!));
    const now = () => this.doc.node(id) ?? n;
    const eye = (key: string) => {
      if (!this.building || n.port) return null;
      const on = isShown(this.doc.graph, id, key), label = on ? 'Hide from the node surface' : 'Show on the node surface';
      const button = h('button', { class: `eye${on ? ' on' : ''}`, 'data-eye': key, title: label, 'aria-label': label, 'aria-pressed': String(on), onclick: () => this.doc.edit((g) => toggleShown(g, id, key)) });
      button.append(svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: 'M1 8Q8 0.500 15 8Q8 15.500 1 8Z' }), svg('circle', { cx: 8, cy: 8, r: 2.2 })));
      return button;
    };
    const pin = (p: (typeof pins)[number], extra?: HTMLElement | null | false) => {
      const dot = h('span', { class: 'dot' });
      dot.append(pinShape(p.type, p.wired));
      const parts = [dot, h('span', { class: 'pin-name' }, p.label), extra, (p.many || !p.wired) && eye(p.id)];
      return h('div', { class: `pin ${p.dir}`, 'data-pin': p.id, title: `${p.label} · ${TYPES[p.type].name}\n${p.hint}` }, ...(p.dir === 'in' ? parts : parts.reverse()));
    };
    // A setting with a socket: the box is off while a wire brings the number.
    const boxFor = (key: string, label: string, wired: boolean) => {
      const at = () => settingOf(this.doc.graph, now(), key), { min, max } = at()!;
      const box = keep(numberBox(() => at()?.value ?? 0, (v) => this.doc.type(() => setSetting(this.doc.node(id)!, key, v)), label, { min, max }));
      box.title = wired ? 'The wire sets this. Unplug it to type a number.' : key === 'start' ? 'Goes into the node now, and at every reset' : 'Counts while nothing is plugged in';
      box.disabled = wired;
      if (wired) fed.push([key, box]);
      return box;
    };
    const rows: HTMLElement[] = [];
    const ins = pins.filter((p) => p.dir === 'in'), outs = pins.filter((p) => p.dir === 'out');
    if (kind === 'custom') {
      const cells = { in: [] as HTMLElement[], out: [] as HTMLElement[] };
      for (const f of facesOf(this.doc.graph, n)) {
        const p = pins.find((p) => p.id === f.id);
        if (f.used) continue;
        if (p?.dir === 'out') {
          const live = p.type === 'number' || p.type === 'reading' || p.type === 'chance' ? h('span', { class: 'out-live', title: 'Now' }) : null;
          if (live) outputs.push([p.id, live]);
          cells.out.push(pin(p, live));
        } else {
          const box = f.setting && boxFor(f.id, f.name, !!p?.wired);
          cells.in.push(p ? pin(p, box) : h('div', { class: 'pin plain' }, h('span', { class: 'dot' }), h('span', { class: 'pin-name' }, f.name), box, eye(f.id)));
        }
      }
      for (let i = 0; i < Math.max(cells.in.length, cells.out.length); i++) rows.push(h('div', { class: 'row' }, cells.in[i] ?? h('span'), cells.out[i] ?? h('span')));
    } else for (let i = 0; i < Math.max(ins.length, outs.length); i++) rows.push(h('div', { class: 'row' }, ins[i] ? pin(ins[i]!) : h('span'), outs[i] ? pin(outs[i]!) : h('span')));
    const setting = (label: string, box: HTMLElement) => h('label', { class: 'row setting' }, h('span', {}, label), box);

    if (kind === 'node') rows.push(setting('Start', h('span', { class: 'setting-cell' }, eye('start'), boxFor('start', 'Things at the start', false))));
    if (kind === 'source') rows[0]!.firstElementChild!.replaceWith(h('span', { class: 'setting-cell source-cell' }, keep(numberBox(() => now().value, (v) => change((n) => { n.value = v; }), 'Setting')), eye('value')));
    if (kind === 'input' || kind === 'output') {
      rows.push(setting('Type', keep(choice(PORT_TYPES.map((t) => TYPES[t].name), () => PORT_TYPES.indexOf(now().port!), (v) => this.doc.edit((g) => {
        this.doc.node(id)!.port = PORT_TYPES[v]!;
        repair(g);
      }), 'What runs through this port'))));
      if (kind === 'input') {
        const row = setting('Test value', keep(numberBox(() => now().value, (v) => change((n) => { n.value = v; }), 'Test value')));
        row.title = 'Comes in here while you try out this node. Outside, the wire counts.';
        rows.push(row);
      }
    }
    if (kind === 'adjuster') {
      const signal = pins.find((p) => p.id === 'in')!;
      rows[0]!.firstElementChild!.replaceWith(pin(signal, boxFor('in', 'Signal', signal.wired)));
    }
    if (kind === 'dual') rows.push(setting('Result', keep(equations(() => now().op, (v) => change((n) => { n.op = v; })))));
    if (kind === 'splitter') {
      const chance = pins.find((p) => p.id === 'chance')!;
      const box = chance.wired
        ? (chances.a = h('span', { class: 'live', title: 'Set by an adjuster' }))
        : keep(numberBox(() => now().chance, (v) => change((n) => { n.chance = v; }), `Chance of ${n.routes[0]}`, { min: 0, max: 1 }));
      const row = pin({ ...chance, label: '' }, box);
      row.title = `Chance of “${n.routes[0]}” · Chance\n${chance.hint}`;
      rows[1]!.firstElementChild!.replaceWith(row);
      rows[2]!.firstElementChild!.replaceWith((chances.b = h('span', { class: 'rest', title: `All the rest goes to “${n.routes[1]}”` })));
    }
    const value = h('b'), spark = svg('path', { class: 'spark' });
    const root = h('div', { class: `node k-${kind}`, 'data-id': id, style: `--kind:${colorOf(this.doc.graph, n)}` },
      h('div', { class: 'head' }, icon(kind, colorOf(this.doc.graph, n)) as unknown as HTMLElement, h('div', {}, h('div', { class: 'title' }, n.name), n.name === KINDS[kind].name ? null : h('div', { class: 'kind' }, KINDS[kind].name))),
      h('div', { class: 'body' }, ...rows),
      h('div', { class: 'readout' }, value, svg('svg', { width: SPARK_W, height: SPARK_H, 'aria-hidden': 'true' }, spark) as unknown as HTMLElement),
      issues.length ? h('div', { class: 'issue', title: issues.join('\n') }, issues[0], issues.length > 1 ? ` (+${issues.length - 1})` : '') : null,
    );
    return { root, signature, height: 0, pins: new Map(), boxes, value, spark, chances, fed, outputs };
  }

  private at(end: End): XY | null {
    const n = this.doc.node(end.node), p = this.views.get(end.node)?.pins.get(end.pin);
    return n && p ? { x: n.x + p.x, y: n.y + p.y } : null;
  }
  /** Leaves to the right and arrives from the left, always level, like in Unreal. A wire that goes back runs around the
   * two parts, or between them, so that they don't hide it. */
  private curve(a: XY, b: XY, from?: string, to?: string): string {
    const dx = b.x - a.x, dy = Math.abs(b.y - a.y);
    if (dx > -40) {
      const pull = Math.min(Math.max(Math.abs(dx) * 0.5, Math.min(dy * 0.5, 80), 12), 320);
      return `M${a.x} ${a.y}C${a.x + pull} ${a.y} ${b.x - pull} ${b.y} ${b.x} ${b.y}`;
    }
    const span = (p: XY, id?: string) => {
      const n = id && this.doc.node(id);
      return n ? { top: n.y, bottom: n.y + this.views.get(n.id)!.height } : { top: p.y - 10, bottom: p.y + 10 };
    };
    const [upper, lower] = [span(a, from), span(b, to)].sort((p, q) => p.top - q.top) as [{ top: number; bottom: number }, { top: number; bottom: number }];
    const y = lower.top - upper.bottom > 24 ? (lower.top + upper.bottom) / 2 : Math.max(upper.bottom, lower.bottom) + 26;
    const turn = (d: number) => Math.min(110, 28 + Math.abs(d) * 0.4), p = turn(y - a.y), q = turn(b.y - y);
    return `M${a.x} ${a.y}C${a.x + p} ${a.y} ${a.x + p} ${y} ${a.x} ${y}L${b.x} ${y}C${b.x - q} ${y} ${b.x - q} ${b.y} ${b.x} ${b.y}`;
  }
  private route(only?: Set<string>) {
    for (const w of this.doc.graph.wires) {
      if (only && !only.has(w.from.node) && !only.has(w.to.node)) continue;
      const a = this.at(w.from), b = this.at(w.to), l = this.lines.get(w.id);
      if (!a || !b || !l) continue;
      const d = this.curve(a, b, w.from.node, w.to.node);
      for (const p of [l.hit, l.path, l.flow]) p.setAttribute('d', d);
    }
  }

  /** Shows the numbers of the machine. */
  tick() {
    const g = this.doc.graph, m = this.machine;
    for (const [id, v] of this.views) {
      const text = format(m.shown(id));
      if (v.value.textContent !== text) v.value.textContent = text;
      sparkline(v.spark, m.history(id), SPARK_W, SPARK_H);
      if (v.chances.b) {
        const chance = m.chance(id);
        if (v.chances.a) v.chances.a.textContent = format(chance);
        v.chances.b.textContent = format(chance === null ? null : Math.max(0, 1 - chance));
      }
      for (const [pin, box] of v.fed) box.value = format(m.brings(wireInto(g, id, pin)?.id));
      for (const [pin, el] of v.outputs) el.textContent = format(m.output(id, pin));
      if (m.holds(id)) v.value.title = 'Things inside';
    }
    for (const w of g.wires) {
      const l = this.lines.get(w.id);
      if (!l) continue;
      const amount = m.flow(w.id);
      l.group.classList.toggle('active', amount > 0);
      l.group.style.setProperty('--size', String(Math.min(9, 4 + Math.log10(1 + amount)).toFixed(1)));
    }
  }

  // Changing the machine

  private spot(): XY {
    const box = this.root.getBoundingClientRect(), p = this.pointer;
    const inside = p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom;
    return this.toWorld(inside ? p : { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  }
  add(item: Item, client?: XY, ends: End[] = []) {
    if (!this.allows(item)) return;
    const at = client ? this.toWorld(client) : this.spot();
    const n = this.fresh(item, snap(at.x), snap(at.y));
    if (n.port && ends[0]) n.port = this.portFor(ends[0]);
    if (!client) {
      // Don't put one part exactly on top of another.
      while (this.doc.graph.nodes.some((o) => o.x === n.x && o.y === n.y)) {
        n.x += GRID * 2;
        n.y += GRID * 2;
      }
    }
    this.doc.edit((g) => {
      if (item.def) bringDef(g, item.def);
      g.nodes.push(n);
      for (const end of ends) {
        const pin = this.fitting(g, end, n);
        if (pin) connect(g, end, { node: n.id, pin: pin.id });
      }
    });
    this.doc.select([n.id]);
    const first = ends[0] && pinsOf(this.doc.graph, n).find((p) => this.doc.graph.wires.some((w) => same(w.from, { node: n.id, pin: p.id }) || same(w.to, { node: n.id, pin: p.id })));
    const middle = first && this.views.get(n.id)?.pins.get(first.id);
    if (middle) {
      // The pin that was connected lands where the wire was dropped.
      n.x = snap(at.x - middle.x);
      n.y = snap(at.y - middle.y);
      this.sync();
    }
  }
  /** The first pin of a node that a wire from `end` can go to. */
  private fitting(g: Graph, end: End, n: GNode): Pin | undefined {
    return pinsOf(g, n).find((p) => tryConnect(g, end, { node: n.id, pin: p.id }).ok);
  }
  private fresh(item: Item, x: number, y: number): GNode {
    return { ...makeNode(item.kind, x, y, item.name), ...(item.def ? { def: item.def.id } : {}) };
  }
  /** A new port takes the type of the wire it is made for. */
  private portFor(end: End) {
    const type = typeOf(this.doc.graph, end);
    return type === 'any' ? 'number' : type;
  }
  private itemsFor(ends: End[]): Item[] {
    const g = this.doc.graph;
    return this.items().filter((item) => {
      const n = this.fresh(item, 0, 0), defs = item.def ? [...g.defs.filter((d) => d.id !== n.def), item.def] : g.defs;
      if (n.port) n.port = this.portFor(ends[0]!);
      return ends.every((e) => this.fitting({ ...g, nodes: [...g.nodes, n], defs }, e, n));
    });
  }
  palette(client?: XY) {
    const box = this.root.getBoundingClientRect(), at = client ?? { x: box.left + box.width / 2 - 150, y: box.top + box.height / 3 };
    openPalette(at.x, at.y, { items: this.items(), pick: (k) => this.add(k, at) });
  }

  private clip(): string {
    const ids = this.doc.selected, { nodes, wires, defs, frames = [] } = this.doc.graph;
    return JSON.stringify({ frames: frames.filter((f) => this.doc.frames.has(f.id)), nodes: nodes.filter((n) => ids.has(n.id)), wires: wires.filter((w) => ids.has(w.from.node) && ids.has(w.to.node)), defs });
  }
  private clipboard = '';
  copy() {
    if (this.doc.any) this.clipboard = this.clip();
  }
  paste(text = this.clipboard, offset?: XY) {
    if (!text) return;
    const { nodes: all, wires: links, defs, frames = [] }: Graph = JSON.parse(text);
    const nodes = all.filter((n) => {
      const def = defs.find((d) => d.id === n.def);
      return n.kind === 'custom' ? def && this.allows(itemOf('custom', def)) : !n.port || this.items().some((i) => i.kind === n.kind);
    });
    const ids = new Map(nodes.map((n) => [n.id, uid()])), wires = links.filter((w) => ids.has(w.from.node) && ids.has(w.to.node));
    const both = [...nodes, ...frames];
    if (!both.length) return;
    const spot = this.spot();
    const by = offset ?? { x: snap(spot.x - Math.min(...both.map((n) => n.x))), y: snap(spot.y - Math.min(...both.map((n) => n.y))) };
    for (const n of nodes) {
      n.id = ids.get(n.id)!;
      n.x += by.x;
      n.y += by.y;
    }
    for (const f of frames) {
      f.id = uid();
      f.x += by.x;
      f.y += by.y;
    }
    for (const w of wires) {
      w.id = uid();
      w.from.node = ids.get(w.from.node)!;
      w.to.node = ids.get(w.to.node)!;
    }
    this.doc.edit((g) => {
      for (const d of defs) if (nodes.some((n) => n.def === d.id)) bringDef(g, d);
      g.nodes.push(...nodes);
      g.wires.push(...wires);
      addFrames(g, frames);
      if (nodes.some((n) => n.kind === 'custom')) repair(g);
    });
    this.doc.select(nodes.map((n) => n.id), null, frames.map((f) => f.id));
  }
  duplicate() {
    if (this.doc.any) this.paste(this.clip(), { x: GRID * 2, y: GRID * 2 });
  }
  breakPin(end: End) {
    this.doc.edit((g) => { g.wires = g.wires.filter((w) => !same(w.from, end) && !same(w.to, end)); });
  }

  // The mouse

  private endAt(el: Element | null): End | null {
    if (!el || !this.root.contains(el)) return null;
    const pin = el?.closest<HTMLElement>('.pin[data-pin]'), node = el?.closest<HTMLElement>('.node');
    return pin && node ? { node: node.dataset.id!, pin: pin.dataset.pin! } : null;
  }

  private down = (e: PointerEvent) => {
    if (this.drag || !e.isPrimary) return;
    const target = e.target as Element, p = { x: e.clientX, y: e.clientY };
    this.pointer = p;
    const field = target.closest('input, select, button');
    const id = target.closest<HTMLElement>('.node')?.dataset.id, end = this.endAt(target), wire = target.closest<SVGElement>('.wire')?.dataset.wire;
    const frame = target.closest<HTMLElement>('.frame')?.dataset.frame, edge = target.closest<HTMLElement>('.frame-edge')?.dataset.edge;
    if (field && e.button === 0) {
      if (id && !this.doc.selected.has(id)) this.doc.select([id]);
      return;
    }
    // Finishes what is being typed.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    e.preventDefault();
    if (e.button === 0 && end) {
      if (e.altKey) return this.breakPin(end);
      let ends = [end], removed = false;
      if (e.ctrlKey || e.metaKey) {
        // Takes the wires off this pin, to plug them in somewhere else.
        const taken = wiresAt(this.doc.graph, end);
        if (!taken.length) return;
        ends = taken.map((w) => (same(w.from, end) ? w.to : w.from));
        removed = true;
        this.doc.hold();
        this.breakPin(end);
      }
      this.drag = { what: 'wire', ends, removed, over: null };
      if (removed) this.sync();
      this.root.classList.add('wiring');
      this.dim(ends);
      this.pull(p, null);
    } else if (e.button === 0 && id) {
      const add = e.shiftKey || e.ctrlKey || e.metaKey, on = this.doc.selected.has(id);
      if (add) this.doc.select(on ? [...this.doc.selected].filter((s) => s !== id) : [...this.doc.selected, id], null, this.doc.frames);
      else if (!on) this.doc.select([id]);
      if (add && on) return;
      this.carry(p, id, add);
    } else if (e.button === 0 && frame && edge) {
      const { x, y, w, h } = this.doc.frame(frame)!;
      this.doc.select([], null, [frame]);
      this.doc.hold();
      this.drag = { what: 'size', start: p, id: frame, edge, from: { x, y, w, h } };
    } else if (e.button === 0 && frame) {
      const add = e.shiftKey || e.ctrlKey || e.metaKey, on = this.doc.frames.has(frame);
      if (add) this.doc.select(this.doc.selected, null, on ? [...this.doc.frames].filter((s) => s !== frame) : [...this.doc.frames, frame]);
      else if (!on) this.doc.select([], null, [frame]);
      if (add && on) return;
      this.carry(p, frame, add);
    } else if (e.button === 0 && wire) {
      if (e.altKey) this.doc.edit((g) => { g.wires = g.wires.filter((w) => w.id !== wire); });
      else this.doc.select([], wire);
      return;
    } else if (e.button === 0 && e.pointerType !== 'touch') {
      const box = h('div', { class: 'marquee' });
      this.root.append(box);
      const more = e.shiftKey || e.ctrlKey || e.metaKey, keep = new Set(more ? this.doc.selected : []), keepFrames = new Set(more ? this.doc.frames : []);
      this.doc.select(keep, null, keepFrames);
      this.drag = { what: 'box', start: p, keep, keepFrames, box };
    } else {
      if (e.button === 0) this.doc.select([]);
      this.drag = { what: 'pan', button: e.button, start: p, from: { ...this.pan }, moved: false, target };
    }
    this.root.setPointerCapture(e.pointerId);
  };

  /** Starts to move what is selected. Frames take along everything that is completely inside them now. */
  private carry(start: XY, id: string, add: boolean) {
    const { nodes, frames } = this.inside(this.doc.frames), at = ({ x, y }: XY): XY => ({ x, y });
    this.doc.hold();
    this.drag = {
      what: 'nodes', start, moved: false, id, add,
      from: new Map([...[...this.doc.selected].map((s) => this.doc.node(s)!), ...nodes].map((n) => [n.id, at(n)])),
      frames: new Map([...[...this.doc.frames].map((s) => this.doc.frame(s)!), ...frames].map((f) => [f.id, at(f)])),
    };
  }

  private move = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    const p = (this.pointer = { x: e.clientX, y: e.clientY }), d = this.drag;
    if (!d) return;
    if (d.what === 'wire') return this.pull(p, document.elementFromPoint(p.x, p.y));
    const dx = p.x - d.start.x, dy = p.y - d.start.y, far = Math.hypot(dx, dy) > 4;
    if (d.what === 'pan') {
      if (!d.moved && !far) return;
      d.moved = true;
      this.root.classList.add('panning');
      this.pan.x = d.from.x + dx;
      this.pan.y = d.from.y + dy;
      this.look();
    } else if (d.what === 'nodes') {
      if (!d.moved && !far) return;
      d.moved = true;
      // With a frame, everything moves by the same distance, so that what is inside stays where it is in the frame.
      const held = d.frames.size ? d.frames.get(d.id) ?? d.from.get(d.id) : undefined;
      const by = held && { x: snap(held.x + dx / this.zoom) - held.x, y: snap(held.y + dy / this.zoom) - held.y };
      for (const [id, from] of d.from) {
        const n = this.doc.node(id), v = this.views.get(id);
        if (!n || !v) continue;
        n.x = by ? from.x + by.x : snap(from.x + dx / this.zoom);
        n.y = by ? from.y + by.y : snap(from.y + dy / this.zoom);
        v.root.style.left = `${n.x}px`;
        v.root.style.top = `${n.y}px`;
      }
      for (const [id, from] of d.frames) {
        const f = this.doc.frame(id);
        if (!f || !by) continue;
        f.x = from.x + by.x;
        f.y = from.y + by.y;
        this.place(f);
      }
      if (by) this.titles();
      this.route(new Set(d.from.keys()));
    } else if (d.what === 'size') {
      const f = this.doc.frame(d.id);
      if (!f) return;
      const { x, y, w, h } = d.from, right = x + w, bottom = y + h, mx = dx / this.zoom, my = dy / this.zoom;
      Object.assign(f, d.from);
      if (far) {
        if (d.edge.includes('w')) f.x = Math.min(snap(x + mx), right - MIN_W);
        if (d.edge.includes('n')) f.y = Math.min(snap(y + my), bottom - MIN_H);
        f.w = d.edge.includes('e') ? Math.max(MIN_W, snap(right + mx) - x) : right - f.x;
        f.h = d.edge.includes('s') ? Math.max(MIN_H, snap(bottom + my) - y) : bottom - f.y;
      }
      this.place(f);
      this.titles();
    } else {
      const box = this.root.getBoundingClientRect();
      const [x0, x1] = [Math.min(p.x, d.start.x), Math.max(p.x, d.start.x)], [y0, y1] = [Math.min(p.y, d.start.y), Math.max(p.y, d.start.y)];
      Object.assign(d.box.style, { left: `${x0 - box.left}px`, top: `${y0 - box.top}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
      const hit = [...this.views].filter(([, v]) => {
        const r = v.root.getBoundingClientRect();
        return r.left < x1 && r.right > x0 && r.top < y1 && r.bottom > y0;
      });
      // A frame only counts when all of it is in the box. Otherwise it would be in the way of selecting what is inside.
      const whole = [...this.boxes].filter(([, el]) => {
        const r = el.getBoundingClientRect();
        return r.left >= x0 && r.right <= x1 && r.top >= y0 && r.bottom <= y1;
      });
      this.doc.select(new Set([...d.keep, ...hit.map(([id]) => id)]), null, new Set([...d.keepFrames, ...whole.map(([id]) => id)]));
    }
  };

  private up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || !e.isPrimary) return;
    const p = { x: e.clientX, y: e.clientY };
    this.stop();
    if (d.what === 'nodes') {
      this.doc.release();
      if (d.moved || d.add) return;
      // Without moving, it was a click, which selects only this one.
      if (d.frames.has(d.id)) this.doc.select([], null, [d.id]);
      else this.doc.select([d.id]);
    } else if (d.what === 'size') {
      this.doc.release();
    } else if (d.what === 'pan') {
      if (!d.moved && d.button === 2) this.menu(d.target, p);
    } else if (d.what === 'wire') {
      const el = document.elementFromPoint(p.x, p.y), over = d.over;
      if (over) this.doc.edit((g) => { for (const end of d.ends) connect(g, end, over); });
      if (d.removed) this.doc.release();
      else if (!over && el && this.root.contains(el) && !el.closest('.node')) {
        const pin = findPin(this.doc.graph, d.ends[0]!);
        this.loose.replaceChildren(this.looseWire(d.ends[0]!, p));
        openPalette(p.x, p.y, {
          items: this.itemsFor(d.ends), title: `Parts that fit “${pin?.label}”`,
          pick: (k) => this.add(k, p, d.ends), done: () => this.loose.replaceChildren(),
        });
      }
    }
  };

  /** Clears everything that is only there while dragging. */
  private stop() {
    if (this.drag?.what === 'box') this.drag.box.remove();
    this.drag = null;
    this.loose.replaceChildren();
    this.tip.hidden = true;
    this.root.classList.remove('wiring', 'panning');
    for (const el of this.root.querySelectorAll('.pin.no, .pin.over')) el.classList.remove('no', 'over');
  }
  cancel() {
    const d = this.drag;
    if (!d) return;
    this.stop();
    if (d.what === 'nodes') {
      for (const [id, from] of d.from) Object.assign(this.doc.node(id)!, from);
      for (const [id, from] of d.frames) Object.assign(this.doc.frame(id)!, from);
      this.doc.release();
      this.sync();
    } else if (d.what === 'size') {
      Object.assign(this.doc.frame(d.id)!, d.from);
      this.doc.release();
      this.sync();
    } else if (d.what === 'wire' && d.removed) {
      this.doc.release();
      this.doc.undo();
    }
  }

  private dim(ends: End[]) {
    for (const el of this.root.querySelectorAll<HTMLElement>('.pin[data-pin]')) {
      const end = this.endAt(el)!;
      el.classList.toggle('no', !ends.some((e) => same(e, end) || tryConnect(this.doc.graph, e, end).ok));
    }
  }
  private looseWire(end: End, client: XY): SVGElement {
    const a = this.at(end) ?? { x: 0, y: 0 }, b = this.toWorld(client), g = this.doc.graph;
    const type: WireType = typeOf(g, end), forward = findPin(g, end)?.dir === 'out';
    const path = svg('path', { class: 'path', d: forward ? this.curve(a, b, end.node) : this.curve(b, a, undefined, end.node) });
    path.style.setProperty('--wire', TYPES[type].color);
    return path;
  }
  private pull(p: XY, el: Element | null) {
    const d = this.drag;
    if (d?.what !== 'wire') return;
    const g = this.doc.graph, node = el?.closest<HTMLElement>('.node')?.dataset.id;
    let over = this.endAt(el);
    // Anywhere on a part will do: it takes the first pin that fits.
    if (!over && node) {
      const pin = this.fitting(g, d.ends[0]!, this.doc.node(node)!);
      if (pin) over = { node, pin: pin.id };
    }
    const own = over && d.ends.some((e) => same(e, over!));
    const verdict = over && !own ? tryConnect(g, d.ends[0]!, over) : null;
    d.over = verdict?.ok ? over : null;
    const snapTo = d.over && this.at(d.over), box = this.root.getBoundingClientRect();
    const tip = snapTo ? { x: snapTo.x * this.zoom + this.pan.x + box.left, y: snapTo.y * this.zoom + this.pan.y + box.top } : p;
    this.loose.replaceChildren(...d.ends.map((e) => this.looseWire(e, tip)));
    for (const pin of this.root.querySelectorAll('.pin.over')) pin.classList.remove('over');
    if (d.over) this.root.querySelector(`.node[data-id="${CSS.escape(d.over.node)}"] .pin[data-pin="${CSS.escape(d.over.pin)}"]`)?.classList.add('over');
    this.tip.hidden = !!own;
    this.tip.className = `wire-tip ${verdict ? (verdict.ok ? 'yes' : 'bad') : ''}`;
    this.tip.textContent = verdict?.message ?? (node ? 'Nothing here fits this wire' : d.removed ? 'Drop here to disconnect' : 'Drop to add a part');
    this.tip.style.left = `${p.x - box.left + 18}px`;
    this.tip.style.top = `${p.y - box.top + 18}px`;
  }

  private menu(target: Element, p: XY) {
    const end = this.endAt(target), wire = target.closest<SVGElement>('.wire')?.dataset.wire, id = target.closest<HTMLElement>('.node')?.dataset.id, frame = target.closest<HTMLElement>('.frame')?.dataset.frame;
    if (wire) {
      this.doc.select([], wire);
      openActions(p.x, p.y, 'Wire', [['Disconnect', 'Del', () => this.doc.deleteSelected()]]);
    } else if (end && wiresAt(this.doc.graph, end).length) {
      openActions(p.x, p.y, `Pin ${findPin(this.doc.graph, end)?.label}`, [['Break links', 'Alt+click', () => this.breakPin(end)]]);
    } else if (id) {
      if (!this.doc.selected.has(id)) this.doc.select([id]);
      const count = this.doc.selected.size;
      openActions(p.x, p.y, count > 1 || this.doc.frames.size ? this.chosenText() : this.doc.node(id)!.name, [
        ...(count === 1 && this.doc.node(id)!.def ? [['Edit this node', 'Double-click', () => this.onOpen(this.doc.node(id)!.def!)] as [string, string, () => void]] : []),
        ...(count === 1 ? [['Rename', 'F2', () => this.onRename()] as [string, string, () => void]] : []),
        ['Cut', 'Ctrl+X', () => { this.copy(); this.doc.deleteSelected(); }],
        ['Copy', 'Ctrl+C', () => this.copy()],
        ['Duplicate', 'Ctrl+D', () => this.duplicate()],
        [count === 1 ? 'Frame this part' : 'Frame these parts', 'C', () => this.addFrame()],
        ['Break all links', '', () => this.doc.edit((g) => { g.wires = g.wires.filter((w) => !this.doc.selected.has(w.from.node) && !this.doc.selected.has(w.to.node)); })],
        ['Delete', 'Del', () => this.doc.deleteSelected()],
      ]);
    } else if (frame) this.frameMenu(frame, p);
    else this.palette(p);
  }
  private chosenText() {
    const text = (n: number, one: string) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);
    return [...text(this.doc.selected.size, 'part'), ...text(this.doc.frames.size, 'frame')].join(', ');
  }
  private frameMenu(id: string, p: XY) {
    if (!this.doc.frames.has(id)) this.doc.select([], null, [id]);
    const one = this.doc.frames.size === 1 && !this.doc.selected.size, { nodes, frames } = this.inside(this.doc.frames), full = nodes.length + frames.length > 0;
    openActions(p.x, p.y, one ? this.doc.frame(id)!.name : this.chosenText(), [
      ...(one ? [['Rename', 'F2', () => this.onRename()] as Action] : []),
      ['Color…', '', () => openActions(p.x, p.y, 'Color', Object.entries(FRAME_COLORS).map(([name, color]): Action => [name[0]!.toUpperCase() + name.slice(1), this.doc.frame(id)?.color === name ? '✓' : '', () => this.colorFrames(name), color]))],
      ...(full ? [['Fit to contents', '', () => this.fitFrames()], ['Select contents', '', () => this.doc.select(nodes.map((n) => n.id), null, frames.map((f) => f.id))]] as Action[] : []),
      ['Duplicate', 'Ctrl+D', () => this.duplicate()],
      ['Delete', 'Del', () => this.doc.deleteSelected()],
      ...(full ? [['Delete with contents', '', () => this.doc.edit((g) => {
        removeNodes(g, new Set([...this.doc.selected, ...nodes.map((n) => n.id)]));
        removeFrames(g, new Set([...this.doc.frames, ...frames.map((f) => f.id)]));
      })] as Action] : []),
    ]);
  }
  colorFrames(color: string) {
    this.doc.edit(() => { for (const id of this.doc.frames) this.doc.frame(id)!.color = color; });
  }
}
