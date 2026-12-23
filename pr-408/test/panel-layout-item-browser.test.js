// Tier 1 (Chromium + WebKit, iPhone 14 Pro portrait and landscape): the native
// Item panel's layout under the Labs flag `menu-theme` (#288 part 2, Item
// slice). The backend is stubbed and the panel reads a fake source, so this
// runs without the Wasm core or any game data.
//
// Flag off: the parts stack in DOM order (header, items, Prev/Next, party,
// Back/Hide), as before. Flag on, in both orientations: the header across the
// top, the party in a left column beside the item list and Prev/Next on the
// right (the game's Item screen arrangement), Back and Hide across the bottom;
// items two to a line in row order; every target >= 44 px, inside the panel,
// nothing overlapping, no horizontal scroll, and the panel still covers the
// picture, item labels are left-aligned, and nothing sits under the top bar
// where it overlaps the picture (landscape). With safe-layout on too.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { MENU_THEME_FLAG } from '../js/menu-theme.js';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';

async function openItemPanel(browser, flags, device) {
  const context = await browser.newContext({ ...pw.devices[device] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(`${server.url}?labs=${flags}`);
  await page.evaluate(() => window.ff7web.ready);
  // A confirmed Item list page with twelve items (two pages) and a full party.
  await page.evaluate(() => {
    let frame = 1000;
    setInterval(() => { frame++; }, 1000 / 60);
    const screen = window.ff7web.itemScreen;
    screen.setSource({
      get frame() { return frame; },
      itemScreen: async () => ({ value: { page: 'list', listOffset: 0, listRow: 0, targetSlot: null }, confirmed: true }),
      inventory: async () => ({
        value: Array.from({ length: 12 }, (_, slot) => ({ slot, index: slot, quantity: 99, kind: 'item', number: slot })),
        confirmed: true,
      }),
      partyStatus: async () => ({ value: { hp: 9999, maxHp: 9999, mp: 999, maxMp: 999, limit: null, atb: null }, confirmed: true }),
    });
    screen.setGate({ active: true });
  });
  await until(() => page.locator('#native-item').isVisible(), { timeout: 3000, what: 'Item panel shown' });
  await until(() => page.evaluate(() => /HP 9999/.test(document.querySelector('#native-item .ni-member')?.textContent ?? '')), { timeout: 3000, what: 'party rows filled' });
  return { context, page, errors };
}

const itemBoxes = (page) => page.evaluate(() => {
  const root = document.getElementById('native-item');
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const part = (cls) => rect(root.querySelector(cls));
  const label = (b) => b.textContent.trim() || b.className;
  return {
    display: getComputedStyle(root).display,
    panel: rect(root),
    picture: rect(document.getElementById('screen')),
    head: part('.ni-head'),
    items: part('.ni-items'),
    pager: part('.ni-pager'),
    party: part('.ni-party'),
    nav: part('.ni-nav'),
    rows: [...root.querySelectorAll('.ni-item')].map((b) => {
      const r = document.createRange();
      r.selectNodeContents(b);
      return { ...rect(b), label: label(b), row: Number(b.dataset.row), textX: r.getBoundingClientRect().x, pad: parseFloat(getComputedStyle(b).paddingLeft) };
    }),
    bar: rect(document.querySelector('header.bar')),
    buttons: [...root.querySelectorAll('.btn')].map((b) => ({ ...rect(b), label: label(b) })),
    members: [...root.querySelectorAll('.ni-member')].map((b) => ({ text: b.textContent, clipped: b.scrollWidth > b.clientWidth + 0.5 })),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const bottom = (r) => r.y + r.height;
const right = (r) => r.x + r.width;

for (const name of BROWSERS) {
  describe(`Item panel layout: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    for (const device of ['iPhone 14 Pro', 'iPhone 14 Pro landscape']) {
      test(`flag off (${device}): the parts stack in DOM order, as before`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openItemPanel(browser, 'native-item', device);
        try {
          const m = await itemBoxes(page);
          assert.equal(m.display, 'flex');
          const order = [m.head, m.items, m.pager, m.party, m.nav];
          for (let i = 1; i < order.length; i++) assert.ok(order[i].y >= bottom(order[i - 1]) - 0.5, `part ${i} below part ${i - 1}`);
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });

      for (const flags of [`native-item,${MENU_THEME_FLAG}`, `native-item,${MENU_THEME_FLAG},safe-layout`]) {
        test(`flag on (${device}, ${flags}): header on top, party left of the list, Back/Hide at the bottom`, async (t) => {
          if (skip) return t.skip(skip);
          const { context, page, errors } = await openItemPanel(browser, flags, device);
          try {
            const m = await itemBoxes(page);
            assert.equal(m.display, 'grid');
            // Still covers the picture, as without the theme.
            for (const k of ['x', 'y', 'width', 'height']) assert.ok(near(m.panel[k], m.picture[k]), `panel ${k} ${m.panel[k]} vs picture ${m.picture[k]}`);
            // Header across the top, above both columns.
            assert.ok(m.head.y < m.party.y && m.head.y < m.items.y, 'header on top');
            assert.ok(bottom(m.head) <= m.party.y + 0.5 && bottom(m.head) <= m.items.y + 0.5, 'header above the columns');
            // Party on the left, beside the list (same top), narrower than it.
            assert.ok(right(m.party) <= m.items.x + 0.5, 'party left of the item list');
            assert.ok(near(m.party.y, m.items.y), 'party and list start on the same line');
            assert.ok(m.party.width < m.items.width, 'party column narrower than the list');
            // Prev/Next under the list, in its column.
            assert.ok(m.pager.y >= bottom(m.items) - 0.5 && near(m.pager.x, m.items.x), 'pager under the list');
            // Back and Hide across the bottom, below everything else.
            assert.ok(m.nav.y >= Math.max(bottom(m.party), bottom(m.pager)) - 0.5, 'Back/Hide below both columns');
            assert.ok(m.nav.width > m.items.width, 'Back/Hide span the panel');
            // Items two to a line, in row order.
            const rows = [...m.rows].sort((a, b) => a.row - b.row);
            for (let i = 0; i < rows.length; i++) {
              const col = i % 2;
              assert.ok(near(rows[i].x, rows[col].x), `row ${i} in column ${col}`);
              assert.ok(near(rows[i].y, rows[i - col].y), `row ${i} on line ${Math.floor(i / 2)}`);
            }
            assert.ok(rows[1].x > rows[0].x);
            // Labels left-aligned after the padding (where the pointer sits).
            for (const r of rows) assert.ok(near(r.textX, r.x + r.pad, 2), `row ${r.row} left-aligned (${r.textX} vs ${r.x + r.pad})`);
            // Nothing in the panel sits under the top bar (it overlaps the picture in landscape).
            if (overlaps(m.bar, m.panel)) for (const part of [m.head, m.party, m.items]) assert.ok(part.y >= bottom(m.bar) - 0.5, `part at ${part.y} under the top bar (bottom ${bottom(m.bar)})`);
            // Party text is wrapped, not clipped.
            for (const p of m.members) assert.equal(p.clipped, false, `party row clipped: ${p.text}`);
            // Targets, bounds, overlaps.
            for (const b of m.buttons) {
              assert.ok(b.width >= 44 && b.height >= 44, `${b.label} ${b.width}x${b.height} under 44 px`);
              assert.ok(b.x >= m.panel.x - 0.5 && right(b) <= right(m.panel) + 0.5, `${b.label} inside the panel`);
            }
            for (let i = 0; i < m.buttons.length; i++) {
              for (let j = i + 1; j < m.buttons.length; j++) assert.ok(!overlaps(m.buttons[i], m.buttons[j]), `${m.buttons[i].label} overlaps ${m.buttons[j].label}`);
            }
            assert.ok(m.scrollW <= m.innerW, 'no horizontal scroll');
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        });
      }
    }
  });
}
