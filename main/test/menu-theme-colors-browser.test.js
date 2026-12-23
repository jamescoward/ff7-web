// Tier 1 (Chromium + WebKit, iPhone 14 Pro): #287 part 2, the player's window
// colours on the menu theme (Labs flag `menu-theme`). The backend is stubbed
// and a fake reading stands in for layer.windowColors(), so this runs without
// the Wasm core or any game data; the colours are made up. It checks that a
// confirmed reading drives every themed panel's background (the shaded image
// over the plain gradient), that the image's corners are the fitted corners,
// that light colours are darkened until the text tokens keep their contrast,
// that without a reading the default tokens apply, and that with the flag off
// nothing changes.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import {
  contrastRatio, CORNER_TOKENS, DISABLED_TOKEN, IMAGE_TOKEN, MENU_THEME_FLAG, TEXT_TOKENS, THEMED_PANELS,
} from '../js/menu-theme.js';
import { BROWSERS, launch, loadPlaywright, serveWeb } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';
const DARK = [{ r: 120, g: 10, b: 20 }, { r: 10, g: 90, b: 30 }, { r: 20, g: 30, b: 140 }, { r: 60, g: 50, b: 40 }];
const LIGHT = [{ r: 255, g: 255, b: 255 }, { r: 250, g: 220, b: 60 }, { r: 120, g: 200, b: 255 }, { r: 0, g: 0, b: 0 }];
const css = (c) => `rgb(${c.r}, ${c.g}, ${c.b})`;

async function openApp(browser, query) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  return { context, page, errors };
}

// Give the theme a fake reading and run one poll.
const feed = (page, reading) => page.evaluate(async (reading) => {
  const theme = window.ff7web.menuTheme;
  theme.setSource({ async windowColors() { return reading; } });
  await theme.tick();
  await new Promise((r) => setTimeout(r, 0));
}, reading);

const state = (page, ids) => page.evaluate(({ ids, tokens, image }) => {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  return {
    attr: root.dataset.menuColors ?? null,
    tokens: Object.fromEntries([...tokens, '--ffw-top', '--ffw-bottom'].map((n) => [n, cs.getPropertyValue(n).trim()])),
    image: cs.getPropertyValue(image).trim(),
    panels: ids.map((id) => ({ id, bg: getComputedStyle(document.getElementById(id)).backgroundImage })),
  };
}, { ids, tokens: CORNER_TOKENS, image: IMAGE_TOKEN });

// The shaded image's corner pixels, decoded in the page.
const imageCorners = (page) => page.evaluate(async (name) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const url = /^url\("?(.*?)"?\)$/.exec(v)[1];
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const at = (x, y) => { const d = ctx.getImageData(x, y, 1, 1).data; return `rgb(${d[0]}, ${d[1]}, ${d[2]})`; };
  const w = img.width - 1;
  const h = img.height - 1;
  return { size: [img.width, img.height], corners: [at(0, 0), at(w, 0), at(0, h), at(w, h)] };
}, IMAGE_TOKEN);

for (const name of BROWSERS) {
  describe(`menu theme window colours: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('a confirmed reading drives every panel\'s background; the image corners are the player\'s', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await feed(page, { value: DARK, confirmed: true });
        const s = await state(page, THEMED_PANELS);
        assert.equal(s.attr, 'image');
        assert.deepEqual(CORNER_TOKENS.map((n) => s.tokens[n]), DARK.map(css), 'dark corners need no fit');
        assert.equal(s.tokens['--ffw-top'], 'rgb(65, 50, 25)');
        assert.equal(s.tokens['--ffw-bottom'], 'rgb(40, 40, 90)');
        for (const p of s.panels) {
          assert.match(p.bg, /url\("?data:image\/png/, `${p.id}: shaded image`);
          assert.match(p.bg, /linear-gradient/, `${p.id}: plain gradient under it`);
        }
        const img = await imageCorners(page);
        assert.deepEqual(img.size, [32, 32]);
        assert.deepEqual(img.corners, DARK.map(css));
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('light colours are darkened until text keeps 4.5:1 and disabled text 3:1', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await feed(page, { value: LIGHT, confirmed: true });
        const s = await state(page, []);
        const text = await page.evaluate((names) => {
          const cs = getComputedStyle(document.documentElement);
          return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]));
        }, [...TEXT_TOKENS, DISABLED_TOKEN]);
        for (const bg of [...CORNER_TOKENS, '--ffw-top', '--ffw-bottom']) {
          for (const fg of TEXT_TOKENS) {
            const r = contrastRatio(text[fg], s.tokens[bg]);
            assert.ok(r >= 4.5, `${fg} on ${bg} ${s.tokens[bg]}: ${r.toFixed(2)}:1`);
          }
          const r = contrastRatio(text[DISABLED_TOKEN], s.tokens[bg]);
          assert.ok(r >= 3, `${DISABLED_TOKEN} on ${bg}: ${r.toFixed(2)}:1`);
        }
        assert.equal(s.tokens['--ffw-br'], 'rgb(0, 0, 0)', 'black stays black');
        assert.notEqual(s.tokens['--ffw-tl'], 'rgb(255, 255, 255)', 'white is darkened');
        const img = await imageCorners(page);
        assert.deepEqual(img.corners, CORNER_TOKENS.map((n) => s.tokens[n]));
      } finally { await context.close(); }
    });

    test('no confirmed reading: the default tokens apply; a reading going away restores them', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        const before = await state(page, THEMED_PANELS);
        await feed(page, { value: null, confirmed: false });
        const none = await state(page, THEMED_PANELS);
        assert.equal(none.attr, null);
        assert.deepEqual(none, before);
        for (const p of none.panels) assert.doesNotMatch(p.bg, /url\(/, p.id);
        await feed(page, { value: DARK, confirmed: true });
        assert.equal((await state(page, [])).attr, 'image');
        await feed(page, { value: null, confirmed: false });
        assert.deepEqual(await state(page, THEMED_PANELS), before);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag off (default): a reading changes nothing; switching the flag off clears the colours', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        const before = await state(page, THEMED_PANELS);
        await feed(page, { value: DARK, confirmed: true });
        const after = await state(page, THEMED_PANELS);
        assert.equal(after.attr, null);
        assert.deepEqual(after, before);
        for (const p of after.panels) assert.equal(p.bg, 'none', p.id);
        assert.equal(await page.evaluate(() => window.ff7web.menuTheme.polling), false);
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, true), MENU_THEME_FLAG);
        await page.evaluate(() => window.ff7web.menuTheme.tick());
        assert.equal((await state(page, [])).attr, 'image');
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, false), MENU_THEME_FLAG);
        assert.deepEqual(await state(page, THEMED_PANELS), before);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  });
}
