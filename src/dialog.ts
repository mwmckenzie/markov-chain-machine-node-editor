// Windows that ask something, and the list of saved machines.
import { h } from './dom';

function show(title: string, body: (HTMLElement | string)[], buttons: HTMLElement[]) {
  const dialog = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...body, h('div', { class: 'dialog-buttons' }, ...buttons));
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}

/** Asks a question. Gives the chosen answer, or null when it was closed. */
export function ask<T extends string>(title: string, text: string, answers: [T, string][]): Promise<T | null> {
  return new Promise((done) => {
    let answer: T | null = null;
    const dialog = show(title, [h('p', {}, text)], [
      ...answers.map(([id, label], i) => h('button', { class: i ? '' : 'main', onclick: () => { answer = id; dialog.close(); } }, label)),
      h('button', { onclick: () => dialog.close() }, 'Cancel'),
    ]);
    dialog.addEventListener('close', () => done(answer));
  });
}

export function askName(title: string, value: string, button = 'Save'): Promise<string | null> {
  return new Promise((done) => {
    let answer: string | null = null;
    const input = h('input', { type: 'text', value, maxlength: 80, 'aria-label': 'Name', autocomplete: 'off', spellcheck: 'false' });
    const ok = () => {
      if (!input.value.trim()) return input.focus();
      answer = input.value.trim();
      dialog.close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    const dialog = show(title, [input], [h('button', { class: 'main', onclick: ok }, button), h('button', { onclick: () => dialog.close() }, 'Cancel')]);
    dialog.addEventListener('close', () => done(answer));
    input.select();
  });
}

export interface Entry { id: string; name: string; about: string; actions: [label: string, run: () => void | Promise<void>][] }
/** A list of saved things. The first action belongs to the name itself, and closes the list. */
export function openList(title: string, entries: () => Entry[], none: string) {
  const list = h('div', { class: 'entries' });
  const draw = () => {
    const all = entries();
    list.replaceChildren(...all.map(({ name, about, actions: [first, ...rest] }) => h('div', { class: 'entry' },
      h('button', { class: 'entry-open', onclick: () => { dialog.close(); void first![1](); } }, h('b', {}, name), h('small', {}, about)),
      ...rest.map(([label, run]) => h('button', { onclick: async () => { await run(); draw(); } }, label)))));
    if (!all.length) list.append(h('p', {}, none));
  };
  const dialog = show(title, [list], [h('button', { onclick: () => dialog.close() }, 'Close')]);
  draw();
}
