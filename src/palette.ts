// The menu for adding a part, with a search box, and the menu for a part or wire.
import { h, icon } from './dom';
import type { Def } from './graph';
import { KINDS } from './kinds';
import type { Kind } from './kinds';

/** Something that can be placed: a part, a port, or a custom node. */
export interface Item { id: string; kind: Kind; def?: Def; name: string; what: string; keywords: string; color: string }
export const itemOf = (kind: Kind, def?: Def): Item => ({
  id: def?.id ?? kind, kind, def, name: def?.graph.name ?? KINDS[kind].name, what: def ? def.graph.what || 'Custom node' : KINDS[kind].what,
  keywords: def ? `custom ${def.graph.what ?? ''}` : KINDS[kind].keywords, color: def?.graph.color ?? KINDS[kind].color,
});

let close: (() => void) | null = null;
export const closeMenu = () => close?.();

function open(menu: HTMLElement, x: number, y: number, done?: () => void) {
  closeMenu();
  const before = document.activeElement as HTMLElement | null;
  document.body.append(menu);
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`;
  const outside = (e: Event) => { if (!menu.contains(e.target as Node)) closeMenu(); };
  addEventListener('pointerdown', outside, true);
  addEventListener('blur', closeMenu);
  close = () => {
    close = null;
    removeEventListener('pointerdown', outside, true);
    removeEventListener('blur', closeMenu);
    menu.remove();
    before?.focus?.({ preventScroll: true });
    done?.();
  };
}

export function openPalette(x: number, y: number, { items, title = 'Add a part', pick, done }: { items: Item[]; title?: string; pick: (item: Item) => void; done?: () => void }) {
  let shown: Item[] = [], at = 0;
  const list = h('div', { class: 'menu-list', role: 'listbox', id: 'palette-list' });
  const search = h('input', { type: 'text', placeholder: 'Search', 'aria-label': 'Search parts', class: 'menu-search', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-list', autocomplete: 'off', spellcheck: 'false' });
  const choose = (k: Item) => {
    closeMenu();
    pick(k);
  };
  const mark = () => [...list.children].forEach((e, i) => {
    e.setAttribute('aria-selected', String(i === at));
    if (i === at) search.setAttribute('aria-activedescendant', e.id);
  });
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    shown = items.filter((k) => `${k.name} ${k.keywords}`.toLowerCase().includes(q));
    shown.sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
    at = 0;
    list.replaceChildren(...shown.map((k, i) =>
      h('div', { class: 'menu-item', role: 'option', id: `palette-${k.id}`, onclick: () => choose(k), onpointermove: () => { if (at !== i) { at = i; mark(); } } }, icon(k.kind, k.color), h('span', {}, h('b', {}, k.name), h('small', {}, k.what)))));
    if (!shown.length) list.append(h('p', { class: 'menu-none' }, items.length ? 'No part has this name.' : 'Nothing fits this pin.'));
    mark();
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'Enter') {
      const item = shown[at];
      if (item) choose(item);
    }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length);
      mark();
    }
  });
  draw();
  open(h('div', { class: 'menu palette' }, h('div', { class: 'menu-title' }, title), search, list), x, y, done);
  search.focus({ preventScroll: true });
}

export type Action = [label: string, keys: string, run: () => void, color?: string];
export function openActions(x: number, y: number, title: string, actions: Action[]) {
  const items = actions.map(([label, keys, run, color]) => h('button', { class: 'menu-item action', role: 'menuitem', onclick: () => { closeMenu(); run(); } }, color && h('i', { class: 'swatch', style: `background:${color}` }), h('span', {}, label), h('kbd', {}, keys)));
  const menu = h('div', { class: 'menu', role: 'menu' }, h('div', { class: 'menu-title' }, title), ...items);
  menu.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') closeMenu();
    if (e.key === 'ArrowDown') items[(i + 1) % items.length]!.focus();
    if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]!.focus();
  });
  open(menu, x, y);
  items[0]?.focus({ preventScroll: true });
}
