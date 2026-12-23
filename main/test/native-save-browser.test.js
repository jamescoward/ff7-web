// Tier 1 (Chromium + WebKit): the native Save screen (#257 part 2, Labs flag
// `native-save`) with a fake source that simulates the game's Save screen:
// the card choice, the file list (3 rows a page over 15 files, scrolling
// with an animation during which presses are ignored, no wrap), the Yes/No
// prompt, and a save that sets the file's mask bit and writes a synthetic
// card directory entry in the first free block. The backend is stubbed, so
// this runs without the Wasm core, and no game data is involved. Also checks
// the panel's layout (44 px targets, inside the picture, no page scroll).
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { saveFilePlan } from '../js/semantic/save-screen.js';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const DOWN = 1 << 5;
const UP = 1 << 4;
const CROSS = 1 << 0;
const CIRCLE = 1 << 8;
const MASK_OF = { down: DOWN, up: UP };

async function openApp(browser, query, { device = 'iPhone 14 Pro', state = 1, used = [1], row = 0, offset = 0, open = true, sim: opts = {} } = {}) {
  const context = await browser.newContext({ ...(pw.devices[device] ?? {}) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'export async function createWorkerBackend() { window.pads = []; return { loaded: false, onFrameEnd() {}, setPad(m) { window.pads.push(m); } }; }',
  }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate(({ state, used, row, offset, open, opts }) => {
    // A synthetic memory card: "MC" header, 15 directory frames, FF7 file
    // names in the first free block (as the game does, #257 part 1).
    const card = new Uint8Array(128 * 1024);
    card[0] = 0x4d; card[1] = 0x43;
    for (let b = 1; b <= 15; b++) card[b * 128] = 0xa0;
    const writeFile = (n) => {
      const name = `BASCUS-94163FF7-S${String(n).padStart(2, '0')}`;
      let block = 0;
      for (let b = 1; b <= 15; b++) {
        const at = b * 128;
        const same = card[at] === 0x51 && String.fromCharCode(...card.subarray(at + 0x0a, at + 0x0a + name.length)) === name;
        if (same) { block = b; break; }
        if (!block && card[at] === 0xa0) block = b;
      }
      const at = block * 128;
      card[at] = 0x51;
      for (let i = 0; i < name.length; i++) card[at + 0x0a + i] = name.charCodeAt(i);
      card[block * 8192 + 0x200] = (card[block * 8192 + 0x200] + 1) & 0xff; // the save's bytes change
    };
    let mask = 0;
    for (const n of used) { writeFile(n); mask |= 1 << (n - 1); }
    const sim = {
      frame: 1000, prev: 0, open, state, cardRow: 0, row, offset, scrolling: 0, pendingOffset: null, offsetIn: 0,
      yes: 0, savingIn: 0, mask, card, failRead: false, refuseSave: false, rowStep: 1, writes: 0, ...opts,
    };
    window.sim = sim;
    setInterval(() => {
      const cur = window.pads.length ? window.pads[window.pads.length - 1] : 0;
      const rising = cur & ~sim.prev;
      sim.prev = cur;
      if (sim.pendingOffset !== null && --sim.offsetIn <= 0) { sim.offset = sim.pendingOffset; sim.pendingOffset = null; }
      if (sim.scrolling > 0) sim.scrolling -= 1;
      if (sim.open) {
        if (sim.state === 0) {
          if (rising & (1 << 8)) { sim.state = 2; sim.readIn = 20; }
          else if (rising & (1 << 0)) sim.open = false;
        } else if (sim.state === 2) {
          if (--sim.readIn <= 0) { sim.state = 1; sim.row = 0; sim.offset = 0; }
        } else if (sim.state === 1 && sim.scrolling === 0) {
          if (rising & (1 << 5)) {
            if (sim.row < 2) sim.row = Math.min(2, sim.row + sim.rowStep);
            else if (sim.offset < 12) { sim.scrolling = 24; sim.pendingOffset = sim.offset + 1; sim.offsetIn = 4; }
          } else if (rising & (1 << 4)) {
            if (sim.row > 0) sim.row -= 1;
            else if (sim.offset > 0) { sim.scrolling = 24; sim.pendingOffset = sim.offset - 1; sim.offsetIn = 4; }
          } else if (rising & (1 << 8)) { sim.state = 7; sim.yes = sim.startYes ?? 0; }
          else if (rising & (1 << 0)) sim.state = 0;
        } else if (sim.state === 7) {
          if (rising & (1 << 8)) {
            if (sim.yes === 0) { sim.state = 4; sim.savingIn = 10; } else sim.state = 1;
          } else if (rising & (1 << 0)) sim.state = 1;
        } else if (sim.state === 4) {
          if (--sim.savingIn <= 0) {
            sim.state = 1;
            if (!sim.refuseSave) {
              const file = sim.offset + sim.row;
              writeFile(file + 1);
              sim.mask |= 1 << file;
              sim.writes += 1;
            }
          }
        }
      }
      sim.frame++;
    }, 1000 / 60);
    const pages = { 0: 'card', 1: 'file', 2: 'checking', 4: 'saving', 7: 'confirm' };
    const screen = window.ff7web.saveScreen;
    screen.setSource({
      get frame() { return sim.frame; },
      saveScreen: async () => {
        if (sim.failRead) return { value: null, confirmed: false, reason: 'read failed' };
        const none = { page: null, state: null, cardRow: null, fileRow: null, fileOffset: null, scrolling: null, confirmRow: null, mask: null };
        if (!sim.open) return { value: none, confirmed: true };
        const p = pages[sim.state];
        const v = { ...none, page: p, state: sim.state, mask: sim.mask };
        if (p === 'card') v.cardRow = sim.cardRow;
        if (p === 'file' || p === 'confirm') { v.fileRow = sim.row; v.fileOffset = sim.offset; v.scrolling = sim.scrolling; }
        if (p === 'confirm') v.confirmRow = sim.yes;
        return { value: v, confirmed: true };
      },
      getCard: async () => sim.card.slice(),
    });
    screen.setGate({ active: true });
  }, { state, used, row, offset, open, opts });
  return { context, page, errors };
}
const pads = (page) => page.evaluate(() => window.pads.slice());
const visible = (page) => page.locator('#native-save').isVisible();
const pressed = (list) => list.filter((m) => m !== 0);
const msg = (page) => page.locator('.ns-msg').textContent();
const fileBtn = (page, n) => page.locator(`.ns-file[data-file="${n - 1}"]`);
const enabled = (page, n) => until(async () => !(await fileBtn(page, n).isDisabled()), { timeout: 3000, what: `file ${n} enabled` });

for (const name of BROWSERS) {
  describe(`native Save screen: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('shown only while the Save screen is open: 15 files, used or empty from the card', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { open: false, used: [1, 4] });
      try {
        await page.waitForTimeout(400);
        assert.equal(await visible(page), false);
        await page.evaluate(() => { window.sim.open = true; });
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await until(async () => (await page.locator('.ns-file').first().textContent()).includes('used'), { timeout: 3000, what: 'card read' });
        const labels = await page.locator('.ns-file').allTextContents();
        assert.equal(labels.length, 15);
        assert.equal(labels[0], 'File 1  used');
        assert.equal(labels[1], 'File 2  empty');
        assert.equal(labels[3], 'File 4  used');
        assert.equal(await fileBtn(page, 1).getAttribute('data-cursor'), '');
        assert.equal(await page.locator('.ns-ask').isVisible(), false);
        // A failed read changes nothing; leaving the Save screen hides it.
        await page.evaluate(() => { window.sim.failRead = true; });
        await page.waitForTimeout(600);
        assert.equal(await visible(page), true);
        await page.evaluate(() => { window.sim.failRead = false; window.sim.open = false; });
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'panel hidden when Save closes' });
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag off: no panel, no polling, no input', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        await page.waitForTimeout(400);
        assert.equal(await visible(page), false);
        assert.equal(await page.evaluate(() => window.ff7web.saveScreen.running), false);
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('tap an empty file: exactly the planner\'s presses, Circle, Circle (Yes), then "Saved to file 2"', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save');
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 2);
        await fileBtn(page, 2).tap();
        await until(async () => (await msg(page)) === 'Saved to file 2', { timeout: 8000, what: 'save confirmed' });
        const plan = saveFilePlan({ row: 0, offset: 0 }, 1);
        assert.deepEqual(pressed(await pads(page)), [...plan.steps.map((s) => MASK_OF[s.button]), CIRCLE, CIRCLE]);
        assert.deepEqual(pressed(await pads(page)), [DOWN, CIRCLE, CIRCLE]);
        assert.equal(await page.evaluate(() => window.sim.mask), 3);
        assert.equal(await page.evaluate(() => window.sim.writes), 1);
        assert.equal(await fileBtn(page, 2).textContent(), 'File 2  used');
        assert.equal((await page.evaluate(() => window.ff7web.saveScreen.last)).saved, true);
        assert.equal(await page.locator('.ns-ask').isVisible(), false, 'no overwrite question for an empty file');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a file past the first page: the list scrolls, each press waits for the scroll to end', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save');
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 5);
        await fileBtn(page, 5).tap();
        await until(async () => (await msg(page)) === 'Saved to file 5', { timeout: 10000, what: 'save confirmed' });
        assert.deepEqual(pressed(await pads(page)), [DOWN, DOWN, DOWN, DOWN, CIRCLE, CIRCLE]);
        assert.deepEqual(await page.evaluate(() => [window.sim.row, window.sim.offset, window.sim.mask]), [2, 2, 17]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a used file asks first: Cancel sends nothing, Overwrite saves there', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { used: [1, 3] });
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 3);
        await fileBtn(page, 3).tap();
        await until(() => page.locator('.ns-ask').isVisible(), { timeout: 2000, what: 'overwrite question' });
        assert.equal(await page.locator('.ns-ask-text').textContent(), 'Overwrite file 3?');
        assert.equal(await fileBtn(page, 2).isDisabled(), true, 'files wait for the answer');
        await page.locator('.ns-cancel').tap();
        await page.waitForTimeout(400);
        assert.equal(await page.locator('.ns-ask').isVisible(), false);
        assert.deepEqual(await pads(page), []);
        await enabled(page, 3);
        await fileBtn(page, 3).tap();
        await until(() => page.locator('.ns-ask').isVisible(), { timeout: 2000, what: 'asked again' });
        await page.locator('.ns-overwrite').tap();
        await until(async () => (await msg(page)) === 'Saved to file 3', { timeout: 8000, what: 'overwrite confirmed' });
        assert.deepEqual(pressed(await pads(page)), [DOWN, DOWN, CIRCLE, CIRCLE]);
        assert.equal((await page.evaluate(() => window.ff7web.saveScreen.last)).outcome.wasUsed, true);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a cursor off the plan stops input: no Circle', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { sim: { rowStep: 2 } });
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 3);
        await fileBtn(page, 3).tap(); // planned Down, Down; the game skips to row 2 on the first
        await until(async () => (await msg(page)).startsWith('Stopped'), { timeout: 5000, what: 'stopped' });
        await page.waitForTimeout(500);
        assert.deepEqual(pressed(await pads(page)), [DOWN]);
        assert.equal((await pads(page)).at(-1), 0, 'released');
        assert.equal(await page.evaluate(() => window.sim.state), 1, 'no prompt opened');
        assert.equal((await page.evaluate(() => window.ff7web.saveScreen.last)).error.reason, 'moved');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a prompt not on Yes stops before the second Circle', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { sim: { startYes: 1 } });
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 2);
        await fileBtn(page, 2).tap();
        await until(async () => (await msg(page)) === 'Stopped: the prompt is not on Yes', { timeout: 6000, what: 'stopped at the prompt' });
        await page.waitForTimeout(400);
        assert.deepEqual(pressed(await pads(page)), [DOWN, CIRCLE]);
        assert.equal(await page.evaluate(() => window.sim.writes), 0);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a save that does not show is reported as no change', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { sim: { refuseSave: true } });
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await enabled(page, 2);
        await fileBtn(page, 2).tap();
        await until(async () => (await msg(page)) === 'No change seen', { timeout: 10000, what: 'no change reported' });
        assert.deepEqual(pressed(await pads(page)), [DOWN, CIRCLE, CIRCLE]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('card page: Use card 1 presses Circle, then the files open; Back presses Cross; Hide; the classic pad still works', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-save', { state: 0 });
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        assert.equal(await fileBtn(page, 2).isDisabled(), true, 'files wait for the file page');
        await until(async () => !(await page.locator('.ns-card').isDisabled()), { timeout: 2000, what: 'card button' });
        await page.locator('.ns-card').tap();
        await until(() => page.evaluate(() => window.sim.state === 1), { timeout: 3000, what: 'file page' });
        assert.deepEqual(pressed(await pads(page)), [CIRCLE]);
        await enabled(page, 2);
        assert.equal(await page.locator('.ns-card').isDisabled(), true);
        await page.evaluate(() => { window.pads.length = 0; });
        await page.locator('.ns-back').tap();
        await until(() => page.evaluate(() => window.sim.state === 0), { timeout: 3000, what: 'back to the card page' });
        assert.deepEqual(pressed(await pads(page)), [CROSS]);
        await page.waitForTimeout(200);
        await page.locator('.ns-hide').tap();
        assert.equal(await visible(page), false);
        await page.waitForTimeout(600);
        assert.equal(await visible(page), false, 'stays hidden while Save is open');
        await page.evaluate(() => { window.sim.open = false; });
        await page.waitForTimeout(600);
        await page.evaluate(() => { window.sim.open = true; });
        await until(() => visible(page), { timeout: 3000, what: 'shown again when Save reopens' });
        await page.evaluate(() => { window.pads.length = 0; });
        const cross = await page.locator('[data-btn="cross"]').boundingBox();
        await page.touchscreen.tap(cross.x + cross.width / 2, cross.y + cross.height / 2);
        await until(async () => (await pads(page)).includes(CROSS), { timeout: 2000, what: 'classic pad Cross' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const [device, flags] of [
      ['iPhone 14 Pro', 'native-save'],
      ['iPhone 14 Pro', 'native-save,safe-layout'],
      ['iPhone 14 Pro landscape', 'native-save'],
      ['iPhone 14 Pro landscape', 'native-save,safe-layout'],
    ]) {
      test(`layout (${device}, ${flags}): inside the picture, 44 px targets, no page scroll`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openApp(browser, `?labs=${flags}`, { device, used: [1, 2] });
        try {
          await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
          await enabled(page, 2);
          await fileBtn(page, 2).tap(); // show the overwrite question too
          await until(() => page.locator('.ns-ask').isVisible(), { timeout: 2000, what: 'overwrite question' });
          const box = await page.locator('#native-save').boundingBox();
          const pic = await page.locator('#screen').boundingBox();
          assert.ok(Math.abs(box.x - pic.x) < 1 && Math.abs(box.width - pic.width) < 1, 'covers the picture width');
          assert.ok(Math.abs(box.y - pic.y) < 1 && Math.abs(box.height - pic.height) < 1, 'covers the picture height');
          const buttons = await page.locator('#native-save .btn').all();
          assert.equal(buttons.length, 15 + 2 + 3);
          for (const b of buttons) {
            const r = await b.boundingBox();
            assert.ok(r.height >= 44 && r.width >= 44, `target ${JSON.stringify(r)} is at least 44 px`);
          }
          const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflowX, false, 'no horizontal scroll');
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });
    }
  });
}
