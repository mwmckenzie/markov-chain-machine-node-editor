// Frames: titled boxes behind the parts. They only help to read a drawing, and the engine never looks at them.
export interface Box { x: number; y: number; w: number; h: number }
export interface Frame extends Box { id: string; name: string; color: string }

/** None of them is the color of a wire type, because those already have a meaning. */
export const FRAME_COLORS: Record<string, string> = {
  indigo: '#6672cf', teal: '#2c9490', moss: '#708a35', rust: '#bd6238', crimson: '#b5475f', plum: '#9159ab', sand: '#93774f', slate: '#627389',
};
/** The title bar takes up this much at the top of a frame. From far away it grows upwards, out of the frame. */
export const TITLE = 32;
export const MIN_W = 160, MIN_H = 96;
const GRID = 16, PAD = 24, FAR = 1e6;

export const makeFrame = (box: Box, name = 'Frame', color = 'indigo'): Frame => ({ id: Math.random().toString(36).slice(2, 10), name, x: box.x, y: box.y, w: box.w, h: box.h, color });

/** Whether a box lies completely inside another one. */
export const holds = (outer: Box, inner: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;

/** The frame that fits around some boxes, on the grid, with room for its title. */
export function around(boxes: Box[]): Box {
  const down = (v: number) => Math.floor(v / GRID) * GRID, up = (v: number) => Math.ceil(v / GRID) * GRID;
  const x = down(Math.min(...boxes.map((b) => b.x)) - PAD), y = down(Math.min(...boxes.map((b) => b.y)) - PAD - TITLE);
  return { x, y, w: Math.max(MIN_W, up(Math.max(...boxes.map((b) => b.x + b.w)) + PAD) - x), h: Math.max(MIN_H, up(Math.max(...boxes.map((b) => b.y + b.h)) + PAD) - y) };
}

interface Framed { frames?: Frame[] }
export function addFrames(g: Framed, frames: Frame[]) {
  if (frames.length) g.frames = [...(g.frames ?? []), ...frames];
}
/** Without frames, a graph has no list of them either. That keeps it the same as one from before there were frames. */
export function removeFrames(g: Framed, ids: ReadonlySet<string>) {
  const left = (g.frames ?? []).filter((f) => !ids.has(f.id));
  if (left.length) g.frames = left;
  else delete g.frames;
}

/** Keeps only what fits the rules, because a file can hold anything. */
export function readFrames(data: unknown): Frame[] {
  const num = (v: unknown, or: number) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
  const out: Frame[] = [];
  for (const d of Array.isArray(data) ? data : []) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
    const size = (v: unknown, or: number, min: number) => Math.min(FAR, Math.max(min, num(v, or)));
    const f = makeFrame(
      { x: num(d.x, 0), y: num(d.y, 0), w: size(d.w, 320, MIN_W), h: size(d.h, 192, MIN_H) },
      typeof d.name === 'string' && d.name.trim() ? d.name.slice(0, 80) : undefined,
      typeof d.color === 'string' && Object.hasOwn(FRAME_COLORS, d.color) ? d.color : undefined);
    if (typeof d.id === 'string' && d.id) f.id = d.id.slice(0, 80);
    if (!out.some((o) => o.id === f.id)) out.push(f);
  }
  return out;
}
