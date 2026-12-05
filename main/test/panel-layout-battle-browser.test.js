// Tier 1 (Chromium + WebKit, iPhone 14 Pro portrait): the battle panel's
// layout under the Labs flag `menu-theme` (#288 part 2, battle slice). The
// backend is stubbed and the panel reads a fake source, so this runs without
// the Wasm core or any game data.
//
// Flag off: the four command rows run two to a line in row order (0 1 / 2 3),
// as before. Flag on (with and without the battle status strip and
// safe-layout): the command rows run down columns, rows 0 and 1 in the left
// column and rows 2 and 3 in the right (the cursor's Up/Down order reads down
// each column, as in the game's command window); command labels left-aligned;
// the Magic list three to a line and the Item list two to a line, labels
// left-aligned; targeting unchanged; the panel keeps one height across the
// command, targeting and list views (the pad does not move); every target
// >= 44 px, inside the viewport, nothing overlapping, no horizontal scroll,
// the panel below the picture.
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

// start: { view: 'command' | 'targeting' | 'list', list: 'magic' | 'item' }
async function openBattlePanel(browser, flags, start) {
  const context = await browser.newContext({ ...pw.devices['iPhone 14 Pro'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.goto(`${server.url}?labs=${flags}`);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate((st) => {
    // Party slot 0 acting, on command row 1; or in target selection; or in an
    // open Magic or Item list (fake IDs and counts). Nothing is pressed.
    let frame = 1000;
    setInterval(() => { frame++; }, 1000 / 60);
    const inList = st.view === 'list';
    const sem = {
      get frame() { return frame; },
      battleInput: async () => ({ value: { actor: inList ? null : 0, row: inList ? null : 1, targeting: st.view === 'targeting' ? { index: 4 } : null }, confirmed: true }),
      battleList: async () => ({ value: inList ? { actor: 0, list: st.list, index: 0, row: 0, offset: 0, column: 0 } : { actor: null, list: null, index: null, row: null, offset: null, column: null }, confirmed: true }),
      battleListEntries: async (list) => ({
        value: list === 'magic'
          ? [0, 1, 2, 5, 9, 13].map((index) => ({ index, id: index }))
          : [0, 1, 2, 3].map((index) => ({ index, item: null, count: 9 - index })),
        confirmed: true,
      }),
      mode: async () => ({ value: { mode: 'battle' }, confirmed: true }),
      partyStatus: async () => ({ value: { hp: 271, maxHp: 314, mp: 41, maxMp: 54, limit: 100, atb: 0x8000 }, confirmed: true }),
    };
    window.ff7web.battlePanel.setSource(sem);
    window.ff7web.battlePanel.setGate({ active: true });
    window.ff7web.battleHud.setSource(sem); // shown only when its flag is on
    window.ff7web.battleHud.setGate({ active: true });
  }, start);
  await until(() => page.locator('#battle-panel').isVisible(), { timeout: 3000, what: 'battle panel shown' });
  await until(async () => (await page.locator('#battle-panel').getAttribute('data-view')) === start.view, { timeout: 3000, what: `${start.view} view` });
  if (start.view === 'list') await until(() => page.evaluate(() => document.querySelectorAll('#battle-panel .bp-list button').length > 0), { timeout: 3000, what: 'list entries drawn' });
  if (flags.includes('battle-hud')) await until(() => page.locator('#hud').isVisible(), { timeout: 3000, what: 'battle strip shown' });
  return { context, page, errors };
}

const battleBoxes = (page) => page.evaluate(() => {
  const root = document.getElementById('battle-panel');
  const rect = (el) => el.getBoundingClientRect().toJSON();
  const shown = (el) => el.getClientRects().length > 0;
  const textBox = (b) => {
    const r = document.createRange();
    r.selectNodeContents(b);
    return { ...rect(b), label: b.textContent.trim(), textX: r.getBoundingClientRect().x, pad: parseFloat(getComputedStyle(b).paddingLeft) };
  };
  return {
    panel: rect(root),
    picture: rect(document.getElementById('screen')),
    rows: [...root.querySelectorAll('.bp-commands .bp-btn')].filter(shown).map((b) => ({ ...textBox(b), row: Number(b.dataset.row) })),
    targets: [...root.querySelectorAll('.bp-targets .bp-btn')].filter(shown).map(textBox),
    entries: [...root.querySelectorAll('.bp-list .bp-btn')].filter(shown).map((b) => ({ ...textBox(b), index: Number(b.dataset.index) })),
    listBox: rect(root.querySelector('.bp-list')),
    buttons: [...root.querySelectorAll('button')].filter(shown).map(rect),
    others: [...document.querySelectorAll('.vp-btn, .vp-dpad, #labs-btn, #controls-btn, summary, #status, #hud')].filter(shown).map(rect),
    innerW: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

const overlaps = (a, b) => a.x < b.x + b.width - 0.01 && b.x < a.x + a.width - 0.01 && a.y < b.y + b.height - 0.01 && b.y < a.y + a.height - 0.01;
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const bottom = (r) => r.y + r.height;
const right = (r) => r.x + r.width;

// Lines of buttons (same top), top to bottom, each sorted left to right.
function lines(btns) {
  const out = [];
  for (const b of [...btns].sort((p, q) => p.y - q.y || p.x - q.x)) {
    const line = out.find((l) => near(l[0].y, b.y));
    if (line) line.push(b); else out.push([b]);
  }
  return out.map((l) => l.sort((p, q) => p.x - q.x));
}

function commonChecks(m, label) {
  for (const r of m.buttons) {
    assert.ok(r.width >= 44 && r.height >= 44, `${label}: button ${r.width}x${r.height} is under 44 px`);
    assert.ok(r.x >= -0.5 && right(r) <= m.innerW + 0.5, `${label}: button inside the viewport width`);
  }
  // Inside the list's own scroll box only (more entries scroll there).
  const inView = m.buttons.filter((r) => bottom(r) > m.panel.y && r.y < bottom(m.panel));
  for (let i = 0; i < inView.length; i++) {
    for (let j = i + 1; j < inView.length; j++) assert.ok(!overlaps(inView[i], inView[j]), `${label}: buttons ${i} and ${j} overlap`);
  }
  for (const o of m.others) if (o.width) assert.ok(!overlaps(m.panel, o), `${label}: panel overlaps another element at ${Math.round(o.x)},${Math.round(o.y)}`);
  assert.ok(m.panel.y >= bottom(m.picture) - 1, `${label}: panel below the picture`);
  assert.ok(m.scrollW <= m.innerW, `${label}: no horizontal scroll`);
}

const leftAligned = (btns, label) => {
  for (const b of btns) assert.ok(near(b.textX, b.x + b.pad, 2), `${label}: ${b.label} left-aligned (${b.textX} vs ${b.x + b.pad})`);
};

for (const name of BROWSERS) {
  describe(`battle panel layout: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off: command rows two to a line in row order, as before', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openBattlePanel(browser, 'battle-panel', { view: 'command' });
      try {
        const m = await battleBoxes(page);
        assert.deepEqual(lines(m.rows).map((l) => l.map((b) => b.row)), [[0, 1], [2, 3]]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const extra of ['', ',battle-hud', ',safe-layout', ',battle-hud,safe-layout']) {
      const flags = `battle-panel,${MENU_THEME_FLAG}${extra}`;
      test(`flag on (${flags}): command rows down two columns, lists in the game's columns, one height for every view`, async (t) => {
        if (skip) return t.skip(skip);
        const heights = {};
        for (const start of [{ view: 'command' }, { view: 'targeting' }, { view: 'list', list: 'magic' }, { view: 'list', list: 'item' }]) {
          const label = start.list ?? start.view;
          const { context, page, errors } = await openBattlePanel(browser, flags, start);
          try {
            const m = await battleBoxes(page);
            heights[label] = m.panel.height;
            commonChecks(m, label);
            if (start.view === 'command') {
              // Rows 0 and 1 down the left column, 2 and 3 down the right; two lines.
              const byRow = [...m.rows].sort((a, b) => a.row - b.row);
              assert.equal(byRow.length, 4);
              assert.deepEqual(lines(m.rows).map((l) => l.map((b) => b.row)), [[0, 2], [1, 3]], 'rows run down the columns');
              assert.ok(near(byRow[0].x, byRow[1].x) && near(byRow[2].x, byRow[3].x), 'one column per pair');
              assert.ok(byRow[2].x >= right(byRow[0]) - 0.5, 'rows 2 and 3 right of rows 0 and 1');
              leftAligned(byRow, 'command');
            } else if (start.view === 'targeting') {
              assert.deepEqual(m.targets.map((b) => b.label), ['◀ Prev', 'Next ▶', 'Confirm ○', 'Back ✕']);
              assert.deepEqual(lines(m.targets).map((l) => l.length), [2, 2], 'targeting two to a line, as before');
            } else {
              const want = start.list === 'magic' ? 3 : 2;
              const ls = lines(m.entries);
              assert.equal(ls[0].length, want, `${label}: ${want} entries to a line`);
              assert.deepEqual(ls.flat().map((b) => b.index), [...m.entries].sort((a, b) => a.index - b.index).map((b) => b.index), `${label}: entries in index order, line by line`);
              for (const l of ls) for (let i = 1; i < l.length; i++) assert.ok(l[i].x >= right(l[i - 1]) - 0.5, `${label}: no overlap on a line`);
              assert.ok(near(m.listBox.x, ls[0][0].x) && near(right(m.listBox), right(ls[0].at(-1))), `${label}: a line spans the list`);
              leftAligned(m.entries, label);
            }
            assert.deepEqual(errors, []);
          } finally { await context.close(); }
        }
        for (const k of Object.keys(heights)) assert.ok(near(heights[k], heights.command), `${k} view ${heights[k]} px vs command view ${heights.command} px`);
      });
    }
  });
}
