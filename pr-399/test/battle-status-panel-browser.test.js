// Tier 1 (Chromium + WebKit, iPhone 14 Pro profiles): battle status in the
// command panel (#392, Labs flag `battle-status-panel`). The backend is
// stubbed: synthetic frames, and a fake semantic source for mode(),
// battleInput() and partyStatus(slot), so this runs without the Wasm core or
// any game data. Checks: flag off leaves the panel and the strip as before;
// flag on puts a header for the acting slot (HP and MP numbers, an ATB bar
// with no number) and compact lines for the others in the panel, leaves out
// unconfirmed values, shows no strip even with `battle-hud` on, keeps ≥44 px
// buttons; between menus the panel shows only the lines; in portrait the
// panel with status is shorter than panel + strip (measured); in landscape
// with the battle crop only the header shows and nothing covers a control.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = `export async function createWorkerBackend() {
  const listeners = new Set();
  let n = 0;
  window.pads = [];
  window.pushFrame = (w = 320, h = 240) => {
    const px = new Uint32Array(w * h).fill(0xff808080);
    n += 1;
    const f = { frame: n, width: w, height: h, buffer: px.buffer };
    for (const fn of listeners) fn(f);
  };
  return { loaded: false, readMem: async () => new Uint8Array(4), get frame() { return n; },
    onFrameEnd(fn) { listeners.add(fn); return () => listeners.delete(fn); }, setPad(m) { window.pads.push(m); } };
}`;

const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };
const PORTRAIT_INSETS = { top: 59, right: 0, bottom: 34, left: 0 };
const LANDSCAPE = [
  { name: 'landscape standalone', insets: { top: 0, right: 59, bottom: 21, left: 59 }, viewport: { width: 852, height: 393 } },
  { name: 'landscape browser', insets: ZERO },
];
const STATUS = [
  { hp: 271, maxHp: 314, mp: 41, maxMp: 54, limit: 100, atb: 0x8000 },
  { hp: 300, maxHp: 333, mp: 20, maxMp: 27, limit: 255, atb: 0xffff },
  { hp: 222, maxHp: 250, mp: 33, maxMp: 44, limit: 200, atb: 0 },
];

async function openApp(browser, query, viewport = 'portrait', { insets = ZERO, size } = {}) {
  const device = viewport === 'portrait' ? 'iPhone 14 Pro' : 'iPhone 14 Pro landscape';
  const context = await browser.newContext({ ...pw.devices[device], ...(size && { viewport: size }) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({ contentType: 'text/javascript', body: STUB }));
  await page.route('**/css/app.css', async (route) => {
    const res = await route.fetch();
    const css = (await res.text()).replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g, (_, side) => `${insets[side]}px`);
    await route.fulfill({ response: res, body: css });
  });
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate((status) => {
    // window.fake: the mode, the acting slot (null: no menu open) and the three partyStatus results.
    window.fake = { mode: 'battle', confirmed: true, actor: 0, targeting: null, slots: status.map((value) => ({ value, confirmed: true })) };
    const mode = async () => ({ value: { mode: window.fake.mode, raw: 0, previous: null }, confirmed: window.fake.confirmed });
    const sem = {
      frame: 1000,
      mode,
      battleInput: async () => ({ value: { actor: window.fake.actor, row: window.fake.actor === null ? null : 0, targeting: window.fake.targeting }, confirmed: true }),
      partyStatus: async (slot) => structuredClone(window.fake.slots[slot]),
    };
    window.ff7web.battleCrop.setSource(mode);
    for (const m of ['battlePanel', 'battleHud', 'battleStatus']) {
      window.ff7web[m].setSource(sem);
      window.ff7web[m].setGate({ active: true });
    }
  }, STATUS);
  return { context, page, errors };
}

const settle = (page) => page.waitForTimeout(800); // several 4 Hz polls
async function post(page, n = 3) {
  await page.evaluate(async (k) => {
    for (let i = 0; i < k; i++) {
      window.pushFrame();
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, n);
}
const shownEl = (page, sel) => page.evaluate((s) => {
  const e = document.querySelector(s);
  return Boolean(e) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
}, sel);
/** What the status block shows: { header, lines: [...] }, each { slot, text, hp, mp, atb, limit } or null. */
const status = (page) => page.evaluate(() => {
  const vis = (e) => e && !e.hidden && e.getClientRects().length > 0;
  const read = (el) => {
    if (!vis(el)) return null;
    const num = (k) => { const n = el.querySelector(`.bps-num[data-key="${k}"]`); return n.hidden ? null : n.querySelector('.bps-val').textContent; };
    const bar = (k) => { const b = el.querySelector(`.bps-bar[data-key="${k}"]`); return b.hidden ? null : { fill: b.querySelector('.bps-fill').style.width, full: b.hasAttribute('data-full') }; };
    return { slot: Number(el.dataset.slot), label: el.querySelector('.bps-label').textContent, text: el.textContent, hp: num('hp'), mp: num('mp'), atb: bar('atb'), limit: bar('limit') };
  };
  const root = document.querySelector('#battle-panel .bp-status');
  if (!vis(root)) return null;
  return { header: read(root.querySelector('.bps-header')), lines: [...root.querySelectorAll('.bps-compact')].map(read).filter(Boolean) };
});
const buttons = (page) => page.evaluate(() => [...document.querySelectorAll('#battle-panel .bp-btn')]
  .filter((e) => e.getClientRects().length > 0).map((e) => e.getBoundingClientRect().toJSON()));
const box = (page, sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().toJSON(), sel);
const overlaps = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

for (const name of BROWSERS) {
  describe(`battle status panel: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off: no status block, and the strip shows as before', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-hud');
      try {
        await until(() => shownEl(page, '#battle-panel'), { timeout: 3000, what: 'the panel' });
        await until(() => shownEl(page, '#hud'), { timeout: 3000, what: 'the strip' });
        assert.equal(await page.evaluate(() => document.querySelector('#battle-panel .bp-status')), null);
        assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-battle-status-on')), false);
        // Between menus the panel hides, as before.
        await page.evaluate(() => { window.fake.actor = null; });
        await until(async () => !(await shownEl(page, '#battle-panel')), { timeout: 3000, what: 'panel hidden between menus' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on without battle-panel: nothing shows, and the strip stays', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-status-panel,battle-hud');
      try {
        await until(() => shownEl(page, '#hud'), { timeout: 3000, what: 'the strip' });
        await settle(page);
        assert.equal(await shownEl(page, '#battle-panel'), false);
        assert.equal(await page.evaluate(() => window.ff7web.battleStatus.running), false);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: a header for the acting slot, compact lines for the others, no strip', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-status-panel,battle-hud');
      try {
        await until(async () => (await status(page))?.header?.slot === 0, { timeout: 3000, what: 'header for slot 0' });
        const s = await status(page);
        assert.deepEqual(
          { slot: s.header.slot, label: s.header.label, hp: s.header.hp, mp: s.header.mp, atb: s.header.atb, limit: s.header.limit },
          { slot: 0, label: 'Slot 1', hp: '271/314', mp: '41/54', atb: { fill: '50%', full: false }, limit: { fill: '39%', full: false } },
        );
        assert.doesNotMatch(s.header.text, /%|\b50\b|32768/, 'no ATB number in the header');
        assert.deepEqual(s.lines.map((l) => [l.slot, l.hp, l.mp, l.atb, l.limit]), [
          [1, '300/333', '20/27', { fill: '100%', full: true }, { fill: '100%', full: true }],
          [2, '222/250', '33/44', { fill: '0%', full: false }, { fill: '78%', full: false }],
        ]);
        assert.equal(await shownEl(page, '#hud'), false, 'no strip, even with battle-hud on');
        assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-battle-status-on')), true);
        const bs = await buttons(page);
        assert.equal(bs.length, 4);
        for (const b of bs) assert.ok(b.width >= 44 && b.height >= 44, `≥44 px button, got ${b.width}x${b.height}`);
        // The next member's menu: the header follows.
        await page.evaluate(() => { window.fake.actor = 2; });
        await until(async () => (await status(page))?.header?.slot === 2, { timeout: 3000, what: 'header for slot 2' });
        assert.deepEqual((await status(page)).lines.map((l) => l.slot), [0, 1]);
        // Values follow the source.
        await page.evaluate(() => { window.fake.slots[2].value.hp = 125; window.fake.slots[2].value.atb = 0xffff; });
        await until(async () => (await status(page))?.header?.hp === '125/250', { timeout: 3000, what: 'hp follows' });
        assert.deepEqual((await status(page)).header.atb, { fill: '100%', full: true });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('unconfirmed values, an empty slot and an unconfirmed slot are left out', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-status-panel');
      try {
        await page.evaluate(() => {
          window.fake.slots[0].value.mp = null; // partyStatus gives null for an unconfirmed entry
          window.fake.slots[0].value.atb = null;
          window.fake.slots[1] = { value: null, confirmed: true, reason: 'empty slot' };
          window.fake.slots[2].confirmed = false;
        });
        await until(async () => { const s = await status(page); return s?.header && s.header.mp === null && s.lines.length === 0; }, { timeout: 3000, what: 'only slot 0, without mp' });
        const h = (await status(page)).header;
        assert.equal(h.hp, '271/314');
        assert.equal(h.mp, null);
        assert.equal(h.atb, null);
        assert.doesNotMatch(h.text, /41/);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('between menus: only the lines show; outside battle the panel hides', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=battle-panel,battle-status-panel');
      try {
        await until(async () => (await status(page))?.header?.slot === 0, { timeout: 3000, what: 'header' });
        await page.evaluate(() => { window.fake.actor = null; });
        await until(async () => { const s = await status(page); return s && s.header === null && s.lines.length === 3; }, { timeout: 3000, what: 'three compact lines' });
        assert.equal(await shownEl(page, '#battle-panel'), true);
        assert.equal(await page.locator('#battle-panel').getAttribute('data-view'), 'hidden');
        assert.deepEqual(await buttons(page), [], 'no command buttons between menus');
        await page.evaluate(() => { window.fake.mode = 'field'; });
        await until(async () => !(await shownEl(page, '#battle-panel')), { timeout: 3000, what: 'panel hidden in the field' });
        await page.evaluate(() => { window.fake.mode = 'battle'; window.fake.confirmed = false; });
        await settle(page);
        assert.equal(await shownEl(page, '#battle-panel'), false, 'hidden in an unconfirmed battle');
        // Switching the flag off mid-battle removes the block.
        await page.evaluate(() => { window.fake.confirmed = true; window.fake.actor = 0; });
        await until(() => shownEl(page, '#battle-panel .bp-status'), { timeout: 3000, what: 'status back' });
        await page.evaluate(() => window.ff7web.labs.setFlag('battle-status-panel', false));
        assert.equal(await page.evaluate(() => document.querySelector('#battle-panel .bp-status')), null);
        assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-battle-status-on')), false);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const safe of [false, true]) {
      test(`portrait${safe ? ' with safe-layout' : ''}: panel with status is shorter than panel plus strip, and the picture no smaller`, async (t) => {
        if (skip) return t.skip(skip);
        const extra = safe ? ',safe-layout' : '';
        const measure = async (flags) => {
          const { context, page, errors } = await openApp(browser, `?labs=${flags}${extra}`, 'portrait', { insets: PORTRAIT_INSETS, size: { width: 393, height: 852 } });
          try {
            await until(() => shownEl(page, '#battle-panel'), { timeout: 3000, what: 'the panel' });
            await settle(page);
            await post(page);
            const panel = (await box(page, '#battle-panel')).height;
            const hud = (await shownEl(page, '#hud')) ? (await box(page, '#hud')).height : 0;
            const screen = (await box(page, '.screen')).height;
            assert.deepEqual(errors, []);
            return { panel, hud, total: panel + hud, screen };
          } finally { await context.close(); }
        };
        const today = await measure('battle-panel,battle-hud');
        const folded = await measure('battle-panel,battle-hud,battle-status-panel');
        t.diagnostic(`today: panel ${today.panel} + strip ${today.hud} = ${today.total}, picture ${today.screen}; status in panel: ${folded.total}, picture ${folded.screen}`);
        assert.ok(today.hud > 0, 'the strip shows today');
        assert.equal(folded.hud, 0, 'no strip with the status in the panel');
        assert.ok(folded.total < today.total, `panel with status ${folded.total} < panel + strip ${today.total}`);
        assert.ok(folded.screen >= today.screen - 0.5, `picture ${folded.screen} not smaller than ${today.screen}`);
      });
    }

    for (const prof of LANDSCAPE) {
      test(`landscape (${prof.name}) with the battle crop: the header only, clear of every control`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openApp(browser, '?labs=battle-crop,battle-panel,battle-hud,battle-status-panel,safe-layout', 'landscape', { insets: prof.insets, size: prof.viewport });
        try {
          await settle(page);
          await post(page);
          await until(async () => (await status(page))?.header?.slot === 0, { timeout: 3000, what: 'header' });
          assert.deepEqual((await status(page)).lines, [], 'no compact lines in landscape');
          const m = await page.evaluate(() => {
            const r = (el, what) => ({ what, ...el.getBoundingClientRect().toJSON() });
            const shownEls = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
            return {
              vw: window.innerWidth,
              vh: window.innerHeight,
              screen: r(document.querySelector('.screen'), 'the picture'),
              panel: r(document.getElementById('battle-panel'), 'panel'),
              others: [
                r(document.querySelector('.screen'), 'the picture'),
                ...shownEls('.bar > *').map((e) => r(e, `top bar ${e.id || e.className}`)),
                ...shownEls('#hud').map((e) => r(e, 'the status strip')),
                ...shownEls('#pad .vp-btn, #pad .vp-dpad').map((e) => r(e, `pad ${e.className}`)),
              ],
            };
          });
          assert.ok(m.panel.bottom <= m.vh + 0.5 && m.panel.top >= 0, `panel inside the viewport (${JSON.stringify(m.panel)})`);
          for (const o of m.others) assert.ok(!overlaps(m.panel, o), `panel ${JSON.stringify(m.panel)} overlaps ${o.what} ${JSON.stringify(o)}`);
          for (const b of await buttons(page)) assert.ok(b.width >= 44 && b.height >= 44 && b.bottom <= m.vh + 0.5, `≥44 px button inside the viewport (${JSON.stringify(b)})`);
          // Between menus: the panel hides in landscape.
          await page.evaluate(() => { window.fake.actor = null; });
          await until(async () => !(await shownEl(page, '#battle-panel')), { timeout: 3000, what: 'panel hidden between menus' });
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });
    }
  });
}
