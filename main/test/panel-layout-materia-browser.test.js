// Tier 1 (Chromium + WebKit, iPhone 14 Pro portrait and landscape): the native
// Materia panel's layout under the Labs flag `menu-theme` (#288 part 2,
// Materia slice). The backend is stubbed and the panel reads a fake source,
// so this runs without the Wasm core or any game data.
//
// Flag off: the parts stack in DOM order (header, member line, slots, list,
// Back/Hide), as before. Flag on, in both orientations: the header across the
// top, the member line in a left column beside the two weapon slots (side by
// side), the materia rows one to a line below the slots on the right (the
// game's Materia screen arrangement), Back and Hide across the bottom; slot
// and materia labels left-aligned; member text not clipped; every target
// >= 44 px, inside the panel, nothing overlapping, no horizontal scroll, the
// panel still covers the picture, and nothing sits under the top bar where it
// overlaps the picture (landscape). With safe-layout on too.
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
const MATERIA_ROWS = 5;

async function openMateriaPanel(browser, flags, device) {
  const context = await browser.newContext({ ...pw.devices[device] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(`${server.url}?labs=${flags}`);
  await page.evaluate(() => window.ff7web.ready);
  // An open Materia screen on the weapon row, a party of one with both weapon
  // slots empty, and five materia in the inventory (fake IDs and AP).
  await page.evaluate((n) => {
    let frame = 1000;
    setInterval(() => { frame++; }, 1000 / 60);
    const screen = window.ff7web.materiaScreen;
    screen.setSource({
      get frame() { return frame; },
      materiaCursors: async () => ({ value: { row: 0, column: 0, listRow: 0, listOffset: 0 }, confirmed: true }),
      materia: async () => ({ value: Array.from({ length: n }, (_, i) => ({ slot: i * 3, id: 40 + i, ap: 100 * i })), confirmed: true }),
      equipment: async (s) => (s === 0
        ? { value: { record: 0, weapon: 0, armor: 0, accessory: null, weaponMateria: [null, null], armorMateria: [null, null] }, confirmed: true }
        : { value: null, confirmed: true, reason: 'empty slot' }),
    });
    screen.setGate({ active: true });
  }, MATERIA_ROWS);
  await until(() => page.locator('#native-materia').isVisible(), { timeout: 3000, what: 'Materia panel shown' });
  await until(() => page.evaluate((n) => document.querySelectorAll('#native-materia .nm-materia').length === n
    && /Slot 1/.test(document.querySelector('#native-materia .nm-member')?.textContent ?? ''), MATERIA_ROWS), { timeout: 3000, what: 'member and materia rows filled' });
  return { context, page, errors };
}

const materiaBoxes = (page) => page.evaluate(() => {
  const root = document.getElementById('native-materia');
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const part = (cls) => rect(root.querySelector(cls));
  const label = (b) => b.textContent.trim() || b.className;
  const textBox = (b) => {
    const r = document.createRange();
    r.selectNodeContents(b);
    return { ...rect(b), label: label(b), textX: r.getBoundingClientRect().x, pad: parseFloat(getComputedStyle(b).paddingLeft) };
  };
  const member = root.querySelector('.nm-member');
  return {
    display: getComputedStyle(root).display,
    panel: rect(root),
    picture: rect(document.getElementById('screen')),
    head: part('.nm-head'),
    member: rect(member),
    memberClipped: member.scrollWidth > member.clientWidth + 0.5,
    slots: part('.nm-slots'),
    list: part('.nm-list'),
    nav: part('.nm-nav'),
    slotButtons: [...root.querySelectorAll('.nm-slot')].map((b) => ({ ...textBox(b), column: Number(b.dataset.column) })),
    materiaButtons: [...root.querySelectorAll('.nm-materia')].map((b) => ({ ...textBox(b), slot: Number(b.dataset.slot) })),
    bar: rect(document.querySelector('header.bar')),
    buttons: [...root.querySelectorAll('.btn')].map((b) => ({ ...rect(b), label: label(b) })),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const bottom = (r) => r.y + r.height;
const right = (r) => r.x + r.width;

for (const name of BROWSERS) {
  describe(`Materia panel layout: ${name}`, () => {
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
        const { context, page, errors } = await openMateriaPanel(browser, 'native-materia', device);
        try {
          const m = await materiaBoxes(page);
          assert.equal(m.display, 'flex');
          const order = [m.head, m.member, m.slots, m.list, m.nav];
          for (let i = 1; i < order.length; i++) assert.ok(order[i].y >= bottom(order[i - 1]) - 0.5, `part ${i} below part ${i - 1}`);
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });

      for (const flags of [`native-materia,${MENU_THEME_FLAG}`, `native-materia,${MENU_THEME_FLAG},safe-layout`]) {
        test(`flag on (${device}, ${flags}): header on top, member left of the slots, list under the slots, Back/Hide at the bottom`, async (t) => {
          if (skip) return t.skip(skip);
          const { context, page, errors } = await openMateriaPanel(browser, flags, device);
          try {
            const m = await materiaBoxes(page);
            assert.equal(m.display, 'grid');
            // Still covers the picture, as without the theme.
            for (const k of ['x', 'y', 'width', 'height']) assert.ok(near(m.panel[k], m.picture[k]), `panel ${k} ${m.panel[k]} vs picture ${m.picture[k]}`);
            // Header across the top, above both columns.
            assert.ok(bottom(m.head) <= m.member.y + 0.5 && bottom(m.head) <= m.slots.y + 0.5, 'header above the columns');
            // Member on the left, beside the slots (same top), narrower than them.
            assert.ok(right(m.member) <= m.slots.x + 0.5, 'member left of the slots');
            assert.ok(near(m.member.y, m.slots.y), 'member and slots start on the same line');
            assert.ok(m.member.width < m.slots.width, 'member column narrower than the slots');
            // The two weapon slots side by side, in column order.
            const slots = [...m.slotButtons].sort((a, b) => a.column - b.column);
            assert.equal(slots.length, 2);
            assert.ok(near(slots[0].y, slots[1].y) && slots[1].x >= right(slots[0]) - 0.5, 'slots side by side in order');
            // Materia rows under the slots, in their column, one to a line in slot order.
            assert.ok(m.list.y >= bottom(m.slots) - 0.5 && near(m.list.x, m.slots.x) && near(m.list.width, m.slots.width), 'materia list under the slots');
            const rows = [...m.materiaButtons].sort((a, b) => a.slot - b.slot);
            for (let i = 1; i < rows.length; i++) {
              assert.ok(near(rows[i].x, rows[0].x), `materia row ${i} in the list column`);
              assert.ok(rows[i].y >= bottom(rows[i - 1]) - 0.5, `materia row ${i} below row ${i - 1}`);
            }
            // Labels left-aligned after the padding (where the pointer sits).
            for (const r of [...slots, ...rows]) assert.ok(near(r.textX, r.x + r.pad, 2), `${r.label} left-aligned (${r.textX} vs ${r.x + r.pad})`);
            // Back and Hide across the bottom, below everything else.
            assert.ok(m.nav.y >= Math.max(bottom(m.member), bottom(m.list)) - 0.5, 'Back/Hide below both columns');
            assert.ok(m.nav.width > m.slots.width, 'Back/Hide span the panel');
            // Nothing in the panel sits under the top bar (it overlaps the picture in landscape).
            if (overlaps(m.bar, m.panel)) for (const p of [m.head, m.member, m.slots]) assert.ok(p.y >= bottom(m.bar) - 0.5, `part at ${p.y} under the top bar (bottom ${bottom(m.bar)})`);
            assert.equal(m.memberClipped, false, 'member line clipped');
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
