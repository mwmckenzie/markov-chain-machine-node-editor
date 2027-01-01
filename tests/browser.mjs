/**
 * Browser test of the built site. Needs "npm run build" first, and Chrome.
 * Usage: node tests/browser.mjs [folder for pictures]   (SITE=<address> tests a published site instead of dist/)
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const server = process.env.SITE ? null : await preview({ preview: { port: 4412 }, logLevel: 'error' });
const SITE = process.env.SITE ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome' });
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

/** Every group of checks starts in a fresh browser, and they run side by side. */
async function group(name, run, path = '') {
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 } }), p = await context.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  p.setDefaultTimeout(8000);
  try {
    await p.goto(SITE + path, { waitUntil: 'networkidle' });
    await run(tools(p, name));
  } catch (e) {
    errors.push(e.message);
    await p.screenshot({ path: `${out}/failed-${name}.png` });
  }
  check(`${name}: no errors`, errors, []);
  await context.close();
}

function tools(p, name) {
  const node = (i) => p.locator('#canvas .node').nth(i);
  const t = {
    p, node,
    check: (what, got, want) => check(`${name}: ${what}`, got, want),
    async add(what, x, y) {
      await p.mouse.click(x, y, { button: 'right' });
      await p.keyboard.type(what);
      await p.keyboard.press('Enter');
    },
    /** `pin` can also be the last part of the id, for custom nodes */
    async pin(i, pin) {
      const b = await node(i).locator(`[data-pin="${pin}"] .dot, [data-pin$=".${pin}"] .dot`).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    },
    async drag(from, to, more = {}) {
      await p.mouse.move(...from);
      await p.mouse.down(more);
      await p.mouse.move(...to, { steps: 8 });
      if (more.tip) more.tip.push(await p.locator('.wire-tip').textContent());
      await p.mouse.up(more);
    },
    async wire(i, a, j, b, more) { await t.drag(await t.pin(i, a), await t.pin(j, b), more); },
    async type(box, text) {
      await box.fill(String(text));
      await p.keyboard.press('Enter');
    },
    values: () => p.locator('#canvas .node .readout b').allTextContents(),
    count: () => p.textContent('#count'),
    async step(n = 1) { for (let i = 0; i < n; i++) await p.click('#step'); },
    async menu(what) {
      await p.click('#menu');
      await p.locator('.menu .action', { hasText: what }).click();
    },
    async answer(text) {
      await p.keyboard.type(text);
      await p.keyboard.press('Enter');
    },
    async example(what) {
      await t.menu('Examples');
      await p.locator('dialog .entry-open', { hasText: what }).click();
      await p.waitForTimeout(300);
    },
    async exported(what) {
      const [file] = await Promise.all([p.waitForEvent('download'), t.menu(what)]);
      return { name: file.suggestedFilename(), path: await file.path() };
    },
  };
  return t;
}
/** The farthest that a wire ends from the middle of its socket, in pixels. */
const gap = (p) => p.evaluate(() => {
  const dots = [...document.querySelectorAll('#canvas .dot')].map((d) => d.getBoundingClientRect()).map((b) => [b.x + b.width / 2, b.y + b.height / 2]);
  let worst = 0;
  for (const path of document.querySelectorAll('.wires .path')) {
    const m = path.getScreenCTM();
    for (const at of [0, path.getTotalLength()]) {
      const q = path.getPointAtLength(at).matrixTransform(m);
      worst = Math.max(worst, Math.min(...dots.map(([x, y]) => Math.hypot(x - q.x, y - q.y))));
    }
  }
  return worst;
});

const editing = async ({ p, check, node, add, wire, pin, drag, values, count, type, step }) => {
  check('starts without a machine', await count(), '0 parts, 0 wires');
  check('eight parts to choose from', await p.locator('#parts .part').allTextContents(), ['Node', 'Splitter', 'Sensor', 'Dual Sensor', 'Adjuster', 'Pump', 'Source', 'Sink']);
  await add('node', 300, 250);
  await add('node', 620, 250);
  await add('node', 940, 250);
  await wire(0, 'out', 1, 'in');
  await wire(2, 'in', 1, 'out');
  check('wires connect from either end', await count(), '3 parts, 2 wires');
  const tip = [];
  await wire(0, 'read', 1, 'in', { tip });
  check('a wire that doesn’t fit is refused', [await count(), /doesn’t fit|needs a sensor/.test(tip[0])], ['3 parts, 2 wires', true]);
  await step();
  await type(node(0).locator('input'), 100);
  check('a typed number goes in at once', await values(), ['100', '0', '0']);
  await step();
  check('it moves on by one node', await values(), ['0', '100', '0']);
  await step(2);
  check('and stays in the last one', await values(), ['0', '0', '100']);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Control+z');
  check('undo', await count(), '3 parts, 1 wire');
  await p.keyboard.press('Control+y');
  check('redo', await count(), '3 parts, 2 wires');
  const before = await node(1).boundingBox(), head = await node(1).locator('.head').boundingBox();
  await drag([head.x + 60, head.y + 12], [head.x + 60, head.y + 252]);
  check('a part can be dragged', Math.abs((await node(1).boundingBox()).y - before.y - 240) < 20, true);
  check('and its wires follow', await gap(p) < 1, true);
  await p.keyboard.press('Control+d');
  check('duplicate', (await count()).startsWith('4 parts'), true);
  await p.keyboard.press('Delete');
  check('delete', await count(), '3 parts, 2 wires');
  await p.keyboard.down('Alt');
  await p.mouse.click(...(await pin(0, 'out')));
  await p.keyboard.up('Alt');
  check('Alt+click breaks a wire', await count(), '3 parts, 1 wire');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+a');
  await p.keyboard.press('Delete');
  check('select all and delete', await count(), '0 parts, 0 wires');
};

const running = async ({ p, check, example, step, values }) => {
  await p.click('#empty-example');
  await p.waitForTimeout(300);
  check('things at the start', await p.textContent('#things'), '10,000');
  check('wires end in the middle of their sockets', await gap(p) < 1, true);
  for (let i = 0; i < 4; i++) await p.click('#zoom-out');
  check('from far away too', await gap(p) < 1, true);
  await p.click('#fit');
  await p.click('[data-days="7"]');
  await step(2);
  check('seven days per step', [await p.textContent('#day'), await p.textContent('#things')], ['14', '10,000']);
  await p.fill('input[aria-label^="Stop at"]', '60');
  await p.keyboard.press('Enter');
  await p.click('#play');
  await p.waitForFunction(() => document.querySelector('#day').textContent === '60' && document.querySelector('#play-label').textContent === 'Play');
  check('plays, and stops by itself at the chosen day', await p.textContent('#things'), '10,000');
  await p.locator('#canvas .node .head').first().click();
  check('the panel shows a chart', await p.locator('#details .chart .line').count(), 1);
  await p.click('#repeat');
  const runs = [];
  for (let i = 0; i < 2; i++) {
    await p.click('#reset');
    await step(5);
    runs.push(await values());
  }
  check('the same dice give the same run', runs[0], runs[1]);
  await p.click('#reset');
  await p.click('[data-days="1"]');
  await p.keyboard.press('.');
  check('the period key runs one step', await p.textContent('#day'), '1');
  for (const [what, parts] of [['catching a cold', '7 parts, 8 wires'], ['weekly', '7 parts, 7 wires'], ['light bulbs', '8 parts, 8 wires'], ['Seasons', '5 parts, 7 wires']]) {
    await example(what);
    await p.locator('dialog button', { hasText: 'Don’t save' }).click({ timeout: 500 }).catch(() => {});
    await p.waitForTimeout(200);
    await step(3);
    check(`example “${what}”`, [await p.textContent('#count'), await p.isHidden('#issues'), await gap(p) < 1], [parts, true, true]);
  }
};

const frames = async ({ p, check, node, add, wire, pin, drag, type, count, exported }) => {
  const frame = (i) => p.locator('#canvas .frame').nth(i), title = (i) => frame(i).locator('.frame-title');
  const place = async (l) => { const b = await l.boundingBox(); return [Math.round(b.x), Math.round(b.y)]; };
  const middle = async (l) => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const by = (a, b) => [b[0] - a[0], b[1] - a[1]];
  const names = () => p.locator('#canvas .frame-title').allTextContents();
  await add('node', 350, 300);
  await add('node', 650, 300);
  await add('node', 980, 600);
  await p.keyboard.press('Escape');
  await drag([330, 200], [860, 560]);
  await p.keyboard.press('c');
  await p.keyboard.type('Gut');
  await p.keyboard.press('Enter');
  check('C draws a frame around the selected parts, ready to name', [await names(), await p.locator('#details .details-head b').textContent()], [['Gut'], 'Frame']);
  let a = [await place(frame(0)), await place(node(0)), await place(node(1)), await place(node(2))];
  const grab = await middle(title(0));
  await drag(grab, [grab[0] + 64, grab[1] + 96]);
  let b = [await place(frame(0)), await place(node(0)), await place(node(1)), await place(node(2))];
  check('the title bar moves it with what is inside', a.map((v, i) => by(v, b[i])), [[64, 96], [64, 96], [64, 96], [0, 0]]);
  await p.keyboard.press('Control+z');
  check('as one step', await place(node(0)), a[1]);
  await p.keyboard.press('Control+y');
  const east = await middle(frame(0).locator('[data-edge=e]')), width = (await frame(0).boundingBox()).width;
  await drag(east, [east[0] + 80, east[1]]);
  check('an edge resizes it, and the parts stay', [(await frame(0).boundingBox()).width - width, await place(node(1))], [80, b[2]]);
  await wire(0, 'out', 1, 'in');
  check('parts inside can be connected', await count(), '3 parts, 1 wire');
  const [from, to] = [await pin(0, 'out'), await pin(1, 'in')];
  await p.mouse.click((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  check('and wires inside can be clicked', await p.locator('.wire.selected').count(), 1);
  const box = await frame(0).boundingBox();
  await drag([box.x + 12, box.y + 44], [box.x + 90, box.y + box.height - 12]);
  check('a box inside selects parts, and not the frame', [await p.locator('.node.selected').count(), await p.locator('.frame.selected').count()], [1, 0]);
  await p.mouse.click(box.x + box.width - 20, box.y + box.height - 20, { button: 'right' });
  check('a right-click inside adds a part', await p.locator('.palette').count(), 1);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+a');
  check('select all includes frames', await p.locator('.frame.selected').count(), 1);
  await p.keyboard.press('Control+c');
  await p.mouse.move(700, 750);
  await p.keyboard.press('Control+v');
  check('copy and paste take it along', [await names(), await count()], [['Gut', 'Gut'], '6 parts, 2 wires']);
  await p.keyboard.press('Control+z');
  await p.keyboard.press('Escape');
  await title(0).click({ button: 'right' });
  await p.locator('.menu .action', { hasText: 'Color' }).click();
  await p.locator('.menu .action', { hasText: 'Rust' }).click();
  check('it can be colored from its menu', await p.locator('.swatch[aria-pressed=true]').getAttribute('title'), 'Rust');
  await title(0).dblclick();
  await p.keyboard.type('Gut, first half');
  await p.keyboard.press('Enter');
  for (let i = 0; i < 8; i++) await p.click('#zoom-out');
  const size = () => title(0).locator('span').evaluate((e) => parseFloat(getComputedStyle(e).fontSize) * e.getBoundingClientRect().height / e.offsetHeight);
  check('the title stays readable from far away', [(await size()) >= 14, await p.textContent('#zoom')], [true, 'Zoom 17%']);
  for (let i = 0; i < 8; i++) await p.click('#zoom-out');
  const lines = await p.locator('#canvas').evaluate((e) => parseFloat(getComputedStyle(e).getPropertyValue('--coarse')));
  check('and at the limit, where the grid is not too dense', [(await size()) >= 14, lines >= 12, await p.textContent('#zoom')], [true, true, 'Zoom 5%']);
  await p.mouse.move(700, 500);
  await p.mouse.wheel(0, 500);
  await p.waitForTimeout(50);
  check('the wheel stops there too', await p.textContent('#zoom'), 'Zoom 5%');
  await p.click('#fit');
  await p.waitForTimeout(400);
  await p.reload({ waitUntil: 'networkidle' });
  check('it survives a reload', await names(), ['Gut, first half']);
  const file = await exported('Export this machine');
  check('and is in the file', JSON.parse(readFileSync(file.path, 'utf8')).frames.map((f) => [f.name, f.color]), [['Gut, first half', 'rust']]);
  await title(0).click({ button: 'right' });
  await p.locator('.menu .action', { hasText: 'Select contents' }).click();
  check('its contents can be selected', [await p.locator('.node.selected').count(), await p.locator('.frame.selected').count()], [2, 0]);
  await p.keyboard.press('Escape');
  await p.keyboard.press('c');
  await p.keyboard.press('Escape');
  check('C with nothing selected draws an empty one', (await names()).length, 2);
  await p.keyboard.press('Delete');
  await title(0).click();
  await p.keyboard.press('Delete');
  check('Delete removes the frame, and the parts stay', [(await names()).length, await count()], [0, '3 parts, 1 wire']);
  await p.keyboard.press('Control+z');
  await title(0).click({ button: 'right' });
  await p.locator('.menu .action', { hasText: 'Delete with contents' }).click();
  check('or it goes with its contents', [(await names()).length, await count()], [0, '1 part, 0 wires']);
  const wide = { format: 'markov-machine', version: 3, name: 'Wide', wires: [], nodes: [[0, 0], [12000, 3000]].map(([x, y], i) => ({ id: `n${i}`, kind: 'node', x, y })), frames: [{ id: 'f', name: 'All of it', x: -64, y: -96, w: 12480, h: 3520, color: 'teal' }] };
  await p.setInputFiles('#file', { name: 'wide.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(wide)) });
  await p.locator('dialog button', { hasText: 'Don’t save' }).click();
  await p.waitForFunction(() => document.querySelector('.frame-title')?.textContent === 'All of it');
  const view = await p.locator('#canvas').boundingBox(), whole = await frame(0).boundingBox();
  check('a very wide machine fits', [whole.x >= view.x, whole.x + whole.width <= view.x + view.width, parseInt((await p.textContent('#zoom')).slice(5)) < 12], [true, true, true]);
  await p.click('#new-node');
  await type(p.locator('dialog input'), 'Framed');
  await p.waitForSelector('#builder:not([hidden])');
  await add('source', 500, 400);
  await p.keyboard.press('c');
  await p.keyboard.press('Enter');
  const own = JSON.parse(readFileSync((await exported('Export this node')).path, 'utf8'));
  check('in the node builder it belongs to the node', own.graph.frames.length, 1);
};

const ticks = async ({ p, check, add, node, type, step, answer, menu, example }) => {
  const counter = async () => [await p.textContent('#tick-name'), await p.textContent('#day'), await p.isVisible('#elapsed') ? await p.textContent('#elapsed') : ''];
  const ends = async () => (await p.locator('#details .chart text').allTextContents()).slice(-2);
  const name = p.locator('#details input[aria-label="Counts in"]'), amount = p.locator('#details input[aria-label="Amount of time"]'), unit = p.locator('#details select[aria-label="Unit of time"]');
  const csv = async () => {
    const [file] = await Promise.all([p.waitForEvent('download'), p.locator('.link', { hasText: 'Save as CSV' }).click()]);
    return readFileSync(await file.path(), 'utf8').split('\n').slice(0, 2);
  };
  /** Selects the part, and points at the end of its chart. */
  const look = async () => {
    await node(0).locator('.head').click();
    const b = await p.locator('#details .chart').boundingBox();
    await p.mouse.move(b.x + b.width - 5, b.y + 60);
    return [await ends(), await p.textContent('.tip-day')];
  };
  await add('node', 400, 300);
  await type(p.locator('input[aria-label="At once"]'), 190);
  await step();
  check('a new machine counts in ticks', [await counter(), await look(), await csv()], [['Tick', '190', ''], [['tick 1', 'tick 190'], 'Tick 190'], ['Tick,"Node"', '1,0']]);
  await p.keyboard.press('Escape');
  check('and the name is never empty', [await name.inputValue(), await amount.isHidden()], ['tick', true]);
  await unit.selectOption('minutes');
  await type(amount, 10);
  check('10 minutes', [await counter(), await p.getAttribute('#step', 'title'), await look(), await csv()],
    [['Tick', '190', '1 day 7 h 40 min'], 'Run 190 at once, 1 day 7 h 40 min (.)', [['tick 1', 'tick 190'], 'Tick 190 · 1 day 7 h 40 min'], ['Tick,Time,"Node"', '1,"10 min",0']]);
  await p.keyboard.press('Escape');
  await unit.selectOption('seconds');
  await type(amount, 5);
  check('5 seconds', await counter(), ['Tick', '190', '15 min 50 s']);
  await type(amount, 0);
  check('an amount of 0 is refused', await amount.inputValue(), '5');
  await type(amount, 1);
  await unit.selectOption('days');
  check('1 day is called a day', [await counter(), await name.inputValue(), await look(), await csv()], [['Day', '190', ''], 'day', [['day 1', 'day 190'], 'Day 190'], ['Day,"Node"', '1,0']]);
  await p.keyboard.press('Escape');
  await unit.selectOption('no time');
  await type(name, 'pulse');
  await type(p.locator('#stop input'), 190);
  await p.keyboard.press('.');
  const said = [await p.textContent('#toast'), await p.textContent('#stop-label'), await p.getAttribute('#reset', 'title'), await p.getAttribute('#step', 'title'), await p.textContent('.stands-for')];
  check('a word of its own is used everywhere', [await counter(), said, await look(), await csv()],
    [['pulse', '190', ''], ['The machine stops at pulse 190. Reset it, or change “Stop at”.', 'Stop at pulse', 'Back to pulse 0', 'Run 190 at once (.)', 'One pulse stands for'], [['pulse 1', 'pulse 190'], 'pulse 190'], ['pulse,"Node"', '1,0']]);
  await p.click('#new-node');
  await answer('Inside');
  await p.waitForSelector('#builder:not([hidden])');
  check('the node builder counts in ticks, without a setting', [await counter(), await p.textContent('#stop-label'), await p.getAttribute('#reset', 'title'), await name.count()], [['Tick', '0', ''], 'Stop at tick', 'Back to tick 0', 0]);
  await p.locator('.tab-name').first().click();
  check('and back in the machine, every label follows', [await counter(), await p.textContent('#stop-label'), await p.getAttribute('#reset', 'title')], [['pulse', '190', ''], 'Stop at pulse', 'Back to pulse 0']);
  await p.keyboard.press('Escape');
  await type(name, '');
  check('without the word, it is a tick again', [await name.inputValue(), await counter()], ['tick', ['Tick', '190', '']]);
  await p.keyboard.press('Control+z');
  check('which can be undone', await name.inputValue(), 'pulse');
  await type(name, '<b>x</b>');
  check('a name is text, and never HTML', [await p.textContent('#tick-name'), await p.locator('#tick-name b').count()], ['<b>x</b>', 0]);
  await p.waitForTimeout(400);
  await p.reload({ waitUntil: 'networkidle' });
  check('it survives a reload', await p.textContent('#tick-name'), '<b>x</b>');
  await example('weekly');
  await p.locator('dialog button', { hasText: 'Don’t save' }).click();
  await p.waitForFunction(() => document.querySelector('#tick-name').textContent === 'Week');
  check('the weekly example counts in weeks', await p.textContent('#stop-label'), 'Stop at week');
};

const values = async ({ p, check, add, wire, node, type, pin }) => {
  await add('source', 300, 250);
  await add('source', 300, 450);
  await add('power', 620, 300);
  await wire(0, 'out', 2, 'a');
  await wire(1, 'out', 2, 'b');
  await type(node(0).locator('input'), 2);
  await type(node(1).locator('input'), 10);
  const list = node(2).locator('select');
  check('fifteen equations', await list.locator('option').count(), 15);
  await list.selectOption({ label: 'A ^ B' });
  check('results show while editing', await node(2).locator('.readout b').textContent(), '1,024');
  await add('adjuster', 960, 300);
  const box = node(3).locator('input');
  await type(box, '25%');
  check('an adjuster takes a typed number', [await box.inputValue(), await box.isDisabled()], ['0.25', false]);
  await wire(2, 'out', 3, 'in');
  check('a wire switches the box off', await box.isDisabled(), true);
  await p.keyboard.down('Alt');
  await p.mouse.click(...(await pin(3, 'in')));
  await p.keyboard.up('Alt');
  check('and without the wire, the number is back', [await box.inputValue(), await box.isDisabled()], ['0.25', false]);
};

const custom = async ({ p, check, add, wire, node, type, values, step, answer, exported }) => {
  await p.click('#new-node');
  await answer('Day counter');
  await p.waitForSelector('#builder:not([hidden])');
  await add('source', 350, 300);
  await add('node', 680, 300);
  await wire(0, 'out', 1, 'in');
  await node(1).locator('[data-eye=read]').click();
  await node(0).locator('[data-eye=value]').click();
  await p.keyboard.press('Escape');
  check('the panel lists what the node shows', await p.locator('#details .face').count(), 2);
  await p.click('#save-node');
  const file = await exported('Export this node');
  check('a node can be exported', file.name, 'Day counter.node.json');
  await p.locator('.tab-name').first().click();
  await add('day counter', 350, 250);
  await add('day counter', 350, 450);
  await type(node(1).locator('input').first(), 7);
  await step(3);
  check('every copy has its own number', await values(), ['3', '21']);
  await add('source', 350, 650);
  await type(node(2).locator('input'), 2);
  await p.locator('#customs .part').click({ button: 'right' });
  await p.locator('.menu .action', { hasText: 'Edit' }).click();
  await p.waitForTimeout(200);
  await type(node(0).locator('input'), 100);
  await p.keyboard.press('Control+s');
  await p.locator('.tab-name').first().click();
  await step();
  check('a change inside counts wherever the default is used', await values(), ['103', '28', '2']);
  await p.locator('#customs .part').click({ button: 'right' });
  await p.locator('.menu .action', { hasText: 'Delete' }).click();
  await p.locator('dialog button.main').click();
  await p.waitForSelector('#customs .empty-note');
  check('a node can be deleted', await p.locator('#customs .part').count(), 0);
  await p.setInputFiles('#file', file.path);
  await p.waitForFunction(() => document.querySelectorAll('#customs .part').length === 1);
  check('and imported again', await p.locator('#customs .part').textContent(), 'Day counter');
};

const saving = async ({ p, check, add, node, type, count, answer, menu, exported }) => {
  await add('node', 350, 250);
  await type(node(0).locator('input'), 42);
  await p.waitForTimeout(400);
  await p.reload({ waitUntil: 'networkidle' });
  check('a draft survives a reload', [await count(), await node(0).locator('input').inputValue()], ['1 part, 0 wires', '42']);
  await p.click('#save');
  await answer('First');
  await p.waitForFunction(() => document.querySelector('#saved').textContent === 'Saved');
  check('saved by name', [await p.locator('.tab-name').first().textContent(), await p.textContent('#saved')], ['First', 'Saved']);
  await add('sink', 700, 250);
  check('changes are marked', await p.textContent('#saved'), 'Unsaved changes (kept as a draft)');
  await p.keyboard.press('Control+s');
  const file = await exported('Export this machine');
  check('a machine can be exported', file.name, 'First.machine.json');
  await menu('New machine');
  check('a new machine is empty', await count(), '0 parts, 0 wires');
  await p.click('#open');
  await p.locator('dialog .entry button', { hasText: 'Rename' }).click();
  await answer('Second');
  await p.locator('dialog .entry-open').click();
  check('renamed and opened', [await count(), await p.locator('.tab-name').first().textContent()], ['2 parts, 0 wires', 'Second']);
  await p.setInputFiles('#file', file.path);
  await p.waitForFunction(() => document.querySelector('.tab-name').textContent.startsWith('First'));
  check('imported', await count(), '2 parts, 0 wires');
  await p.setInputFiles('#file', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('nonsense') });
  await p.waitForSelector('#toast:not([hidden])');
  check('a bad file changes nothing', [await p.textContent('#toast'), await count()], ['This file can’t be read.', '2 parts, 0 wires']);
};

const guide = async ({ p, check }) => {
  const words = readFileSync(new URL('../README.md', import.meta.url), 'utf8').match(/^## .+/gm).map((l) => l.slice(3));
  check('has all chapters of the README', await p.locator('main h2').allTextContents(), words);
  check('the links to chapters work', await p.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(decodeURIComponent(a.hash.slice(1)))).map((a) => a.hash)), []);
  check('all pictures load', await p.evaluate(async () => {
    const all = [...document.images];
    await Promise.all(all.map((i) => i.decode().catch(() => {})));
    return all.length > 0 && all.every((i) => i.naturalWidth > 0 && i.alt);
  }), true);
  await p.screenshot({ path: `${out}/guide.png` });
  await p.setViewportSize({ width: 390, height: 800 });
  check('fits on a phone', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await p.screenshot({ path: `${out}/guide-phone.png` });
  await p.locator('.open').click();
  await p.waitForSelector('#canvas');
  check('leads to the editor', await p.textContent('#count'), '0 parts, 0 wires');
};

const start = Date.now();
await Promise.all([group('editing', editing), group('running', running), group('values', values), group('frames', frames), group('ticks', ticks), group('custom nodes', custom), group('saving', saving), group('guide', guide, 'guide.html')]);
await browser.close();
await server?.close();
console.log(failed ? `\n${failed} failed` : `\nAll fine (${((Date.now() - start) / 1000).toFixed(0)} s)`);
process.exit(failed ? 1 : 0);
