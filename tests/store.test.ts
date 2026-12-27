import { beforeEach, describe, expect, test, vi } from 'vitest';
import { epidemic } from '../src/example';
import { emptyGraph, tidy } from '../src/graph';
import * as store from '../src/store';

let kept: Map<string, string>, full = false;
beforeEach(() => {
  kept = new Map();
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('no room');
      kept.set(k, v);
    },
  });
});

describe('what the browser keeps', () => {
  test('machines are saved, replaced, sorted and deleted', () => {
    store.saveMachine({ id: 'a', updated: 1, graph: epidemic() });
    store.saveMachine({ id: 'b', updated: 2, graph: emptyGraph('Second') });
    expect(store.machines().map((m) => m.graph.name)).toEqual(['Second', 'Small epidemic']);
    store.saveMachine({ id: 'a', updated: 3, graph: emptyGraph('Renamed') });
    expect(store.machines().map((m) => m.graph.name)).toEqual(['Renamed', 'Second']);
    store.deleteMachine('a');
    expect(store.machines().map((m) => m.id)).toEqual(['b']);
  });
  test('the draft comes back as it was', () => {
    const graph = tidy(epidemic());
    store.saveDraft([{ type: 'machine', id: null, graph }, { type: 'node', id: 'n', graph: { ...emptyGraph('Node'), shown: [] } }], 1);
    expect(store.draft()).toEqual({ active: 1, tabs: [{ type: 'machine', id: null, graph }, { type: 'node', id: 'n', graph: { ...emptyGraph('Node'), shown: [] } }] });
  });
  test('one damaged entry doesn’t take the others with it', () => {
    kept.set('markov-machines', JSON.stringify([null, { id: 'x', graph: { nodes: 5 } }, { id: 'ok', updated: 1, graph: emptyGraph('Fine') }]));
    expect(store.machines().map((m) => m.id)).toEqual(['ok']);
    kept.set('markov-machines', 'not json');
    kept.set('markov-draft', '{"tabs":[{},7]}');
    expect([store.machines(), store.draft().tabs]).toEqual([[], []]);
  });
  test('says so when there is no room', () => {
    full = true;
    expect(store.saveMachine({ id: 'a', updated: 1, graph: emptyGraph() })).toBe(false);
  });
});
