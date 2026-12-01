// Tier 1 (Chromium + WebKit, iPhone 14 Pro): panel layouts under the Labs flag
// `menu-theme` (#288 part 2), and two pointer checks the part 1 review asked
// for. The backend is stubbed and the main menu panel reads a fake source, so
// this runs without the Wasm core or any game data.
//
// Main menu panel: flag off, the twelve buttons sit in two columns in DOM
// order, as before; flag on, Back and Close fill a left column and the ten
// commands a two-column window on the right, in cursor order, left-aligned,
// every target >= 44 px, nothing overlapping, no taller than before, and
// still hidden in landscape. Pointer: row text does not move when the pointer
// appears, in every panel; destroy() takes every pointer off.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { MENU_THEME_FLAG, THEMED_PANELS } from '../js/menu-theme.js';
import { POINTER_ATTR } from '../js/menu-pointer.js';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';
const LABELS = ['Item', 'Magic', 'Materia', 'Equip', 'Status', 'Order', 'Limit', 'Config', 'PHS', 'Save'];

async function openApp(browser, query, device = 'iPhone 14 Pro') {
  const context = await browser.newContext({ ...pw.devices[device] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  return { context, page, errors };
}

// Opens the main menu panel through its own policy: a fake source in a
// confirmed menu, cursor on row 0. Nothing is tapped.
async function showMenuPanel(page) {
  await page.evaluate(() => {
    const panel = window.ff7web.menuPanel;
    panel.setSource({
      frame: 1,
      mode: async () => ({ value: { mode: 'menu' }, confirmed: true }),
      menuCursor: async () => ({ value: 0, confirmed: true }),
    });
    panel.setGate({ active: true });
  });
  await until(() => page.locator('#menu-panel').isVisible(), { timeout: 3000, what: 'menu panel shown' });
}

const menuBoxes = (page) => page.evaluate(() => {
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const text = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return r.getBoundingClientRect().toJSON();
  };
  const rows = [...document.querySelectorAll('#menu-panel .mp-row[data-row]')]
    .sort((a, b) => Number(a.dataset.row) - Number(b.dataset.row))
    .map((b) => ({ ...rect(b), label: b.textContent, text: text(b), pad: parseFloat(getComputedStyle(b).paddingLeft) }));
  const navs = [...document.querySelectorAll('#menu-panel .mp-nav')].map((b) => ({ ...rect(b), label: b.textContent }));
  return {
    panel: rect(document.getElementById('menu-panel')),
    rows,
    navs,
    groups: [...document.querySelectorAll('#menu-panel .mp-cmds, #menu-panel .mp-navs')].map((g) => getComputedStyle(g).display),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

for (const name of BROWSERS) {
  describe(`panel layouts: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('main menu, flag off: two columns in DOM order, Back and Close last, as before', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=menu-panel');
      try {
        await showMenuPanel(page);
        const m = await menuBoxes(page);
        assert.deepEqual(m.groups, ['contents', 'contents'], 'groups take no box');
        assert.deepEqual(m.rows.map((r) => r.label), LABELS);
        const all = [...m.rows, ...m.navs];
        for (let i = 0; i < all.length; i++) {
          const col = i % 2;
          assert.ok(near(all[i].x, all[col].x), `${all[i].label} in column ${col}`);
          assert.ok(near(all[i].y, all[i - col].y), `${all[i].label} on line ${Math.floor(i / 2)}`);
          if (i >= 2) assert.ok(all[i].y > all[i - 2].y, `${all[i].label} below ${all[i - 2].label}`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('main menu, flag on: Back and Close on the left, commands in a window on the right, in cursor order', async (t) => {
      if (skip) return t.skip(skip);
      const off = await openApp(browser, '?labs=menu-panel');
      let offHeight;
      try {
        await showMenuPanel(off.page);
        offHeight = (await menuBoxes(off.page)).panel.height;
      } finally { await off.context.close(); }

      const { context, page, errors } = await openApp(browser, `?labs=menu-panel,${MENU_THEME_FLAG}`);
      try {
        await showMenuPanel(page);
        const m = await menuBoxes(page);
        assert.deepEqual(m.groups, ['grid', 'flex']);
        assert.deepEqual(m.rows.map((r) => r.label), LABELS);
        assert.deepEqual(m.navs.map((r) => r.label), ['Back', 'Close']);
        const cmdLeft = Math.min(...m.rows.map((r) => r.x));
        for (const n of m.navs) assert.ok(n.x + n.width <= cmdLeft, `${n.label} left of every command`);
        assert.ok(m.navs[1].y > m.navs[0].y, 'Close below Back');
        // Two to a line, in cursor order: row 2k left, row 2k+1 right.
        for (let i = 0; i < m.rows.length; i++) {
          const col = i % 2;
          assert.ok(near(m.rows[i].x, m.rows[col].x), `${m.rows[i].label} in column ${col}`);
          assert.ok(near(m.rows[i].y, m.rows[i - col].y), `${m.rows[i].label} on line ${Math.floor(i / 2)}`);
          if (i >= 2) assert.ok(m.rows[i].y > m.rows[i - 2].y);
        }
        assert.ok(m.rows[1].x > m.rows[0].x, 'second column right of the first');
        // Labels start after the left padding (where the pointer sits), not centred.
        for (const r of m.rows) assert.ok(near(r.text.x, r.x + r.pad, 2), `${r.label} left-aligned (${r.text.x} vs ${r.x + r.pad})`);
        const all = [...m.rows, ...m.navs];
        for (const r of all) {
          assert.ok(r.width >= 44 && r.height >= 44, `${r.label} ${r.width}x${r.height} under 44 px`);
          assert.ok(r.x >= -0.5 && r.x + r.width <= m.innerW + 0.5, `${r.label} inside the viewport`);
        }
        for (let i = 0; i < all.length; i++) {
          for (let j = i + 1; j < all.length; j++) assert.ok(!overlaps(all[i], all[j]), `${all[i].label} overlaps ${all[j].label}`);
        }
        assert.ok(m.panel.height <= offHeight + 0.5, `no taller than without the theme (${m.panel.height} vs ${offHeight})`);
        assert.ok(m.scrollW <= m.innerW, 'no horizontal scroll');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('main menu, flag on, landscape: still hidden', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=menu-panel,${MENU_THEME_FLAG}`, 'iPhone 14 Pro landscape');
      try {
        await page.evaluate(() => {
          const panel = window.ff7web.menuPanel;
          panel.setSource({ frame: 1, mode: async () => ({ value: { mode: 'menu' }, confirmed: true }), menuCursor: async () => ({ value: 0, confirmed: true }) });
          panel.setGate({ active: true });
        });
        await page.waitForTimeout(500);
        assert.equal(await page.locator('#menu-panel').isVisible(), false);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('pointer: row text does not move when the pointer appears, in every panel', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        for (const id of THEMED_PANELS) {
          const r = await page.evaluate(async ({ id, attr }) => {
            for (const el of document.querySelectorAll('[data-t]')) el.remove();
            const root = document.getElementById(id);
            root.hidden = false;
            root.style.display = 'block';
            const b = document.createElement('button');
            b.className = 'btn';
            b.type = 'button';
            b.dataset.t = 'a';
            b.textContent = 'Row a';
            root.append(b);
            const where = () => {
              const range = document.createRange();
              range.selectNodeContents(b);
              const tr = range.getBoundingClientRect();
              const br = b.getBoundingClientRect();
              return { x: tr.x - br.x, y: tr.y - br.y, w: br.width, h: br.height };
            };
            const settle = () => new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
            await settle();
            const beforePointer = where();
            b.toggleAttribute('data-cursor', true);
            await settle();
            const pointed = b.hasAttribute(attr);
            const afterPointer = where();
            root.hidden = true;
            root.style.removeProperty('display');
            return { beforePointer, afterPointer, pointed };
          }, { id, attr: POINTER_ATTR });
          assert.equal(r.pointed, true, `${id}: pointer shown`);
          for (const k of ['x', 'y', 'w', 'h']) assert.ok(near(r.afterPointer[k], r.beforePointer[k], 0.5), `${id}: ${k} moved (${r.beforePointer[k]} -> ${r.afterPointer[k]})`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('pointer: destroy() takes the pointer off every row', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        await page.evaluate(() => {
          for (const id of ['native-item', 'native-save']) {
            const root = document.getElementById(id);
            root.hidden = false;
            root.style.display = 'block';
            const b = document.createElement('button');
            b.className = 'btn';
            b.type = 'button';
            b.dataset.t = id;
            b.toggleAttribute('data-chosen', true);
            b.textContent = 'Row';
            root.append(b);
          }
        });
        await until(() => page.evaluate((a) => document.querySelectorAll(`[${a}]`).length === 2, POINTER_ATTR), { timeout: 2000, what: 'two pointers' });
        const left = await page.evaluate((a) => {
          window.ff7web.menuPointer.destroy();
          return document.querySelectorAll(`[${a}]`).length;
        }, POINTER_ATTR);
        assert.equal(left, 0);
        // And it stays off: a new mark no longer moves anything.
        await page.evaluate(() => document.querySelector('[data-t="native-item"]').toggleAttribute('data-cursor', true));
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate((a) => document.querySelectorAll(`[${a}]`).length, POINTER_ATTR), 0);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  });
}
