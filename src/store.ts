// Everything that is kept in this browser: saved machines, custom nodes, and the open tabs with all edits.
import { readDef, readGraph, tidy } from './graph';
import type { Def, Graph } from './graph';

export interface SavedMachine { id: string; updated: number; graph: Graph }
export interface Draft { type: 'machine' | 'node'; id: string | null; graph: Graph }

const MACHINES = 'markov-machines', NODES = 'markov-nodes', DRAFT = 'markov-draft', OLD = 'markov-node-editor';

function read(key: string): any {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
/** False when the browser has no room, or doesn't allow it. */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
const list = <T>(key: string, one: (d: any) => T | null): T[] => {
  const data = read(key);
  return (Array.isArray(data) ? data : []).flatMap((d) => {
    try {
      return one(d) ?? [];
    } catch {
      return []; // one damaged entry doesn't take the others with it
    }
  });
};

export const machines = () => list<SavedMachine>(MACHINES, (d) => (typeof d?.id === 'string' ? { id: d.id, updated: Number(d.updated) || 0, graph: readGraph(d.graph) } : null)).sort((a, b) => b.updated - a.updated);
export const nodes = () => list<Def>(NODES, (d) => readDef(d)).sort((a, b) => a.graph.name.localeCompare(b.graph.name));

// Lists are read again before each change, because another tab may have changed them.
function put(key: string, entry: { id: string; updated: number; graph: Graph }) {
  const data = read(key), all: any[] = Array.isArray(data) ? data : [];
  return write(key, [...all.filter((d) => d?.id !== entry.id), { ...entry, graph: tidy(entry.graph) }]);
}
function drop(key: string, id: string) {
  const data = read(key);
  return write(key, (Array.isArray(data) ? data : []).filter((d) => d?.id !== id));
}
export const saveMachine = (m: SavedMachine) => put(MACHINES, m);
export const deleteMachine = (id: string) => drop(MACHINES, id);
export const saveNode = (d: Def) => put(NODES, d);
export const deleteNode = (id: string) => drop(NODES, id);

export const saveDraft = (tabs: Draft[], active: number) => write(DRAFT, { active, tabs });
export function draft(): { tabs: Draft[]; active: number } {
  const data = read(DRAFT), old = data ? null : read(OLD), tabs: Draft[] = [];
  for (const t of Array.isArray(data?.tabs) ? data.tabs : old ? [{ type: 'machine', id: null, graph: old }] : []) {
    try {
      const type = t.type === 'node' ? 'node' : 'machine';
      tabs.push({ type, id: typeof t.id === 'string' ? t.id : null, graph: readGraph(t.graph, type === 'node') });
    } catch { /* leave out a damaged tab */ }
  }
  return { tabs, active: Number(data?.active) || 0 };
}
