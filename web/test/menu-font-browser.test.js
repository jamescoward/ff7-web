// Tier 1 (Chromium + WebKit, iPhone 14 Pro): the menu font (#286), under the
// Labs flag `menu-theme`. The backend is stubbed, so this runs without the
// Wasm core or any game data. It checks the font file itself (size, format,
// licence and notice next to it), that with the flag on the themed panels use
// it and it loads from the app's own origin, and that with the flag off the
// browser never requests it.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { MENU_THEME_FLAG, THEMED_PANELS } from '../js/menu-theme.js';
import { BROWSERS, launch, loadPlaywright, serveWeb } from './helpers.js';

const FONT_FILE = new URL('../fonts/nunito-menu.woff2', import.meta.url);
const FONT_PATH = '/fonts/nunito-menu.woff2';
const FAMILY = 'FFW Menu';
const MAX_BYTES = 60 * 1024;

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';

async function openApp(browser, query) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(r.url()));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  return { context, page, errors, requests };
}

// Shows every themed panel with a text row in it, so any font a panel names
// is needed for rendering; then waits for the browser's font loading to settle.
const showPanels = (page, ids) => page.evaluate(async (ids) => {
  for (const id of ids) {
    const root = document.getElementById(id);
    root.hidden = false;
    root.style.display = 'block';
    const b = document.createElement('button');
    b.className = 'btn';
    b.type = 'button';
    b.dataset.t = id;
    b.textContent = 'Row 0123456789 Aa Gg';
    root.append(b);
  }
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50)));
  await document.fonts.ready;
}, ids);

const faceStatus = (page) => page.evaluate((family) => [...document.fonts]
  .filter((f) => f.family.replace(/["']/g, '') === family).map((f) => f.status), FAMILY);

describe('menu font: the file', () => {
  const bytes = readFileSync(FONT_FILE);
  test(`WOFF2, at most ${MAX_BYTES} bytes`, () => {
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2');
    assert.ok(bytes.length <= MAX_BYTES, `${bytes.length} bytes`);
  });
  test('licence and notice sit next to it, and the notice pins its hash', () => {
    const ofl = readFileSync(new URL('../fonts/OFL.txt', import.meta.url), 'utf8');
    assert.match(ofl, /^Copyright 2014 The Nunito Project Authors/);
    assert.match(ofl, /SIL OPEN FONT LICENSE Version 1\.1/);
    const notice = readFileSync(new URL('../fonts/NOTICE.txt', import.meta.url), 'utf8');
    assert.ok(notice.includes(createHash('sha256').update(bytes).digest('hex')), 'NOTICE.txt names the shipped file\'s SHA-256');
  });
});

for (const name of BROWSERS) {
  describe(`menu font: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off (default): panels shown with text, and the font is never requested', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors, requests } = await openApp(browser, '');
      try {
        await showPanels(page, THEMED_PANELS);
        assert.deepEqual(requests.filter((u) => u.includes('/fonts/')), []);
        assert.ok((await faceStatus(page)).every((s) => s === 'unloaded'), 'face declared but not loaded');
        const family = await page.evaluate(() => getComputedStyle(document.querySelector('[data-t="menu-panel"]')).fontFamily);
        assert.doesNotMatch(family, /FFW Menu/);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: the face loads before any panel opens, so a panel never swaps fonts while shown', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(await faceStatus(page), ['loaded']);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: every themed panel uses the font, loaded from the app\'s own origin', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors, requests } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await showPanels(page, THEMED_PANELS);
        assert.deepEqual(await faceStatus(page), ['loaded']);
        assert.ok(await page.evaluate((f) => document.fonts.check(`16px "${f}"`, 'Aa0'), FAMILY));
        const fontReqs = requests.filter((u) => u.includes('/fonts/'));
        assert.deepEqual(fontReqs, [new URL(FONT_PATH, server.url).href]);
        const origin = new URL(server.url).origin;
        assert.deepEqual(requests.filter((u) => /^https?:/.test(u) && new URL(u).origin !== origin), [], 'no request leaves the app\'s origin');
        const rows = await page.evaluate((ids) => ids.map((id) => {
          const b = document.querySelector(`[data-t="${id}"]`);
          const r = b.getBoundingClientRect();
          return { id, family: getComputedStyle(b).fontFamily, w: r.width, h: r.height };
        }), THEMED_PANELS);
        for (const r of rows) {
          assert.match(r.family, /^"?FFW Menu"?,/, `${r.id}: font stack starts with the menu font`);
          assert.ok(r.w >= 44 && r.h >= 44, `${r.id}: row stays a 44 px target (${r.w}x${r.h})`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  });
}
