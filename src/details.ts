// The panel at the right: the settings of the selected part, and its history.
import { Chart, SERIES } from './chart';
import type { Series } from './chart';
import type { Doc } from './doc';
import { choice, equations, format, h, icon, numberBox, pinShape, textBox } from './dom';
import { FRAME_COLORS } from './frames';
import { colorOf, defOf, facesOf, issuesOf, orderSurface, pinsOf, repair, setSetting, settingOf, surfaceOf, toggleShown, wireInto } from './graph';
import type { Face, GNode } from './graph';
import { KINDS, PORT_TYPES, TYPES } from './kinds';
import type { WireType } from './kinds';
import { OPS } from './ops';
import type { Machine } from './machine';
import { MAX_AMOUNT, NAME_LENGTH, UNIT_NAMES, cleanName, labelOf, setTick, validAmount } from './tick';

export class Details {
  private signature = '';
  private boxes: { sync(): void }[] = [];
  private readonly chart = new Chart();
  private readonly legend = h('div', { class: 'legend' });
  private name: HTMLInputElement | null = null;
  /** boxes that show what a wire brings while one is plugged in */
  private fed: [node: string, pin: string, box: HTMLInputElement][] = [];

  constructor(private readonly root: HTMLElement, private doc: Doc, private machine: Machine) {}
  onOpen: (def: string) => void = () => {};
  onFrameColor: (color: string) => void = () => {};
  /** whether the open graph is a custom node */
  inNode = false;

  use(doc: Doc, machine: Machine, inNode: boolean) {
    this.doc = doc;
    this.machine = machine;
    this.inNode = inNode;
    this.signature = '';
    this.sync();
  }

  rename() {
    this.name?.focus();
    this.name?.select();
  }

  sync() {
    const n = this.doc.only, g = this.doc.graph;
    const issues = n ? issuesOf(g, n) : [];
    const signature = JSON.stringify([[...this.doc.selected], [...this.doc.frames], issues, n?.smooth.on, n?.op, n?.routes, n && [!!wireInto(g, n.id, 'chance'), !!wireInto(g, n.id, 'in')], n && [colorOf(g, n), pinsOf(g, n).map((p) => [p.label, p.type, !!wireInto(g, n.id, p.id)]), facesOf(g, n).map((f) => f.id), Object.keys(n.values ?? {})], this.inNode, !n && this.inNode && surfaceOf(g).map((f) => [f.id, f.used, f.pin?.type, f.setting?.value, f.name]), g.color]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.boxes = [];
      this.name = null;
      this.fed = [];
      this.root.replaceChildren(...(n ? this.one(n, issues) : this.doc.selected.size ? this.many() : this.doc.frames.size ? this.framed() : this.none()));
    }
    for (const b of this.boxes) b.sync();
    this.tick();
  }

  tick() {
    if (!this.doc.selected.size) return;
    for (const [node, pin, box] of this.fed) box.value = format(this.machine.brings(wireInto(this.doc.graph, node, pin)?.id));
    const { series, note } = this.series();
    this.chart.draw(series, this.machine.day, labelOf(this.doc.graph));
    this.legend.replaceChildren(...series.map((s) => h('div', {}, h('i', { style: `background:${s.color}` }), h('span', {}, s.name), h('b', {}, format(s.values.at(-1) ?? this.machine.shown(s.id))))));
    if (note) this.legend.append(h('p', {}, note));
  }

  /** Up to four parts fit in one chart, and only parts that share a scale. */
  private series(): { series: Series[]; note: string } {
    const all = [...this.doc.selected].map((id) => this.doc.node(id)!);
    const chance = (n: GNode) => n.kind === 'adjuster', fits = all.filter((n) => chance(n) === chance(all[0]!)), shown = fits.slice(0, 4);
    const note = shown.length < all.length ? (fits.length > 4 ? 'The chart shows the first four parts.' : 'Chances and counts need separate charts.') : '';
    return { note, series: shown.map((n, i) => ({ id: n.id, name: n.name, color: SERIES[i]!, values: this.machine.history(n.id) })) };
  }
  private history() {
    const save = () => {
      const { series } = this.series(), day = this.machine.day, length = Math.max(0, ...series.map((s) => s.values.length));
      const cell = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
      const label = labelOf(this.doc.graph), timed = label.time(0) !== null;
      const rows = Array.from({ length }, (_, i) => day - length + 1 + i).map((at, i) => [at, ...(timed ? [cell(label.time(at)!)] : []), ...series.map((s) => s.values[i - (length - s.values.length)] ?? '')].join());
      download('history.csv', [[/^\w+$/.test(label.title) ? label.title : cell(label.title), ...(timed ? ['Time'] : []), ...series.map((s) => cell(s.name))].join(), ...rows].join('\n'), 'text/csv');
    };
    return h('section', {}, h('h3', {}, 'History', h('button', { class: 'link', onclick: save }, 'Save as CSV')), this.chart.root, this.legend);
  }

  private one(n: GNode, issues: string[]): HTMLElement[] {
    const id = n.id, spec = KINDS[n.kind], now = () => this.doc.node(id) ?? n;
    const change = (fn: (n: GNode) => void) => this.doc.edit(() => fn(this.doc.node(id)!));
    const keep = <T extends { sync(): void }>(b: T) => (this.boxes.push(b), b);
    const field = (label: string, box: HTMLElement, hint?: string) => h('label', { class: 'field', title: hint }, h('span', {}, label), box);
    const number = (label: string, get: (n: GNode) => number, set: (n: GNode, v: number) => void, hint?: string, limits?: { min?: number; max?: number }) =>
      field(label, keep(numberBox(() => get(now()), (v) => change((n) => set(n, v)), label, limits)), hint);
    this.name = keep(textBox(() => now().name, (v) => change((n) => { n.name = v; }), 'Name'));
    const rows: HTMLElement[] = [field('Name', this.name)];
    if (n.kind === 'node') rows.push(field('Things at the start', keep(numberBox(() => now().value, (v) => this.doc.type(() => { this.doc.node(id)!.value = v; }), 'Things at the start', { min: 0 }))), h('p', { class: 'hint' }, 'A number you type goes into the node right away, and again at every reset.'));
    if (n.kind === 'source') rows.push(number('Value', (n) => n.value, (n, v) => { n.value = v; }), h('p', { class: 'hint' }, 'You can change this while the machine runs.'));
    if (n.port) {
      rows.push(field('Type', keep(choice(PORT_TYPES.map((t) => TYPES[t].name), () => PORT_TYPES.indexOf(now().port!), (v) => this.doc.edit((g) => {
        this.doc.node(id)!.port = PORT_TYPES[v]!;
        repair(g);
      }), 'What runs through this port'))));
      if (n.kind === 'input') rows.push(number('Test value', (n) => n.value, (n, v) => { n.value = v; }), h('p', { class: 'hint' }, 'The test value comes in while you try out this node. Outside, the wire counts.'));
      rows.push(h('p', { class: 'hint' }, 'To change the order, click an empty spot and drag the names in the panel “Node surface”.'));
    }
    if (n.kind === 'custom') {
      const def = defOf(this.doc.graph, n);
      if (def?.graph.what) rows.push(h('p', { class: 'hint' }, def.graph.what));
      for (const f of facesOf(this.doc.graph, n)) {
        if (!f.setting || f.used) continue;
        const box = keep(numberBox(() => settingOf(this.doc.graph, now(), f.id)?.value ?? 0, (v) => this.doc.type(() => setSetting(this.doc.node(id)!, f.id, v)), f.name, f.setting));
        box.disabled = !!wireInto(this.doc.graph, id, f.id);
        if (box.disabled) this.fed.push([id, f.id, box]);
        const own = n.values?.[f.id] !== undefined;
        rows.push(field(f.name, h('span', { class: 'setting-cell' }, own && !box.disabled && h('button', { class: 'link', title: `Back to ${f.setting.value}`, onclick: () => change((n) => { delete n.values![f.id]; }) }, 'Default'), box)));
      }
      rows.push(...pinsOf(this.doc.graph, n).map((p) => h('div', { class: 'type' }, pinShape(p.type, true) as unknown as HTMLElement, h('b', {}, p.dir === 'in' ? 'In' : 'Out'), h('span', {}, `${p.label} (${TYPES[p.type].name.toLowerCase()})`))));
      if (def) rows.push(h('button', { class: 'wide', onclick: () => this.onOpen(def.id) }, `Edit “${def.graph.name}”`), h('p', { class: 'hint' }, 'Changes inside count everywhere this node is used. The numbers above belong to this copy only.'));
    }
    if (n.kind === 'dual') rows.push(field('Result', keep(equations(() => now().op, (v) => change((n) => { n.op = v; })))), h('p', { class: 'hint' }, OPS[n.op]!.what));
    if (n.kind === 'splitter') {
      const name = (i: 0 | 1, label: string) => field(label, keep(textBox(() => now().routes[i], (v) => change((n) => { n.routes[i] = v; }), label)));
      const [a, b] = n.routes, adjusted = wireInto(this.doc.graph, id, 'chance');
      rows.push(
        name(0, 'Name of A'), name(1, 'Name of B'),
        adjusted ? field(`Chance of “${a}”`, h('span', { class: 'live' }, 'set by an adjuster')) : number(`Chance of “${a}”`, (n) => n.chance, (n, v) => { n.chance = v; }, undefined, { min: 0, max: 1 }),
        h('p', { class: 'hint' }, `Each thing rolls once. What doesn’t go to “${a}” goes to “${b}”. For more than two ways, put another splitter behind this one.`));
    }
    if (n.kind === 'adjuster') {
      const box = keep(numberBox(() => now().value, (v) => change((n) => { n.value = v; }), 'Signal'));
      box.disabled = !!wireInto(this.doc.graph, id, 'in');
      if (box.disabled) this.fed.push([id, 'in', box]);
      rows.push(field('Signal', box), h('p', { class: 'hint' }, box.disabled ? 'The wire sets the signal. Unplug it to type a number.' : 'This number counts while nothing is plugged in.'));
      const on = h('input', { type: 'checkbox' });
      on.checked = n.smooth.on;
      on.addEventListener('change', () => change((n) => { n.smooth.on = on.checked; }));
      rows.push(h('label', { class: 'field' }, h('span', {}, 'Follow slowly, within limits'), on));
      if (n.smooth.on) rows.push(
        number('Signal from', (n) => n.smooth.obs[0], (n, v) => { n.smooth.obs[0] = v; }, 'This signal gives the first chance'),
        number('Signal to', (n) => n.smooth.obs[1], (n, v) => { n.smooth.obs[1] = v; }, 'This signal gives the last chance'),
        number('Chance from', (n) => n.smooth.map[0], (n, v) => { n.smooth.map[0] = v; }),
        number('Chance to', (n) => n.smooth.map[1], (n, v) => { n.smooth.map[1] = v; }),
        number('Speed', (n) => n.smooth.freq, (n, v) => { n.smooth.freq = v; }, 'How fast it follows (frequency)', { min: 0.001, max: 10 }),
        number('Damping', (n) => n.smooth.damp, (n, v) => { n.smooth.damp = v; }, 'Below 1 it overshoots', { min: 0, max: 100 }),
        number('Response', (n) => n.smooth.response, (n, v) => { n.smooth.response = v; }, 'Above 0 it reacts at once'));
      else rows.push(h('p', { class: 'hint' }, 'The signal is used as the chance, as it is.'));
    }
    return [
      h('div', { class: 'details-head', style: `--kind:${colorOf(this.doc.graph, n)}` }, icon(n.kind, colorOf(this.doc.graph, n)) as unknown as HTMLElement, h('div', {}, h('b', {}, spec.name), h('small', {}, spec.what))),
      ...issues.map((i) => h('p', { class: 'issue-note' }, i)),
      h('section', {}, ...rows),
      this.history(),
    ];
  }
  private framed() {
    const ids = [...this.doc.frames], first = () => this.doc.frame(ids[0]!), one = ids.length === 1, rows: HTMLElement[] = [];
    const head = h('div', { class: 'details-head' }, h('div', {}, h('b', {}, one ? 'Frame' : `${ids.length} frames selected`), h('small', {}, 'A titled box behind a group of parts. The machine runs the same with and without it.')));
    if (one) {
      const name = textBox(() => first()?.name ?? '', (v) => this.doc.edit(() => { first()!.name = v; }), 'Name');
      this.boxes.push(name);
      this.name = name;
      rows.push(h('label', { class: 'field' }, h('span', {}, 'Name'), name));
    }
    const colors = Object.entries(FRAME_COLORS).map(([name, color]) => {
      const label = name[0]!.toUpperCase() + name.slice(1);
      return { name, button: h('button', { class: 'swatch', style: `background:${color}`, title: label, 'aria-label': label, onclick: () => this.onFrameColor(name) }) };
    });
    this.boxes.push({ sync: () => {
      head.style.setProperty('--kind', FRAME_COLORS[first()?.color ?? ''] ?? '#444');
      for (const { name, button } of colors) button.setAttribute('aria-pressed', String(ids.every((id) => this.doc.frame(id)?.color === name)));
    } });
    rows.push(h('div', { class: 'field' }, h('span', {}, 'Color'), h('span', { class: 'swatches', role: 'group', 'aria-label': 'Color' }, ...colors.map((c) => c.button))));
    return [head, h('section', {}, ...rows, h('p', { class: 'hint' }, 'Drag the title bar to move the frame, with everything that is completely inside it. Drag an edge or a corner to resize it. Delete removes the frame, and the parts stay.'))];
  }
  private many() {
    const frames = this.doc.frames.size;
    return [h('div', { class: 'details-head' }, h('div', {}, h('b', {}, `${this.doc.selected.size} parts${frames ? ` and ${frames} ${frames === 1 ? 'frame' : 'frames'}` : ''} selected`), h('small', {}, 'Their numbers over time, side by side.'))), this.history()];
  }
  /** What the custom node shows: a preview, and two lists to name and arrange it. */
  private surface() {
    const g = this.doc.graph, faces = surfaceOf(g), side = (f: Face) => (f.pin?.dir === 'out' ? 'out' : 'in');
    const list = (dir: 'in' | 'out') => {
      const box = h('div', { class: 'faces', 'data-side': dir });
      const commit = () => {
        const ids = [...this.root.querySelectorAll<HTMLElement>('.face')].map((e) => e.dataset.face!);
        this.doc.edit((g) => orderSurface(g, ids));
      };
      for (const f of faces.filter((f) => side(f) === dir)) {
        const name = textBox(() => surfaceOf(this.doc.graph).find((o) => o.id === f.id)?.name ?? f.name, (v) => this.doc.edit((g) => {
          if (f.port) g.nodes.find((n) => n.id === f.node)!.name = v;
          else g.shown!.find((s) => s.node === f.node && s.key === f.key)!.name = v;
        }), 'Name on the surface');
        this.boxes.push(name);
        const handle = h('button', { class: 'handle', title: 'Drag, or use the arrow keys', 'aria-label': `Move ${f.name}` }, '⠿');
        const part = g.nodes.find((n) => n.id === f.node)!;
        const row = h('div', { class: `face${f.used ? ' used' : ''}`, 'data-face': f.id, title: f.used ? 'A wire inside takes up this socket, so it is not shown' : f.port ? 'A port' : `From “${part.name}”` },
          handle, f.pin ? pinShape(f.pin.type, true) as unknown as HTMLElement : h('span', { class: 'no-pin', title: 'Can only be typed in' }, '#'), name,
          h('button', { class: 'link', title: 'Select the part inside', onclick: () => this.doc.select([f.node]) }, 'Find'),
          f.port ? null : h('button', { class: 'link', 'aria-label': `Hide ${f.name}`, title: 'Hide from the surface', onclick: () => this.doc.edit((g) => toggleShown(g, f.node, f.key)) }, '×'));
        handle.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          row.classList.add('moving');
          const move = (e: PointerEvent) => {
            const others = [...box.children].filter((r) => r !== row);
            const next = others.find((r) => e.clientY < r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2);
            if ((next ?? null) !== row.nextElementSibling) box.insertBefore(row, next ?? null);
          };
          const end = () => {
            removeEventListener('pointermove', move);
            removeEventListener('pointerup', end);
            removeEventListener('pointercancel', end);
            row.classList.remove('moving');
            commit();
          };
          addEventListener('pointermove', move);
          addEventListener('pointerup', end);
          addEventListener('pointercancel', end);
        });
        handle.addEventListener('keydown', (e) => {
          const other = e.key === 'ArrowUp' ? row.previousElementSibling : e.key === 'ArrowDown' ? row.nextElementSibling : null;
          if (!other) return;
          e.preventDefault();
          if (e.key === 'ArrowUp') box.insertBefore(row, other);
          else box.insertBefore(other, row);
          commit();
          this.root.querySelector<HTMLElement>(`[data-face="${CSS.escape(f.id)}"] .handle`)?.focus();
        });
        box.append(row);
      }
      return box;
    };
    const cell = (f: Face | undefined) => {
      if (!f) return h('span');
      const parts = [f.pin ? h('span', { class: 'dot' }, pinShape(f.pin.type, false) as unknown as HTMLElement) : h('span', { class: 'dot' }), h('span', { class: 'pin-name' }, f.name), f.setting && h('span', { class: 'fake-box' }, format(f.setting.value))];
      return h('div', { class: `pin ${side(f)}` }, ...(side(f) === 'in' ? parts : parts.reverse()));
    };
    const free = faces.filter((f) => !f.used), ins = free.filter((f) => side(f) === 'in'), outs = free.filter((f) => side(f) === 'out'), color = g.color ?? KINDS.custom.color;
    const preview = h('div', { class: 'node preview', style: `--kind:${color}`, 'aria-hidden': 'true' },
      h('div', { class: 'head' }, icon('custom', color) as unknown as HTMLElement, h('div', { class: 'title' }, g.name)),
      h('div', { class: 'body' }, ...Array.from({ length: Math.max(ins.length, outs.length) }, (_, i) => h('div', { class: 'row' }, cell(ins[i]), cell(outs[i])))));
    return h('section', { class: 'surface' }, h('h3', {}, 'Node surface'),
      ...(faces.length ? [h('div', { class: 'preview-box' }, preview), h('h4', {}, 'Left side'), list('in'), h('h4', {}, 'Right side'), list('out')] : []),
      h('p', { class: 'hint' }, 'Click the eye next to a value or socket to show it here. Use an Input or Output from the left when one wire serves several parts.'));
  }
  /** What one round of the engine is: its name, and how much time it stands for. */
  private counts() {
    const tick = () => this.doc.graph.tick, set = (change: Parameters<typeof setTick>[1]) => this.doc.edit((g) => setTick(g, change));
    const name = textBox(() => labelOf(this.doc.graph).name, (v) => set({ name: cleanName(v) }), 'Counts in', { max: NAME_LENGTH, clear: true });
    name.title = 'Any word. Clear it to go back to the usual one.';
    const amount = numberBox(() => tick()?.time?.amount ?? 1, (v) => { if (validAmount(v)) set({ time: { amount: v, unit: tick()!.time!.unit } }); }, 'Amount of time', { min: 0, max: MAX_AMOUNT });
    const unit = choice(['no time', ...UNIT_NAMES.map((u) => `${u}s`)], () => UNIT_NAMES.indexOf(tick()?.time?.unit as never) + 1, (i) => set({ time: i ? { amount: tick()?.time?.amount ?? 1, unit: UNIT_NAMES[i - 1]! } : undefined }), 'Unit of time');
    const label = h('span', { class: 'stands-for' });
    this.boxes.push(name, amount, unit, { sync: () => {
      label.textContent = `One ${labelOf(this.doc.graph).name} stands for`;
      amount.hidden = !tick()?.time;
    } });
    return [
      h('label', { class: 'field' }, h('span', {}, 'Counts in'), name),
      h('div', { class: 'field' }, label, h('span', { class: 'setting-cell time' }, amount, unit)),
      h('p', { class: 'hint' }, 'This changes the labels, not the chances.'),
    ];
  }
  private none() {
    const keys: [string, string][] = [
      ['Right-click', 'Add a part'], ['Drag from a pin', 'Connect, or add a part that fits'], ['Right-drag', 'Move around'], ['Wheel', 'Zoom'], ['Drag', 'Select several'], ['C', 'Frame the selected parts'],
      ['Alt+click', 'Break a wire or a pin’s links'], ['Ctrl+drag a pin', 'Move its wires'], ['Double-click', 'Rename a part, or open a custom node'], ['Ctrl+S', 'Save'], ['F / Home', 'Show selected / everything'], ['Ctrl+Z / Y', 'Undo / redo'], ['Space', 'Play or pause'], ['. (period)', 'One step'],
    ];
    const keep = <T extends { sync(): void }>(b: T) => (this.boxes.push(b), b);
    const field = (label: string, box: HTMLElement) => h('label', { class: 'field' }, h('span', {}, label), box);
    this.name = keep(textBox(() => this.doc.graph.name, (v) => this.doc.edit((g) => { g.name = v; }), 'Name'));
    const rows: HTMLElement[] = [field('Name', this.name)];
    if (this.inNode) {
      const what = h('textarea', { rows: 2, maxlength: 300, 'aria-label': 'Description' });
      what.addEventListener('change', () => this.doc.edit((g) => { g.what = what.value.trim(); }));
      what.addEventListener('keydown', (e) => e.stopPropagation());
      this.boxes.push({ sync: () => { if (document.activeElement !== what) what.value = this.doc.graph.what ?? ''; } });
      const color = keep(Object.assign(h('input', { type: 'color' }), { sync: () => { color.value = this.doc.graph.color ?? KINDS.custom.color; } }));
      color.addEventListener('change', () => this.doc.edit((g) => { g.color = color.value; }));
      rows.push(field('Description', what), field('Color', color));
    } else rows.push(...this.counts());
    return [
      h('div', { class: 'details-head' }, h('div', {}, h('b', {}, this.inNode ? 'Custom node' : 'Machine'), h('small', {}, this.inNode ? 'Choose what can be seen of it from outside.' : 'Select a part to see its settings and its history.'))),
      h('section', {}, ...rows),
      ...(this.inNode ? [this.surface()] : []),
      h('section', {}, h('h3', {}, 'What runs through the wires'), ...(['things', 'number', 'reading', 'pool', 'chance'] as WireType[]).map((t) => {
        const about = { things: 'A group that moves', number: 'A value that is sent', reading: 'A look at a part', pool: 'Where a pump takes things from', chance: 'Set by an adjuster' }[t as string];
        return h('div', { class: 'type' }, pinShape(t, true) as unknown as HTMLElement, h('b', {}, TYPES[t].name), h('span', {}, about));
      })),
      h('section', {}, h('h3', {}, 'Mouse and keys'), h('dl', {}, ...keys.flatMap(([k, what]) => [h('dt', {}, k), h('dd', {}, what)]))),
    ];
  }
}

export function download(name: string, text: string, type: string) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
