import '@fontsource-variable/roboto';
import './styles.css';
import { Details, download } from './details';
import { ask, askName, openList } from './dialog';
import { Doc } from './doc';
import { format, h, icon, numberBox } from './dom';
import { Editor } from './editor';
import { EXAMPLES } from './examples';
import { UNTITLED, emptyGraph, fromFile, issuesOf, machineFile, nodeFile, splitterFlows, tidy, surfaceOf, uid, updateDefs, uses } from './graph';
import type { Def, Graph } from './graph';
import { KINDS, PARTS } from './kinds';
import { Machine, dice } from './machine';
import { closeMenu, itemOf, openActions } from './palette';
import type { Action, Item } from './palette';
import * as store from './store';
import { labelOf } from './tick';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const settings = { rate: 5, days: 1, stop: 0, seed: 1, repeat: false };
const random = () => (settings.repeat ? dice(settings.seed) : Math.random);

// Tabs: the machine comes first, and then the custom nodes that are being edited.

interface Tab {
  type: 'machine' | 'node';
  /** where it is saved. A machine that was never saved has none. */
  id: string | null;
  doc: Doc;
  machine: Machine;
  /** the graph as it was saved, to know whether something changed */
  saved: string;
  place?: { pan: { x: number; y: number }; zoom: number };
}
const text = (g: Graph) => JSON.stringify(tidy(g));
const blank = (g: Graph) => !g.nodes.length && !g.frames?.length;
const changed = (t: Tab) => text(t.doc.graph) !== t.saved && (!blank(t.doc.graph) || t.saved !== '');

function makeTab(type: Tab['type'], id: string | null, graph: Graph, saved = ''): Tab {
  const machine = new Machine(graph);
  const doc = new Doc((edited) => {
    if (edited) {
      machine.build(doc.graph, doc.typing);
      autosave();
    }
    if (active.doc !== doc) return;
    editor.sync();
    details.sync();
    status();
  }, graph);
  return { type, id, doc, machine, saved };
}

const library = new Map(store.nodes().map((d) => [d.id, d]));
const latest = (id: string) => library.get(id);
const restored = store.draft();
let tabs: Tab[] = restored.tabs.map(({ type, id, graph }) => {
  updateDefs(graph, latest);
  const saved = type === 'node' ? library.get(id ?? '')?.graph : store.machines().find((m) => m.id === id)?.graph;
  return makeTab(type, type === 'node' ? id ?? uid() : saved ? id : null, graph, saved ? text(saved) : '');
});
if (tabs[0]?.type !== 'machine') tabs.unshift(makeTab('machine', null, emptyGraph()));
tabs = tabs.filter((t, i) => !i || t.type === 'node');
let active: Tab = tabs[restored.active] ?? tabs[0]!;

const editor = new Editor($('canvas'), active.doc, active.machine);
const details = new Details($('details'), active.doc, active.machine);

let autosaveTimer = 0, full = false;
function autosaveNow() {
  clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  const ok = store.saveDraft(tabs.map((t) => ({ type: t.type, id: t.id, graph: tidy(t.doc.graph) })), tabs.indexOf(active));
  if (!ok && !full) toast('This browser can’t store your work. Export it to a file to keep it.');
  full = !ok;
}
function autosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(autosaveNow, 250);
}
addEventListener('pagehide', () => { if (autosaveTimer) autosaveNow(); });

function show(tab: Tab, fit = false) {
  play(false);
  closeMenu();
  const from = active;
  active = tab;
  editor.building = tab.type === 'node';
  const left = editor.use(tab.doc, tab.machine, fit ? undefined : tab.place);
  if (from !== tab) from.place = left;
  details.use(tab.doc, tab.machine, tab.type === 'node');
  $('builder').hidden = tab.type !== 'node';
  drawParts();
  status();
  autosave();
}
function drawTabs() {
  $('tabs').replaceChildren(...tabs.map((t) => {
    const g = t.doc.graph, on = t === active;
    return h('div', { class: `tab${on ? ' active' : ''}`, style: t.type === 'node' ? `--tab:${g.color ?? KINDS.custom.color}` : '' },
      h('button', { class: 'tab-name', 'aria-current': on ? 'page' : undefined, title: on ? 'Double-click to rename' : g.name, onclick: () => { if (active !== t) show(t); }, ondblclick: rename },
        t.type === 'node' && icon('custom', g.color) as unknown as HTMLElement, h('span', {}, g.name), changed(t) && '•'),
      t.type === 'node' && h('button', { class: 'tab-close', 'aria-label': `Close ${g.name}`, onclick: () => void closeTab(t) }, '×'));
  }), h('span', { id: 'saved' }, full ? 'Not stored: this browser has no room' : !changed(active) ? (active.saved ? 'Saved' : '') : active.saved ? 'Unsaved changes (kept as a draft)' : 'Draft, kept in this browser'));
}
function rename() {
  active.doc.select([]);
  details.rename();
}

// Machines

/** Asks what to do with changes that were not saved. False when the user wants to stay. */
async function leave(t: Tab): Promise<boolean> {
  if (!changed(t)) return true;
  const answer = await ask('Save your changes?', `“${t.doc.graph.name}” has changes that are not saved.`, [['save', 'Save'], ['drop', 'Don’t save']]);
  if (answer === 'save') return t.type === 'node' ? saveNode(t) : saveMachine();
  return answer === 'drop';
}
async function openMachine(id: string | null, graph: Graph, saved = false) {
  if (!(await leave(tabs[0]!))) return;
  updateDefs(graph, latest);
  tabs[0] = makeTab('machine', id, graph, saved ? text(graph) : '');
  tabs[0].machine.reset(graph, random());
  show(tabs[0], true);
}
async function saveMachine(copy = false): Promise<boolean> {
  const t = tabs[0]!, g = t.doc.graph;
  if (copy || g.name === UNTITLED) {
    const name = await askName(copy ? 'Save a copy as' : 'Name this machine', copy ? `${g.name} copy` : '');
    if (!name) return false;
    t.doc.edit((g) => { g.name = name; });
  }
  const id = (!copy && t.id) || uid();
  if (!store.saveMachine({ id, updated: Date.now(), graph: t.doc.graph })) {
    toast('This browser has no room left. Delete something, or export the machine to a file.');
    return false;
  }
  t.id = id;
  t.saved = text(t.doc.graph);
  autosaveNow();
  status();
  toast(`Saved “${t.doc.graph.name}” in this browser.`);
  return true;
}
const when = (t: number) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
function openSaved() {
  openList('Open a machine', () => store.machines().map((m) => ({
    id: m.id, name: m.graph.name, about: `${count(m.graph.nodes.length, 'part')}, saved ${when(m.updated)}`,
    actions: [
      ['Open', () => openMachine(m.id, m.graph, true)],
      ['Rename', async () => {
        const name = await askName('Rename machine', m.graph.name, 'Rename');
        if (!name) return;
        store.saveMachine({ ...m, graph: { ...m.graph, name } });
        const t = tabs[0]!;
        if (t.id !== m.id) return;
        const same = !changed(t);
        t.doc.edit((g) => { g.name = name; });
        t.saved = same ? text(t.doc.graph) : text({ ...m.graph, name });
        status();
      }],
      ['Export', () => download(`${fileName(m.graph.name)}.machine.json`, machineFile(m.graph), 'application/json')],
      ['Delete', async () => {
        if (!(await ask('Delete machine?', `“${m.graph.name}” will be deleted from this browser.`, [['yes', 'Delete']]))) return;
        store.deleteMachine(m.id);
        const t = tabs[0]!;
        if (t.id === m.id) Object.assign(t, { id: null, saved: '' });
        autosave();
        status();
      }],
    ],
  })), 'You have not saved a machine yet.');
}
const fileName = (name: string) => name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'markov';

// Custom nodes

function openNode(id: string) {
  const open = tabs.find((t) => t.type === 'node' && t.id === id);
  if (open) return show(open);
  // A node from an imported machine may only exist inside that machine.
  const find = (g: Graph): Def | undefined => g.defs.find((d) => d.id === id) ?? g.defs.map((d) => find(d.graph)).find(Boolean);
  const def = library.get(id) ?? find(active.doc.graph);
  if (!def) return;
  const graph = structuredClone(def.graph);
  updateDefs(graph, latest, [id]);
  const tab = makeTab('node', id, graph, library.has(id) ? text(graph) : '');
  tabs.push(tab);
  show(tab, true);
}
async function newNode() {
  const name = await askName('Name the new node', '', 'Create');
  if (!name) return;
  const tab = makeTab('node', uid(), emptyGraph(name));
  tabs.push(tab);
  show(tab, true);
}
/** Puts a custom node into the list, and updates it wherever it is used. */
function keepNode(def: Def): boolean {
  if (!store.saveNode(def)) {
    toast('This browser has no room left. Delete something, or export the node to a file.');
    return false;
  }
  library.set(def.id, def);
  for (const t of tabs) if (t.id !== def.id && uses(t.doc.graph, def.id)) t.doc.edit((g) => { updateDefs(g, latest, t.type === 'node' ? [t.id!] : []); });
  drawParts();
  return true;
}
function saveNode(t: Tab): boolean {
  const g = t.doc.graph;
  if (!surfaceOf(g).length) {
    toast('Show something on the node first: click the eye next to a value or socket, or add an input or output.');
    return false;
  }
  if (!keepNode({ id: t.id!, updated: Date.now(), graph: structuredClone(tidy(g)) })) return false;
  t.saved = text(g);
  autosaveNow();
  status();
  toast(`Saved “${g.name}”. You find it under My nodes.`);
  return true;
}
async function closeTab(t: Tab) {
  if (!(await leave(t))) return;
  const i = tabs.indexOf(t);
  if (i < 0) return;
  tabs.splice(i, 1);
  if (active === t) show(tabs[Math.min(i, tabs.length - 1)]!);
  else drawTabs();
  autosave();
}
async function deleteNode(def: Def) {
  if (!(await ask('Delete node?', `“${def.graph.name}” will be removed from My nodes. Machines that use it keep their own copy.`, [['yes', 'Delete']]))) return;
  store.deleteNode(def.id);
  library.delete(def.id);
  const open = tabs.find((t) => t.type === 'node' && t.id === def.id);
  if (open) open.saved = '';
  drawParts();
  status();
}

async function importFile(file: File) {
  try {
    const found = fromFile(await file.text());
    if ('machine' in found) return await openMachine(null, found.machine);
    const { node } = found, mine = library.get(node.id);
    if (mine && text(mine.graph) !== text(node.graph)) {
      const answer = await ask('Replace the node?', `You already have a version of this node, called “${mine.graph.name}”.`, [['replace', 'Replace'], ['both', 'Keep both']]);
      if (!answer) return;
      if (answer === 'both') {
        node.id = uid();
        node.graph.name += ' (imported)';
      }
    }
    if (keepNode({ ...node, updated: Date.now() })) toast(`Imported “${node.graph.name}”. You find it under My nodes.`);
  } catch (error) {
    toast(error instanceof SyntaxError ? 'This file can’t be read.' : (error as Error).message);
  }
}
function exportTab() {
  const g = active.doc.graph;
  if (blank(g)) return toast('There is nothing to export yet.');
  if (active.type === 'node') download(`${fileName(g.name)}.node.json`, nodeFile({ id: active.id!, updated: Date.now(), graph: g }), 'application/json');
  else download(`${fileName(g.name)}.machine.json`, machineFile(g), 'application/json');
}
const save = () => (active.type === 'node' ? saveNode(active) : saveMachine());

// What can be placed

const fits = (def: Def) => active.type === 'machine' || (def.id !== active.id && !uses(def.graph, active.id!));
const items = (): Item[] => [
  ...PARTS.map((k) => itemOf(k)),
  ...(active.type === 'node' ? [itemOf('input'), itemOf('output')] : []),
  ...[...library.values()].filter(fits).map((d) => itemOf('custom', d)),
];
editor.items = items;
editor.allows = (item) => {
  if (!item.def || fits(item.def)) return true;
  toast('A node can’t contain itself.');
  return false;
};

/** One entry of the list at the left: click it, or drag it to its place. */
function partButton(item: Item) {
  const button = h('button', { class: 'part', title: item.what, style: `--kind:${item.color}` }, icon(item.kind, item.color) as unknown as HTMLElement, h('span', {}, item.name));
  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | null = null;
    button.setPointerCapture(e.pointerId);
    const move = (e: PointerEvent) => {
      if (!ghost && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      ghost ??= document.body.appendChild(Object.assign(button.cloneNode(true) as HTMLElement, { className: 'part ghost' }));
      ghost.style.left = `${e.clientX + 6}px`;
      ghost.style.top = `${e.clientY + 6}px`;
    };
    const end = (e: PointerEvent) => {
      button.removeEventListener('pointermove', move);
      button.removeEventListener('pointerup', end);
      button.removeEventListener('pointercancel', end);
      if (!ghost) return;
      ghost.remove();
      dragged = true;
      setTimeout(() => { dragged = false; button.blur(); });
      const box = $('canvas').getBoundingClientRect();
      if (e.type === 'pointerup' && e.clientX > box.left && e.clientX < box.right && e.clientY > box.top && e.clientY < box.bottom) editor.add(item, { x: e.clientX, y: e.clientY });
    };
    button.addEventListener('pointermove', move);
    button.addEventListener('pointerup', end);
    button.addEventListener('pointercancel', end);
  });
  button.addEventListener('click', () => { if (!dragged) editor.add(item); });
  return button;
}
let dragged = false;
function drawParts() {
  $('parts').replaceChildren(...PARTS.map((k) => partButton(itemOf(k))));
  const inNode = active.type === 'node';
  $('ports-title').hidden = $('ports').hidden = !inNode;
  $('ports').replaceChildren(partButton(itemOf('input')), partButton(itemOf('output')));
  $('customs').replaceChildren(...[...library.values()].sort((a, b) => a.graph.name.localeCompare(b.graph.name)).map((def) => {
    const button = partButton(itemOf('custom', def));
    button.title += '\nRight-click to edit, export or delete';
    button.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openActions(e.clientX, e.clientY, def.graph.name, [
        ['Edit', '', () => openNode(def.id)],
        ['Export…', '', () => download(`${fileName(def.graph.name)}.node.json`, nodeFile(def), 'application/json')],
        ['Delete…', '', () => void deleteNode(def)],
      ]);
    });
    return button;
  }));
  if (!library.size) $('customs').append(h('p', { class: 'empty-note' }, 'Build your own nodes from these parts.'));
}

// Running

let playing = false, last = 0, due = 0;
/** Runs one step, which can be several ticks. Returns false at the last one. */
function step(): boolean {
  const { machine } = active;
  for (let i = 0; i < settings.days; i++) {
    if (settings.stop && machine.day >= settings.stop) return false;
    machine.runDay();
  }
  return !settings.stop || machine.day < settings.stop;
}
function tick() {
  editor.tick();
  details.tick();
  numbers();
}
/** False, with an explanation, when the last tick was reached. */
function canRun() {
  if (!active.doc.graph.nodes.length) return false;
  if (!settings.stop || active.machine.day < settings.stop) return true;
  toast(`The machine stops at ${labelOf(active.doc.graph).name} ${settings.stop}. Reset it, or change “Stop at”.`);
  return false;
}
function play(on: boolean) {
  if (on && !canRun()) return;
  playing = on;
  document.body.classList.toggle('playing', on);
  $('play').setAttribute('aria-pressed', String(on));
  $('play-label').textContent = on ? 'Pause' : 'Play';
  if (!on) return;
  last = performance.now();
  due = 1;
  requestAnimationFrame(frame);
}
function frame(now: number) {
  if (!playing) return;
  due += ((now - last) / 1000) * settings.rate;
  last = now;
  const until = performance.now() + 20;
  let ran = false, more = true;
  while (due >= 1 && more && performance.now() < until) {
    due--;
    ran = true;
    more = step();
  }
  // If the machine is too big for this speed, it runs as fast as it can.
  due = Math.min(due, 1);
  if (ran) tick();
  if (more) requestAnimationFrame(frame);
  else play(false);
}
function once() {
  play(false);
  if (!canRun()) return;
  step();
  tick();
}
function reset() {
  play(false);
  active.machine.reset(active.doc.graph, random());
  editor.sync();
  details.sync();
  status();
}

function numbers() {
  const time = labelOf(active.doc.graph).time(active.machine.day);
  $('day').textContent = String(active.machine.day);
  $('elapsed').textContent = time;
  $('elapsed').hidden = time === null;
  $('things').textContent = format(active.machine.things());
}
/** Everything around the canvas that says what the open machine counts. */
function labels() {
  const { name, title, time } = labelOf(active.doc.graph), took = time(settings.days);
  $('tick-name').textContent = title;
  $('stop-label').textContent = `Stop at ${name}`;
  stopBox.setAttribute('aria-label', `Stop at ${name} (0 is never)`);
  $('reset').title = `Back to ${name} 0`;
  $('step').title = `Run ${settings.days === 1 ? `1 ${name}` : `${settings.days} at once`}${took === null ? '' : `, ${took}`} (.)`;
}
function status() {
  const g = active.doc.graph, flows = splitterFlows(g), open = g.nodes.filter((n) => issuesOf(g, n, flows).length);
  numbers();
  labels();
  $('count').textContent = `${count(g.nodes.length, 'part')}, ${count(g.wires.length, 'wire')}`;
  const issues = $<HTMLButtonElement>('issues');
  issues.hidden = !open.length;
  issues.textContent = `${open.length} unfinished`;
  $('empty').hidden = !blank(g);
  $('empty-example').hidden = active.type === 'node';
  $('empty-open').hidden = active.type === 'node' || !store.machines().length;
  $<HTMLButtonElement>('undo').disabled = !active.doc.canUndo;
  $<HTMLButtonElement>('redo').disabled = !active.doc.canRedo;
  document.title = `${g.name} – Markov Chain Machine Node Editor`;
  drawTabs();
}
let toastTimer = 0;
function toast(message: string) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { $('toast').hidden = true; }, 5000);
}

// Buttons

const click = (id: string, run: () => void) => $(id).addEventListener('click', run);
const newMachine = () => void openMachine(null, emptyGraph());
const example = () => void openMachine(null, EXAMPLES[0]!.open());
const examples = () => openList('Open an example', () => EXAMPLES.map((e) => ({ id: e.name, name: e.name, about: e.about, actions: [['Open', () => openMachine(null, e.open())]] })), '');
click('play', () => play(!playing));
click('step', once);
click('reset', reset);
click('undo', () => active.doc.undo());
click('redo', () => active.doc.redo());
click('fit', () => editor.fit(true));
click('zoom-in', () => editor.zoomBy(1.25));
click('zoom-out', () => editor.zoomBy(0.8));
click('add', () => editor.palette());
click('issues', () => {
  const g = active.doc.graph, flows = splitterFlows(g);
  active.doc.select(g.nodes.filter((n) => issuesOf(g, n, flows).length).map((n) => n.id));
  editor.fit();
});
click('save', () => void save());
click('save-node', () => void save());
click('open', openSaved);
click('empty-open', openSaved);
click('empty-example', example);
click('new-node', () => void newNode());
click('menu', () => {
  const box = $('menu').getBoundingClientRect(), inNode = active.type === 'node';
  openActions(box.left, box.bottom + 4, inNode ? 'Custom node' : 'Machine', [
    ['New machine', '', newMachine],
    ['Open…', 'Ctrl+O', openSaved],
    ['Save', 'Ctrl+S', () => void save()],
    ...(inNode ? [] : [['Save a copy…', '', () => void saveMachine(true)] as Action]),
    ['Rename', '', rename],
    [inNode ? 'Export this node' : 'Export this machine', '', exportTab],
    ['Import a machine or node…', '', () => $('file').click()],
    ['New custom node…', '', () => void newNode()],
    ['Examples…', '', examples],
    ['Guide', '', () => void window.open('guide.html', '_blank', 'noopener')],
  ]);
});
$<HTMLInputElement>('file').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement, file = input.files?.[0];
  input.value = '';
  if (file) void importFile(file);
});

const SPEEDS = [0.5, 1, 2, 5, 10, 30, 60];
const speed = $<HTMLInputElement>('speed');
speed.max = String(SPEEDS.length - 1);
const setSpeed = () => {
  settings.rate = SPEEDS[Number(speed.value)]!;
  $('speed-label').textContent = `${settings.rate} ${settings.rate === 1 ? 'step' : 'steps'}/s`;
  speed.setAttribute('aria-valuetext', `${settings.rate} steps a second`);
  document.body.style.setProperty('--flow', `${Math.max(0.35, 1.4 / Math.sqrt(settings.rate)).toFixed(2)}s`);
};
speed.addEventListener('input', setSpeed);
speed.value = '3';
setSpeed();

const setDays = (v: number) => {
  settings.days = Math.round(v);
  daysBox.sync();
  for (const b of document.querySelectorAll<HTMLElement>('[data-days]')) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === settings.days));
  labels();
};
const daysBox = numberBox(() => settings.days, setDays, 'At once', { min: 1, max: 1000 });
const stopBox = numberBox(() => settings.stop, (v) => { settings.stop = Math.round(v); }, 'Stop at', { min: 0, max: 1e6 });
$('days').append(daysBox);
$('stop').append(stopBox);
for (const b of document.querySelectorAll<HTMLElement>('[data-days]')) b.addEventListener('click', () => setDays(Number(b.dataset.days)));
setDays(1);
$('seed').append(numberBox(() => settings.seed, (v) => { settings.seed = Math.round(v); }, 'Number of the run', { min: 0, max: 2 ** 31 }));
$<HTMLInputElement>('repeat').addEventListener('change', (e) => {
  settings.repeat = (e.target as HTMLInputElement).checked;
  $('seed').hidden = !settings.repeat;
  toast(settings.repeat ? 'From the next reset, every run is the same.' : 'From the next reset, every run is different.');
});
editor.onZoom = (z) => { $('zoom').textContent = z === 1 ? 'Zoom 1:1' : `Zoom ${Math.round(z * 100)}%`; };
editor.onRename = () => details.rename();
editor.onOpen = details.onOpen = openNode;
details.onFrameColor = (color) => editor.colorFrames(color);

addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement, key = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (document.querySelector('dialog[open]')) return;
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };
  if (ctrl && key === 's') {
    return run(() => {
      if (target.closest('input, textarea')) target.blur(); // takes over what is being typed
      void save();
    });
  }
  if (target.closest('input:not([type=checkbox]):not([type=range]), select, textarea, .menu')) return;
  if (ctrl) {
    if (key === 'z') run(e.shiftKey ? active.doc.redo : active.doc.undo);
    else if (key === 'y') run(active.doc.redo);
    else if (key === 'c') editor.copy();
    else if (key === 'x') { editor.copy(); active.doc.deleteSelected(); }
    else if (key === 'v') editor.paste();
    else if (key === 'd') run(() => editor.duplicate());
    else if (key === 'a') run(() => active.doc.select(active.doc.graph.nodes.map((n) => n.id), null, active.doc.graph.frames?.map((f) => f.id)));
    else if (key === 'o') run(openSaved);
    return;
  }
  if (key === 'delete' || key === 'backspace') run(() => active.doc.deleteSelected());
  else if (key === 'escape') { closeMenu(); editor.cancel(); active.doc.select([]); }
  else if (key === 'c') run(() => editor.addFrame());
  else if (key === 'f') run(() => editor.fit());
  else if (key === 'home') run(() => editor.fit(true));
  else if (key === 'f2') run(() => details.rename());
  else if (key === '.') run(once);
  else if (key === ' ' && !target.closest('button')) run(() => play(!playing));
});

show(active, true);
