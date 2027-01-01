// What one round of the engine is called, and how much time it stands for. This only changes labels. The engine counts rounds.
export type Unit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'year';
export interface Tick {
  /** only a word that was typed in. Without it, the name is worked out: the unit, or tick */
  name?: string;
  /** left out when a tick stands for no time */
  time?: { amount: number; unit: Unit };
}

/** in milliseconds, and how each unit is written after a number */
const UNITS: Record<Unit, { ms: number; one: string; many: string }> = {
  second: { ms: 1000, one: 's', many: 's' }, minute: { ms: 60_000, one: 'min', many: 'min' }, hour: { ms: 3_600_000, one: 'h', many: 'h' },
  day: { ms: 86_400_000, one: 'day', many: 'days' }, week: { ms: 604_800_000, one: 'week', many: 'weeks' }, year: { ms: 31_536_000_000, one: 'year', many: 'years' },
};
export const UNIT_NAMES = Object.keys(UNITS) as Unit[];
export const NAME_LENGTH = 20, MAX_AMOUNT = 1e6;

const big = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 });
/** Such as "1 day 7 h 40 min": at most three units, without the ones that are 0. Weeks are only used for ticks that are counted in weeks. */
function duration(ticks: number, { amount, unit }: NonNullable<Tick['time']>): string {
  const write = (n: number, u: Unit) => `${big.format(n)} ${n === 1 ? UNITS[u].one : UNITS[u].many}`;
  const exact = ticks * amount * UNITS[unit].ms;
  if (!exact) return write(0, unit);
  if (exact < 1) return `${Number((exact / 1000).toPrecision(3))} s`;
  const out: string[] = [];
  let left = Math.round(exact);
  for (const u of [...UNIT_NAMES].reverse()) {
    if (u === 'week' && unit !== 'week') continue;
    const n = u === 'second' ? left / 1000 : Math.floor(left / UNITS[u].ms);
    left = Math.max(0, left - n * UNITS[u].ms);
    if (n) out.push(write(n, u));
  }
  return out.slice(0, 3).join(' ');
}

export interface Label {
  /** in a sentence: tick, day, or the word that was typed in */
  name: string;
  /** at the start of a label: Tick, Day, or the word exactly as it was typed in */
  title: string;
  /** the time that so many ticks take, or nothing when it is not shown: there is no time, or the name already says it */
  time(ticks: number): string | null;
}
/** Every label comes from here, so that they can't disagree. */
export function labelOf({ tick }: { tick?: Tick }): Label {
  const time = tick?.time, unit = time?.amount === 1 ? time.unit : null, name = tick?.name ?? unit ?? 'tick';
  const plain = !time || name.toLowerCase() === unit;
  return { name, title: tick?.name ?? name[0]!.toUpperCase() + name.slice(1), time: (ticks) => (plain ? null : duration(ticks, time)) };
}

/** Changes the name or the time. Nothing is kept for a plain tick, so that it is the same as in a machine from before. */
export function setTick(g: { tick?: Tick }, change: Tick) {
  const { name, time } = { ...g.tick, ...change };
  if (name || time) g.tick = { ...(name ? { name } : {}), ...(time ? { time: { amount: time.amount, unit: time.unit } } : {}) };
  else delete g.tick;
}
export const cleanName = (text: string) => [...text.trim()].slice(0, NAME_LENGTH).join('').trim();
export const validAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Keeps only what fits the rules, because a file can hold anything. */
export function readTick(data: any): Tick | undefined {
  const out: { tick?: Tick } = {}, time = data?.time;
  setTick(out, {
    name: typeof data?.name === 'string' ? cleanName(data.name) : undefined,
    time: validAmount(time?.amount) && UNIT_NAMES.includes(time.unit) ? { amount: Math.min(MAX_AMOUNT, time.amount), unit: time.unit } : undefined,
  });
  return out.tick;
}
