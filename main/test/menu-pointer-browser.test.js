// Tier 1 (Chromium + WebKit, iPhone 14 Pro): the menu pointer (#288 part 1,
// under the Labs flag `menu-theme`). The backend is stubbed, so this runs
// without the Wasm core or any game data. It checks the pure row rule, that
// with the flag off no row gets the pointer, that with it on each of the six
// panels shows the pointer on its chosen row and moves it to a tapped row,
// that a new chosen or cursor mark takes it back, and that the bob stops under
// prefers-reduced-motion. Rows are test rows added to each panel, so no
// panel's own tap path runs.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { MENU_THEME_FLAG, THEMED_PANELS } from '../js/menu-theme.js';
import { POINTER_ATTR, pointerIndex } from '../js/menu-pointer.js';
import { BROWSERS, launch, loadPlaywright, serveWeb } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';

async function openApp(browser, query, opts = {}) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'], ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  return { context, page, errors };
}

// Shows `id` on its own and appends three test rows (class btn, no data-* the
// panel's click handler acts on). Returns nothing; rows are found by data-t.
const showWithRows = (page, id) => page.evaluate((id) => {
  for (const el of document.querySelectorAll('[data-t]')) el.remove();
  for (const el of document.querySelectorAll('.ff-window, [id^="native-"], #menu-panel, #battle-panel')) el.style.removeProperty('display');
  const root = document.getElementById(id);
  root.hidden = false;
  root.style.display = 'block';
  for (const t of ['a', 'b', 'c']) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.type = 'button';
    b.dataset.t = t;
    b.textContent = `Row ${t}`;
    root.append(b);
  }
}, id);
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))));
const pointedIn = async (page, id) => {
  await settle(page);
  return page.evaluate(({ id, attr }) => {
    const all = [...document.getElementById(id).querySelectorAll(`[${attr}]`)];
    return all.map((e) => e.dataset.t ?? `panel:${e.textContent.trim()}`);
  }, { id, attr: POINTER_ATTR });
};
const mark = (page, t, attr, on = true) => page.evaluate(({ t, attr, on }) => {
  document.querySelector(`[data-t="${t}"]`).toggleAttribute(attr, on);
}, { t, attr, on });

describe('menu pointer: row rule (pure)', () => {
  const R = (o = {}) => ({ shown: true, tapped: false, chosen: false, cursor: false, ...o });
  test('tapped, else chosen, else cursor; hidden rows never', () => {
    assert.equal(pointerIndex([]), -1);
    assert.equal(pointerIndex([R(), R()]), -1);
    assert.equal(pointerIndex([R({ cursor: true }), R({ chosen: true }), R({ tapped: true })]), 2);
    assert.equal(pointerIndex([R({ cursor: true }), R({ chosen: true }), R()]), 1);
    assert.equal(pointerIndex([R(), R({ cursor: true })]), 1);
    assert.equal(pointerIndex([R({ tapped: true, shown: false }), R({ chosen: true, shown: false }), R({ cursor: true })]), 2);
    assert.equal(pointerIndex([R({ chosen: true }), R({ chosen: true })]), 0, 'first chosen row in document order');
  });
});

for (const name of BROWSERS) {
  describe(`menu pointer: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off (default): no row gets the pointer, chosen or tapped', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        for (const id of THEMED_PANELS) {
          await showWithRows(page, id);
          await mark(page, 'a', 'data-chosen');
          await page.click('[data-t="b"]');
          assert.deepEqual(await pointedIn(page, id), [], id);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: in every panel the pointer marks the chosen row, follows a tap, and returns on a new mark', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        for (const id of THEMED_PANELS) {
          await showWithRows(page, id);
          // Panels' own rows are hidden or unmarked in this stubbed page, so
          // only the test rows can carry the pointer.
          assert.deepEqual(await pointedIn(page, id), [], `${id}: no mark, no pointer`);
          await mark(page, 'a', 'data-chosen');
          assert.deepEqual(await pointedIn(page, id), ['a'], `${id}: chosen row`);
          await page.click('[data-t="b"]');
          assert.deepEqual(await pointedIn(page, id), ['b'], `${id}: follows a tap`);
          await mark(page, 'c', 'data-cursor');
          assert.deepEqual(await pointedIn(page, id), ['a'], `${id}: a new mark ends the tap's hold (chosen first)`);
          await mark(page, 'a', 'data-chosen', false);
          assert.deepEqual(await pointedIn(page, id), ['c'], `${id}: the cursor row when nothing is chosen`);
          const box = await page.evaluate(() => {
            const b = document.querySelector('[data-t="c"]');
            const r = b.getBoundingClientRect();
            const ps = getComputedStyle(b, '::before');
            return { w: r.width, h: r.height, img: ps.backgroundImage, pw: parseFloat(ps.width), anim: ps.animationName, events: ps.pointerEvents };
          });
          assert.ok(box.w >= 44 && box.h >= 44, `${id}: row stays a 44 px target (${box.w}x${box.h})`);
          assert.match(box.img, /img\/pointer\.svg/, `${id}: pointer image`);
          assert.ok(box.pw > 0 && box.pw <= 16, `${id}: pointer fits the row's left padding (${box.pw}px)`);
          assert.equal(box.anim, 'ffw-pointer-bob', `${id}: bobs`);
          assert.equal(box.events, 'none', `${id}: never takes a tap`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('the pointer image is served from the app\'s own origin', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        const r = await page.evaluate(async () => {
          const res = await fetch(new URL('img/pointer.svg', document.baseURI));
          return { ok: res.ok, type: res.headers.get('content-type') ?? '', text: await res.text() };
        });
        assert.equal(r.ok, true);
        assert.match(r.text, /^<svg /);
        assert.doesNotMatch(r.text, /<script|href=/i, 'plain shapes only');
      } finally { await context.close(); }
    });

    test('switching the flag off in a visit removes the pointer', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await showWithRows(page, 'native-item');
        await mark(page, 'a', 'data-chosen');
        assert.deepEqual(await pointedIn(page, 'native-item'), ['a']);
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, false), MENU_THEME_FLAG);
        assert.deepEqual(await pointedIn(page, 'native-item'), []);
        await page.click('[data-t="b"]');
        assert.deepEqual(await pointedIn(page, 'native-item'), []);
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, true), MENU_THEME_FLAG);
        assert.deepEqual(await pointedIn(page, 'native-item'), ['a']);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('prefers-reduced-motion: the pointer shows but stays still', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`, { reducedMotion: 'reduce' });
      try {
        await showWithRows(page, 'menu-panel');
        await mark(page, 'a', 'data-chosen');
        assert.deepEqual(await pointedIn(page, 'menu-panel'), ['a']);
        const anim = await page.evaluate(() => getComputedStyle(document.querySelector('[data-t="a"]'), '::before').animationName);
        assert.equal(anim, 'none');
      } finally { await context.close(); }
    });
  });
}
