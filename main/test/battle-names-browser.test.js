// Tier 1 (Chromium + WebKit, iPhone 14 Pro profile): #391 part 2, names in
// battle under the Labs flag `game-names`. The backend is stubbed: its
// gameNames() returns author-made command names (no game data), and a fake
// semantic source gives mode(), battleInput(), partyStatus(slot),
// partyName(slot) (author-made FF7 text bytes) and battleCommands(slot).
// Checks: flag off, the HUD, the status lines and the command rows read
// "Slot N" and "Command N" as before and no name is read; flag on, they show
// the names, a slot or row without one keeps its generic label, nothing goes
// to web storage, and turning the flag off puts the generic labels back.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const COMMANDS = Object.assign(Array(32).fill(''), { 1: 'Poke', 2: 'Spark', 4: 'Snack' });
const STUB = `export async function createWorkerBackend() {
  let n = 0;
  window.pads = []; window.namesAsked = 0;
  return { loaded: false, readMem: async () => new Uint8Array(4), get frame() { return n; },
    onFrameEnd() { return () => {}; }, setPad(m) { window.pads.push(m); },
    async gameNames() { window.namesAsked += 1; return { tables: { command: ${JSON.stringify(COMMANDS)} } }; } };
}`;
const STATUS = [
  { hp: 271, maxHp: 314, mp: 41, maxMp: 54, limit: 100, atb: 0x8000 },
  { hp: 300, maxHp: 333, mp: 20, maxMp: 27, limit: 255, atb: 0xffff },
  { hp: 222, maxHp: 250, mp: 33, maxMp: 44, limit: 200, atb: 0 },
];
// Author-made names; slot 2's bytes do not decode (no end byte), so it keeps "Slot 3".
const NAMES = ['Nib', 'Quillon', null];

async function openApp(browser, query) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate(({ status, names }) => {
    const enc = (s) => [...s].map((c) => c.charCodeAt(0) - 0x20).concat([0xff]);
    window.nameReads = 0;
    window.commandReads = 0;
    window.fake = { actor: 0, cells: [1, 2, null, 4] };
    const sem = {
      frame: 1000,
      mode: async () => ({ value: { mode: 'battle', raw: 0, previous: null }, confirmed: true }),
      battleInput: async () => ({ value: { actor: window.fake.actor, row: 0, targeting: null }, confirmed: true }),
      partyStatus: async (slot) => ({ value: { ...status[slot] }, confirmed: true }),
      partyName: async (slot) => {
        window.nameReads += 1;
        const bytes = new Uint8Array(12).fill(0x21);
        if (names[slot]) bytes.set(enc(names[slot]));
        return { value: bytes, confirmed: true };
      },
      battleCommands: async () => {
        window.commandReads += 1;
        return { value: [...window.fake.cells, ...Array(12).fill(null)], confirmed: true };
      },
    };
    for (const m of ['battlePanel', 'battleHud', 'battleStatus']) {
      window.ff7web[m].setSource(sem);
      window.ff7web[m].setGate({ active: true });
    }
    window.ff7web.gameNames.setGate({ active: true });
  }, { status: STATUS, names: NAMES });
  return { context, page, errors };
}

const texts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length > 0).map((e) => e.textContent), sel);
const hudLabels = (page) => texts(page, '#hud .hud-slot');
const rowLabels = (page) => page.evaluate(() => [...document.querySelectorAll('#battle-panel button[data-row]')].map((b) => b.textContent));
const statusLabels = (page) => texts(page, '#battle-panel .bp-status .bps-label');
const GENERIC_ROWS = ['Command 1', 'Command 2', 'Command 3', 'Command 4'];
const GENERIC_SLOTS = ['Slot 1', 'Slot 2', 'Slot 3'];

for (const name of BROWSERS) {
  describe(`battle names: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off: "Slot N" and "Command N" as before, and no name is read', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-hud');
      try {
        await until(async () => (await hudLabels(page)).length === 3, { timeout: 3000, what: 'the strip' });
        await page.waitForTimeout(800); // several 4 Hz polls
        assert.deepEqual(await hudLabels(page), GENERIC_SLOTS);
        assert.deepEqual(await rowLabels(page), GENERIC_ROWS);
        assert.deepEqual(await page.evaluate(() => [window.nameReads, window.commandReads, window.namesAsked]), [0, 0, 0]);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    test('flag on: names in the strip and the command rows; a slot or row without one keeps its label; off restores', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-hud,game-names');
      try {
        await until(async () => (await hudLabels(page))[0] === 'Nib', { timeout: 3000, what: 'names in the strip' });
        assert.deepEqual(await hudLabels(page), ['Nib', 'Quillon', 'Slot 3']);
        await until(async () => (await rowLabels(page))[0] === 'Poke', { timeout: 3000, what: 'command names' });
        assert.deepEqual(await rowLabels(page), ['Poke', 'Spark', 'Command 3', 'Snack']);
        // Another acting member with other commands.
        await page.evaluate(() => { window.fake.actor = 1; window.fake.cells = [1, null, null, 4]; });
        await until(async () => (await rowLabels(page))[1] === 'Command 2', { timeout: 3000, what: 'the new member\'s rows' });
        assert.deepEqual(await rowLabels(page), ['Poke', 'Command 2', 'Command 3', 'Snack']);
        const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
        for (const n of ['Nib', 'Quillon', 'Poke', 'Snack']) assert.ok(!stored.includes(n), `no ${n} in web storage`);
        await page.evaluate(() => window.ff7web.labs.setFlag('game-names', false));
        await until(async () => (await hudLabels(page))[0] === 'Slot 1', { timeout: 3000, what: '"Slot N" back' });
        await until(async () => (await rowLabels(page))[0] === 'Command 1', { timeout: 3000, what: '"Command N" back' });
        assert.deepEqual(await hudLabels(page), GENERIC_SLOTS);
        assert.deepEqual(await rowLabels(page), GENERIC_ROWS);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    test('battle status lines: names with the flag on, "Slot N" with it off', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-status-panel,game-names');
      try {
        await until(async () => (await statusLabels(page)).includes('Quillon'), { timeout: 3000, what: 'names in the status lines' });
        assert.deepEqual((await statusLabels(page)).sort(), ['Nib', 'Quillon', 'Slot 3']);
        await page.evaluate(() => window.ff7web.labs.setFlag('game-names', false));
        await until(async () => (await statusLabels(page)).includes('Slot 1'), { timeout: 3000, what: '"Slot N" back' });
        assert.deepEqual((await statusLabels(page)).sort(), GENERIC_SLOTS);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });
  });
}
