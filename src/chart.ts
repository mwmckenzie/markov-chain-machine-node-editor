// The history of up to four parts as lines, and the small line inside each part.
import { format, h, svg } from './dom';
import type { Label } from './tick';

export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05'];
export interface Series { id: string; name: string; color: string; values: readonly number[] }

/** Thins a history to one lowest and one highest value per column, so peaks stay visible. */
function thin(values: readonly number[], columns: number): [number, number][] {
  if (values.length <= columns * 2) return values.map((v, i) => [i, v]);
  const out: [number, number][] = [];
  const size = values.length / columns;
  for (let c = 0; c < columns; c++) {
    let lo = Math.floor(c * size), hi = lo;
    for (let i = lo; i < Math.floor((c + 1) * size); i++) {
      if (values[i]! < values[lo]!) lo = i;
      if (values[i]! > values[hi]!) hi = i;
    }
    for (const i of lo === hi ? [lo] : [Math.min(lo, hi), Math.max(lo, hi)]) out.push([i, values[i]!]);
  }
  out.push([values.length - 1, values.at(-1)!]);
  return out;
}

export function sparkline(path: SVGElement, all: readonly number[], w: number, ht: number) {
  const values = all.slice(-400);
  if (values.length < 2) return path.setAttribute('d', '');
  let lo = Math.min(0, ...values), hi = Math.max(...values);
  if (hi === lo) hi = lo + 1;
  path.setAttribute('d', 'M' + thin(values, 60).map(([i, v]) => `${((i / (values.length - 1)) * w).toFixed(1)} ${(ht - 1 - ((v - lo) / (hi - lo)) * (ht - 2)).toFixed(1)}`).join('L'));
}

function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 4, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-6; i++) out.push(i * step);
  return out;
}

const W = 292, H = 170, L = 44, R = 8, T = 8, B = 20;
export class Chart {
  readonly root: HTMLElement;
  private readonly plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img' });
  private readonly tip = h('div', { class: 'chart-tip', hidden: true });
  private series: Series[] = [];
  private day = 0;
  private label!: Label;
  /** where the pointer is, from 0 to 1 */
  private hover: number | null = null;

  constructor() {
    this.root = h('div', { class: 'chart-box' }, this.plot, this.tip);
    this.plot.addEventListener('pointermove', (e) => {
      const box = this.plot.getBoundingClientRect();
      this.hover = Math.min(1, Math.max(0, (((e.clientX - box.left) / box.width) * W - L) / (W - L - R)));
      this.draw(this.series, this.day, this.label);
    });
    this.plot.addEventListener('pointerleave', () => {
      this.hover = null;
      this.draw(this.series, this.day, this.label);
    });
  }

  draw(series: Series[], day: number, label: Label) {
    this.series = series;
    this.day = day;
    this.label = label;
    const length = Math.max(0, ...series.map((s) => s.values.length));
    this.plot.replaceChildren();
    this.tip.hidden = true;
    if (length < 2) {
      const note = svg('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle' });
      note.textContent = 'Run the machine to see a chart';
      this.plot.append(note);
      return;
    }
    // Parts that were added later have shorter histories. All of them end now.
    const first = day - length + 1;
    let lo = 0, hi = 0;
    for (const s of series) for (const v of s.values) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (hi === lo) hi = lo + 1;
    hi += (hi - lo) * 0.05;
    const x = (d: number) => L + ((d - first) / (length - 1)) * (W - L - R);
    const y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - T - B);
    const text = (value: string, at: Record<string, string | number>) => {
      const t = svg('text', at);
      t.textContent = value;
      this.plot.append(t);
    };
    for (const v of ticks(lo, hi)) {
      this.plot.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }));
      text(format(v), { x: L - 6, y: y(v) + 3.5, 'text-anchor': 'end' });
    }
    text(`${label.name} ${first}`, { x: L, y: H - 5 });
    text(`${label.name} ${day}`, { x: W - R, y: H - 5, 'text-anchor': 'end' });
    for (const s of series) {
      const start = day - s.values.length + 1;
      if (s.values.length) this.plot.append(svg('path', { class: 'line', stroke: s.color, d: 'M' + thin(s.values, 240).map(([i, v]) => `${x(start + i).toFixed(1)} ${y(v).toFixed(1)}`).join('L') }));
    }
    if (this.hover === null) return;
    const at = first + Math.round(this.hover * (length - 1));
    this.plot.append(svg('line', { x1: x(at), x2: x(at), y1: T, y2: H - B, class: 'cross' }));
    const rows = series.map((s) => {
      const v = s.values[s.values.length - 1 - (day - at)];
      if (v !== undefined) this.plot.append(svg('circle', { cx: x(at), cy: y(v), r: 4, fill: s.color, class: 'dot' }));
      return h('div', {}, h('i', { style: `background:${s.color}` }), h('b', {}, format(v ?? null)), h('span', {}, s.name));
    });
    const time = label.time(at);
    this.tip.replaceChildren(h('div', { class: 'tip-day' }, `${label.title} ${at}`, time && ` · ${time}`), ...rows);
    this.tip.hidden = false;
    this.tip.classList.toggle('left', x(at) > W / 2);
  }
}
