// Tier 1 (Chromium + WebKit, iPhone 14 Pro portrait and landscape): the native
// Equip panel's layout under the Labs flag `menu-theme` (#288 part 2, Equip
// slice). The backend is stubbed and the panel reads a fake source, so this
// runs without the Wasm core or any game data.
//
// Flag off: the parts stack in DOM order (header, members, slots, list rows,
// Back/Hide), as before. Flag on, in both orientations: the header across the
// top, the members in a left column beside the slots (one to a line) and the
// list rows below them on the right (the game's Equip screen arrangement),
// Back and Hide across the bottom; list rows two to a line in index order;
// slot and row labels left-aligned; member text wrapped, not clipped; every
// target >= 44 px, inside the panel, nothing overlapping, no horizontal
// scroll, the panel still covers the picture, and nothing sits under the top
// bar where it overlaps the picture (landscape). With safe-layout on too.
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

async function openEquipPanel(browser, flags, device) {
  const context = await browser.newContext({ ...pw.devices[device] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(`${server.url}?labs=${flags}`);
  await page.evaluate(() => window.ff7web.ready);
  // An open Equip screen on the slot page, a full party (slot 0 picked) and
  // five spare weapons, so the weapon slot's list has five rows.
  await page.evaluate(() => {
    let frame = 1000;
    setInterval(() => { frame++; }, 1000 / 60);
    const screen = window.ff7web.equipScreen;
    screen.setSource({
      get frame() { return frame; },
      equipScreen: async () => ({ value: { open: true }, confirmed: true }),
      equipCursors: async () => ({ value: { slot: 0, listRow: 0, listOffset: 0 }, confirmed: true }),
      equipment: async (s) => ({ value: { record: s, weapon: 10 + s, armor: 20 + s, accessory: s === 2 ? null : 30 + s, weaponMateria: [], armorMateria: [] }, confirmed: true }),
      inventory: async () => ({
        value: Array.from({ length: 5 }, (_, slot) => ({ slot, index: 128 + slot, quantity: 1, kind: 'weapon', number: slot })),
        confirmed: true,
      }),
      partyPick: async () => ({ value: 0, confirmed: true }),
    });
    screen.setGate({ active: true });
  });
  await until(() => page.locator('#native-equip').isVisible(), { timeout: 3000, what: 'Equip panel shown' });
  await until(() => page.evaluate(() => document.querySelectorAll('#native-equip .ne-row').length === 5
    && /Wpn #10/.test(document.querySelector('#native-equip .ne-member')?.textContent ?? '')), { timeout: 3000, what: 'members and list rows filled' });
  return { context, page, errors };
}

const equipBoxes = (page) => page.evaluate(() => {
  const root = document.getElementById('native-equip');
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const part = (cls) => rect(root.querySelector(cls));
  const label = (b) => b.textContent.trim() || b.className;
  const textBox = (b) => {
    const r = document.createRange();
    r.selectNodeContents(b);
    return { ...rect(b), label: label(b), textX: r.getBoundingClientRect().x, pad: parseFloat(getComputedStyle(b).paddingLeft) };
  };
  return {
    display: getComputedStyle(root).display,
    panel: rect(root),
    picture: rect(document.getElementById('screen')),
    head: part('.ne-head'),
    members: part('.ne-members'),
    slots: part('.ne-slots'),
    rows: part('.ne-rows'),
    nav: part('.ne-nav'),
    slotButtons: [...root.querySelectorAll('.ne-slot')].map((b) => ({ ...textBox(b), slot: Number(b.dataset.equipSlot) })),
    rowButtons: [...root.querySelectorAll('.ne-row')].map((b) => ({ ...textBox(b), index: Number(b.dataset.index) })),
    bar: rect(document.querySelector('header.bar')),
    buttons: [...root.querySelectorAll('.btn')].map((b) => ({ ...rect(b), label: label(b) })),
    memberText: [...root.querySelectorAll('.ne-member')].map((b) => ({ text: b.textContent, clipped: b.scrollWidth > b.clientWidth + 0.5 })),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const bottom = (r) => r.y + r.height;
const right = (r) => r.x + r.width;

for (const name of BROWSERS) {
  describe(`Equip panel layout: ${name}`, () => {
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
        const { context, page, errors } = await openEquipPanel(browser, 'native-equip', device);
        try {
          const m = await equipBoxes(page);
          assert.equal(m.display, 'flex');
          const order = [m.head, m.members, m.slots, m.rows, m.nav];
          for (let i = 1; i < order.length; i++) assert.ok(order[i].y >= bottom(order[i - 1]) - 0.5, `part ${i} below part ${i - 1}`);
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });

      for (const flags of [`native-equip,${MENU_THEME_FLAG}`, `native-equip,${MENU_THEME_FLAG},safe-layout`]) {
        test(`flag on (${device}, ${flags}): header on top, members left of the slots and list, Back/Hide at the bottom`, async (t) => {
          if (skip) return t.skip(skip);
          const { context, page, errors } = await openEquipPanel(browser, flags, device);
          try {
            const m = await equipBoxes(page);
            assert.equal(m.display, 'grid');
            // Still covers the picture, as without the theme.
            for (const k of ['x', 'y', 'width', 'height']) assert.ok(near(m.panel[k], m.picture[k]), `panel ${k} ${m.panel[k]} vs picture ${m.picture[k]}`);
            // Header across the top, above both columns.
            assert.ok(bottom(m.head) <= m.members.y + 0.5 && bottom(m.head) <= m.slots.y + 0.5, 'header above the columns');
            // Members on the left, beside the slots (same top), narrower than them.
            assert.ok(right(m.members) <= m.slots.x + 0.5, 'members left of the slots');
            assert.ok(near(m.members.y, m.slots.y), 'members and slots start on the same line');
            assert.ok(m.members.width < m.slots.width, 'members column narrower than the slots');
            // Slots one to a line, in slot order.
            const slots = [...m.slotButtons].sort((a, b) => a.slot - b.slot);
            for (let i = 1; i < slots.length; i++) {
              assert.ok(near(slots[i].x, slots[0].x), `slot ${i} in the slots column`);
              assert.ok(slots[i].y >= bottom(slots[i - 1]) - 0.5, `slot ${i} below slot ${i - 1}`);
            }
            // List rows under the slots, in their column, two to a line in index order.
            assert.ok(m.rows.y >= bottom(m.slots) - 0.5 && near(m.rows.x, m.slots.x), 'list rows under the slots');
            const rows = [...m.rowButtons].sort((a, b) => a.index - b.index);
            for (let i = 0; i < rows.length; i++) {
              const col = i % 2;
              assert.ok(near(rows[i].x, rows[col].x), `row ${i} in column ${col}`);
              assert.ok(near(rows[i].y, rows[i - col].y), `row ${i} on line ${Math.floor(i / 2)}`);
            }
            assert.ok(rows[1].x > rows[0].x);
            // Labels left-aligned after the padding (where the pointer sits).
            for (const r of [...slots, ...rows]) assert.ok(near(r.textX, r.x + r.pad, 2), `${r.label} left-aligned (${r.textX} vs ${r.x + r.pad})`);
            // Back and Hide across the bottom, below everything else.
            assert.ok(m.nav.y >= Math.max(bottom(m.members), bottom(m.rows)) - 0.5, 'Back/Hide below both columns');
            assert.ok(m.nav.width > m.slots.width, 'Back/Hide span the panel');
            // Nothing in the panel sits under the top bar (it overlaps the picture in landscape).
            if (overlaps(m.bar, m.panel)) for (const part of [m.head, m.members, m.slots]) assert.ok(part.y >= bottom(m.bar) - 0.5, `part at ${part.y} under the top bar (bottom ${bottom(m.bar)})`);
            // Member text is wrapped, not clipped.
            for (const p of m.memberText) assert.equal(p.clipped, false, `member row clipped: ${p.text}`);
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
