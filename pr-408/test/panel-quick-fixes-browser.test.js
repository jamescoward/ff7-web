// Tier 1 (Chromium + WebKit): #403 on the page. Drag-to-walk in the menu holds
// no Cross; a stopped row tap shows its message; with a panel up the action
// buttons sit right under it; the battle list's Back presses Cross; an empty
// command row is hidden in place. Fake semantic sources, no Wasm core.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());
const CROSS = 1 << 0;
const DOWN = 1 << 5;

async function openApp(browser, query) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('ff7-web-control-mode', 'field'));
  await page.route('**/js/backend.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'export async function createWorkerBackend() { window.pads = []; return { loaded: false, onFrameEnd() {}, setPad(m) { window.pads.push(m); } }; }',
  }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate(() => {
    const sim = { frame: 1000, mode: 'field', list: null };
    window.sim = sim;
    setInterval(() => sim.frame++, 1000 / 60);
    const sem = {
      get frame() { return sim.frame; },
      mode: async () => ({ value: { mode: sim.mode }, confirmed: true }),
      menuCursor: async () => ({ value: 3, confirmed: true }), // never moves: the party pick has the focus
      battleInput: async () => ({ value: { actor: sim.list ? null : 0, row: sim.list ? null : 0, targeting: null }, confirmed: true }),
      battleList: async () => ({ value: { actor: sim.list ? 1 : null, list: sim.list, index: null, row: null, offset: null, column: null }, confirmed: true }),
      battleListEntries: async () => ({ value: [{ index: 0, count: 2, item: { index: 0, kind: 'item', number: 0 } }], confirmed: true }),
    };
    for (const k of ['dragRun', 'menuPanel', 'battlePanel']) {
      window.ff7web[k].setSource(sem);
      window.ff7web[k].setGate({ active: true });
    }
  });
  return { context, page, errors };
}
const pads = (page) => page.evaluate(() => window.pads.slice());
async function dragDown(page) {
  await page.evaluate(() => { window.pads.length = 0; });
  const f = page.locator('#field');
  await f.scrollIntoViewIfNeeded();
  const b = await f.boundingBox();
  const at = { x: b.x + b.width / 2, y: b.y + b.height - 6 };
  // Synthetic pointers: start on a free part of the field, then move 90 px.
  const ev = (type, y) => f.dispatchEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: y, bubbles: true, cancelable: true });
  await ev('pointerdown', at.y);
  await ev('pointermove', at.y + 90);
  await ev('pointerup', at.y + 90);
  return (await pads(page)).filter(Boolean);
}

/** Pixels between the bottom of a panel and the action buttons. */
const gapUnder = (page, id) => page.evaluate((i) => document.querySelector('.field-actions').getBoundingClientRect().top - document.getElementById(i).getBoundingClientRect().bottom, id);

for (const name of BROWSERS) {
  describe(`panel quick fixes: ${name}`, () => {
    let browser;
    let skip;
    before(async () => { ({ browser, skip } = await launch(pw, name)); });
    after(() => browser?.close());

    test('main menu: no Cross from a drag, a message when a tap stops, buttons under the panel', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=menu-panel');
      try {
        await page.evaluate(() => { window.sim.mode = 'menu'; });
        await until(() => page.locator('#menu-panel').isVisible(), { timeout: 3000, what: 'panel shown' });
        await page.waitForTimeout(400); // one guard poll
        assert.deepEqual(await dragDown(page), [DOWN]);
        const gap = await gapUnder(page, 'menu-panel');
        assert.ok(gap >= 0 && gap <= 20, `action buttons ${gap} px under the panel`);
        assert.equal(await page.locator('.mp-note').isVisible(), false);
        await page.locator('.mp-row[data-row="0"]').tap(); // from Equip's party pick
        await until(() => page.locator('.mp-note').isVisible(), { timeout: 5000, what: 'the message' });
        await page.locator('.mp-nav[data-action="back"]').tap();
        await until(async () => (await pads(page)).includes(CROSS), { timeout: 3000, what: 'Cross' });
        assert.equal(await page.locator('.mp-note').isVisible(), false);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('the page connects the drag guard to the backend and the hash gate', async (t) => {
      if (skip) return t.skip(skip);
      const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
      const page = await context.newPage();
      try {
        await page.addInitScript(() => localStorage.setItem('ff7-web-control-mode', 'field'));
        // A backend whose memory reads 0, but for gameState (0x8009c560): menu.
        await page.route('**/js/backend.js', (route) => route.fulfill({
          contentType: 'text/javascript',
          body: `export async function createWorkerBackend(opts) {
            window.pads = []; window.gate = opts.onSemantic;
            return { loaded: false, frame: 1, onFrameEnd() {}, setPad(m) { window.pads.push(m); },
              async readMem(a, l) { const b = new Uint8Array(l); if (a === 0x8009c560) b[0] = 5; return b; } };
          }`,
        }));
        await page.goto(server.url);
        await page.evaluate(() => window.ff7web.ready);
        assert.deepEqual(await dragDown(page), [DOWN | CROSS], 'gate closed: running as before');
        await page.evaluate(() => window.gate({ active: true, reason: null }));
        await page.waitForTimeout(400);
        assert.deepEqual(await dragDown(page), [DOWN]);
      } finally { await context.close(); }
    });

    test('battle list on another member\'s turn: Back presses Cross, 44 px, beside the entries', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,menu-theme');
      try {
        await page.evaluate(() => { window.sim.mode = 'battle'; window.sim.list = 'item'; });
        const back = page.locator('.bp-list-back');
        await until(() => back.isVisible(), { timeout: 3000, what: 'Back shown' });
        const b = await back.boundingBox();
        const list = await page.locator('.bp-list').boundingBox();
        assert.ok(b.width >= 44 && b.height >= 44, `${b.width}x${b.height}`);
        assert.ok(b.x >= list.x + list.width, 'no overlap');
        const gap = await gapUnder(page, 'battle-panel');
        assert.ok(gap >= 0 && gap <= 20, `action buttons ${gap} px under the battle panel`);
        await page.evaluate(() => { window.pads.length = 0; });
        await back.tap();
        await until(async () => (await pads(page)).length >= 2, { timeout: 3000, what: 'press and release' });
        assert.deepEqual(await pads(page), [CROSS, 0]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('an empty command row is hidden and the others do not move', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel');
      try {
        const row = (n) => page.locator(`.bp-commands [data-row="${n}"]`);
        await until(() => row(3).isVisible(), { timeout: 3000, what: 'commands shown' });
        const was = await row(3).boundingBox();
        await row(2).evaluate((b) => { b.dataset.empty = ''; });
        assert.equal(await row(2).isVisible(), false);
        assert.deepEqual(await row(3).boundingBox(), was);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  });
}
