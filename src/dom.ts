import { KINDS, TYPES } from './kinds';
import type { Kind, WireType } from './kinds';
import { OPS } from './ops';

type Child = Node | string | null | undefined | false;
/** Makes an element. Text always goes in as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}

export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: Node[]): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  e.append(...children);
  return e;
}

const GLYPH = 18;
/** The shape a part has in the explorer. Every icon fills the same square in the middle, outline included. */
export function icon(kind: Kind, color = KINDS[kind].color) {
  const { sides, outline } = KINDS[kind], line = outline ? 3 : 0;
  let shape: SVGElement;
  if (sides < 0) {
    const d = kind === 'custom' ? 'M-8 -8H8V8H-8Z M-4.5 0H-1L1 -3.5H4.5M-1 0L1 3.5H4.5' : kind === 'input' ? 'M-7.5 0H2.5M-2 -5L3 0L-2 5M7.5 -7.5V7.5' : 'M-7.5 -7.5V7.5M-3 0H7M2 -5L7 0L2 5';
    shape = svg('path', { d, fill: kind === 'custom' ? color : 'none', stroke: '#e8ecf2', 'stroke-width': kind === 'custom' ? 2 : 3, 'stroke-linejoin': 'round' });
  } else if (!sides) shape = svg('circle', { r: GLYPH / 2, fill: color });
  else {
    const raw = Array.from({ length: sides }, (_, i) => [Math.sin((i * 2 * Math.PI) / sides), -Math.cos((i * 2 * Math.PI) / sides)] as const);
    const [xs, ys] = [raw.map((p) => p[0]), raw.map((p) => p[1])];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // Centers what is drawn, not the middle of the circle around it. That is what pushed the triangle up.
    const scale = (GLYPH - line) / Math.max(x1 - x0, y1 - y0);
    const points = raw.map(([x, y]) => `${((x - (x0 + x1) / 2) * scale).toFixed(2)},${((y - (y0 + y1) / 2) * scale).toFixed(2)}`).join(' ');
    shape = svg('polygon', { points, 'stroke-linejoin': 'round', ...(outline ? { fill: 'none', stroke: color, 'stroke-width': line } : { fill: color }) });
  }
  return svg('svg', { viewBox: '-12 -12 24 24', class: 'icon', 'aria-hidden': 'true' }, shape);
}

const SHAPES: Record<WireType, string> = {
  things: 'M-5.5 -5.5 H0.5 L6.5 0 L0.5 5.5 H-5.5 Z',
  number: 'M-5 0 A5 5 0 1 1 5 0 A5 5 0 1 1 -5 0 Z',
  any: 'M-5 0 A5 5 0 1 1 5 0 A5 5 0 1 1 -5 0 Z',
  reading: 'M-6 0 Q0 -8 6 0 Q0 8 -6 0 Z',
  pool: 'M0 -6.5 L6.5 0 L0 6.5 L-6.5 0 Z',
  chance: 'M-5 -5 H5 V5 H-5 Z',
};
/** Every type has its own shape as well as its own color. It is filled when something is plugged in. */
export function pinShape(type: WireType, filled: boolean) {
  const { color } = TYPES[type];
  return svg('svg', { viewBox: '-8 -8 16 16', 'aria-hidden': 'true' }, svg('path', { d: SHAPES[type], stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', fill: filled ? color : '#0b0b0b' }));
}

const big = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
export function format(v: number | null): string {
  if (v === null) return '–';
  const a = Math.abs(v);
  if (a >= 1e7) return compact.format(v);
  if (a >= 1000) return big.format(v);
  if (a !== 0 && a < 0.0001) return v.toExponential(1);
  return String(Number(v.toPrecision(3)));
}

/** A number box. It takes "10%" as well, and goes back to the last number when it can't read what was typed. */
export function numberBox(get: () => number, set: (v: number) => void, label: string, { min = -Infinity, max = Infinity } = {}) {
  const show = () => String(Number(get().toPrecision(7)));
  const box = h('input', { type: 'text', inputmode: 'decimal', class: 'num', 'aria-label': label, value: show(), spellcheck: 'false', autocomplete: 'off' });
  const commit = () => {
    const text = box.value.trim().replace(/[,\s]/g, ''), percent = text.endsWith('%');
    const v = text === '' ? NaN : Number(percent ? text.slice(0, -1) : text) / (percent ? 100 : 1);
    if (Number.isFinite(v)) {
      const next = Math.min(max, Math.max(min, v));
      if (next !== get()) set(next);
    }
    box.value = show();
  };
  box.addEventListener('focus', () => box.select());
  box.addEventListener('change', commit);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') box.blur();
    if (e.key === 'Escape') {
      box.value = show();
      box.blur();
    }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  });
  return Object.assign(box, { sync: () => { if (document.activeElement !== box) box.value = show(); } });
}

/** With `clear`, the box can be emptied, and then shows whatever takes the place of the text. */
export function textBox(get: () => string, set: (v: string) => void, label: string, { max = 80, clear = false } = {}) {
  const box = h('input', { type: 'text', class: 'text', 'aria-label': label, value: get(), maxlength: max, spellcheck: 'false', autocomplete: 'off' });
  box.addEventListener('change', () => {
    const v = box.value.trim();
    if ((v || clear) && v !== get()) set(v);
    box.value = get();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') box.blur();
    if (e.key === 'Escape') {
      box.value = get();
      box.blur();
    }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  });
  return Object.assign(box, { sync: () => { if (document.activeElement !== box) box.value = get(); } });
}

/** The list of equations for a dual sensor. */
export function equations(get: () => number, set: (v: number) => void) {
  const groups = [...new Set(OPS.map((o) => o.group))];
  const box = choice(groups.map((g) => h('optgroup', { label: g }, ...OPS.flatMap((o, i) => (o.group === g ? h('option', { value: i, title: o.what }, o.label) : [])))), get, set, 'How to combine A and B');
  const sync = () => {
    box.value = String(get());
    box.title = OPS[get()]!.what;
  };
  sync();
  return Object.assign(box, { sync });
}

export function choice(options: (string | HTMLElement)[], get: () => number, set: (v: number) => void, label: string) {
  const box = h('select', { 'aria-label': label }, ...options.map((o, i) => (typeof o === 'string' ? h('option', { value: i }, o) : o)));
  box.value = String(get());
  box.addEventListener('change', () => set(Number(box.value)));
  return Object.assign(box, { sync: () => { box.value = String(get()); } });
}
