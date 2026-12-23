// Tier 1 (Chromium + WebKit): the dialogue choice panel (#177) with a fake
// semantic source and a synthetic choice window that moves its pointer on
// the pad presses the page sends. The backend is stubbed (no Wasm core).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const CIRCLE = 1 << 8;
const DOWN = 1 << 5;

async function openApp(browser, query, { landscape = false } = {}) {
  const device = pw.devices[landscape ? 'iPhone 14 Pro landscape' : 'iPhone 14 Pro'] ?? {};
  const context = await browser.newContext({ ...device });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'export async function createWorkerBackend() { window.pads = []; return { loaded: false, onFrameEnd() {}, setPad(m) { window.pads.push(m); window.onPad?.(m); } }; }',
  }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate(() => {
    // Synthetic Yes/No (#328's measured shape: first 1, last 2), pointer on line 1.
    window.game = { choice: { row: 1, first: 1, last: 2 } };
    let held = 0;
    window.onPad = (m) => {
      const edge = m & ~held;
      held = m;
      const c = window.game.choice;
      if (!c) return;
      if (edge & (1 << 5)) c.row = Math.min(c.last, c.row + 1);
      if (edge & (1 << 4)) c.row = Math.max(c.first, c.row - 1);
    };
    const t0 = performance.now();
    window.ff7web.dialogueTaps.setSource({
      dialogue: async () => ({ value: { open: true, waiting: true, choice: window.game.choice ? { ...window.game.choice } : null }, confirmed: true }),
      get frame() { return Math.floor((performance.now() - t0) / 16.7); },
    });
    window.ff7web.dialogueTaps.setGate({ active: true });
  });
  return { context, page, errors };
}

const pads = (page) => page.evaluate(() => window.pads.slice());
const rows = (page) => page.locator('#dialogue-choice .dc-row');

for (const name of BROWSERS) {
  describe(`dialogue choice panel: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('portrait: two 44 px rows below the picture; tapping Choice 2 sends Down then Circle', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=dialogue-taps');
      try {
        await until(() => page.locator('#dialogue-choice').isVisible(), { timeout: 3000, what: 'choice panel shown' });
        assert.deepEqual(await rows(page).allTextContents(), ['Choice 1', 'Choice 2']);
        const screen = await page.locator('#screen').boundingBox();
        for (const b of [await rows(page).nth(0).boundingBox(), await rows(page).nth(1).boundingBox()]) {
          assert.ok(b.height >= 44 && b.width >= 44, `row ${JSON.stringify(b)}`);
          assert.ok(b.y >= screen.y + screen.height - 1, 'below the picture');
        }
        const r2 = await rows(page).nth(1).boundingBox();
        await page.touchscreen.tap(r2.x + r2.width / 2, r2.y + r2.height / 2);
        await until(async () => (await pads(page)).some((m) => m & CIRCLE), { timeout: 5000, what: 'Circle after the plan' });
        const seen = await pads(page);
        const presses = seen.filter((m, i) => m !== 0 && m !== seen[i - 1]);
        assert.deepEqual(presses, [DOWN, CIRCLE], JSON.stringify(seen));
        assert.equal(await page.evaluate(() => window.game.choice.row), 2);
        await until(async () => (await pads(page)).at(-1) === 0, { timeout: 3000, what: 'release' });
        // The window closes: the panel goes.
        await page.evaluate(() => { window.game.choice = null; });
        await until(async () => !(await page.locator('#dialogue-choice').isVisible()), { timeout: 3000, what: 'panel hidden' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('landscape: the rows sit inside the viewport, between the pad halves', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=dialogue-taps', { landscape: true });
      try {
        await until(() => page.locator('#dialogue-choice').isVisible(), { timeout: 3000, what: 'choice panel shown' });
        const vp = page.viewportSize();
        const panel = await page.locator('#dialogue-choice').boundingBox();
        assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= vp.width && panel.y + panel.height <= vp.height, JSON.stringify(panel));
        // No classic pad button under the panel, so the pad stays fully usable.
        const btns = await page.evaluate(() => [...document.querySelectorAll('#pad .vp-btn')]
          .map((e) => ({ id: e.dataset.btn, r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && r.height > 0)
          .map(({ id, r }) => ({ id, x: r.x, y: r.y, width: r.width, height: r.height })));
        assert.ok(btns.length >= 8, `pad buttons: ${btns.length}`);
        for (const b of btns) {
          const overlap = b.x < panel.x + panel.width && panel.x < b.x + b.width && b.y < panel.y + panel.height && panel.y < b.y + b.height;
          assert.ok(!overlap, `${b.id} ${JSON.stringify(b)} vs panel ${JSON.stringify(panel)}`);
        }
        for (const b of [await rows(page).nth(0).boundingBox(), await rows(page).nth(1).boundingBox()]) assert.ok(b.height >= 44);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag off: no panel and no input', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        await page.waitForTimeout(500);
        assert.equal(await page.locator('#dialogue-choice').isVisible(), false);
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  });
}
