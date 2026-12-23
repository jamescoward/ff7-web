// Tier 1 (Chromium + WebKit): the native Order screen (#376, Labs flag
// `native-order`) with a fake semantic source that simulates the game's main
// menu and Order screen as Tier 2 read them (#355 44b, #376 45a-45e): Circle
// on the Order row enters the party column (cursor on slot 0), Down and Up
// move the cursor and wrap, Circle picks, Circle on the same member toggles
// that member's row, Circle on another member swaps them (the panel's Swap,
// #387), Cross goes back.
// The backend is stubbed, so this runs without the Wasm core. Also checks the
// visible panel's layout (44 px targets, inside the picture, no horizontal
// scroll) in portrait and landscape.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const CROSS = 1 << 0;
const DOWN = 1 << 5;
const UP = 1 << 4;
const CIRCLE = 1 << 8;
const TRIANGLE = 1 << 9;

async function openApp(browser, query, { device = 'iPhone 14 Pro', menuRow = 5 } = {}) {
  const context = await browser.newContext({ ...(pw.devices[device] ?? {}) });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/js/backend.js', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: 'export async function createWorkerBackend() { window.pads = []; return { loaded: false, onFrameEnd() {}, setPad(m) { window.pads.push(m); } }; }',
  }));
  await page.goto(server.url + query);
  await page.evaluate(() => window.ff7web.ready);
  await page.evaluate((row0) => {
    // The game: main menu (10 rows, wraps), Order's party column, a pick.
    const sim = { inMenu: true, menuRow: row0, focus: 'main', cursor: 0, picked: null, ids: [0, 1, 2], rows: [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], frame: 0, prev: 0, failRead: false, cursorStuck: false, stuckAfterPick: false };
    window.sim = sim;
    let seen = 0;
    const onPress = (rising) => {
      const n = 3;
      if (sim.focus === 'main') {
        if (rising & (1 << 5)) sim.menuRow = (sim.menuRow + 1) % 10;
        if (rising & (1 << 4)) sim.menuRow = (sim.menuRow + 9) % 10;
        if ((rising & (1 << 8)) && sim.menuRow === 5) { sim.focus = 'party'; sim.cursor = 0; }
        return;
      }
      if (!sim.cursorStuck && !(sim.stuckAfterPick && sim.focus === 'picked')) {
        if (rising & (1 << 5)) sim.cursor = (sim.cursor + 1) % n;
        if (rising & (1 << 4)) sim.cursor = (sim.cursor + n - 1) % n;
      }
      if (rising & (1 << 0)) { if (sim.focus === 'picked') { sim.focus = 'party'; sim.picked = null; } else sim.focus = 'main'; }
      if (rising & (1 << 8)) {
        if (sim.focus === 'party') { sim.focus = 'picked'; sim.picked = sim.cursor; return; }
        if (sim.picked === sim.cursor) {
          const id = sim.ids[sim.cursor];
          sim.rows[id] = sim.rows[id] === 0xff ? 0xfe : 0xff;
        } else {
          const t = sim.ids[sim.picked]; sim.ids[sim.picked] = sim.ids[sim.cursor]; sim.ids[sim.cursor] = t;
        }
        sim.focus = 'party';
        sim.picked = null;
      }
    };
    // Every pad change in order, so a press shorter than a frame is not missed.
    setInterval(() => {
      sim.frame += 1;
      while (seen < window.pads.length) {
        const cur = window.pads[seen++];
        const rising = cur & ~sim.prev;
        sim.prev = cur;
        if (rising && sim.inMenu) onPress(rising);
      }
    }, 1000 / 60);
    const screen = window.ff7web.orderScreen;
    screen.setSource({
      get frame() { return sim.frame; },
      orderScreen: async () => {
        if (sim.failRead) return { value: null, confirmed: false, reason: 'read failed' };
        if (!sim.inMenu || sim.menuRow !== 5) return { value: { onOrderRow: false, cursor: null, rows: null }, confirmed: true };
        return { value: { onOrderRow: true, cursor: sim.cursor, rows: sim.rows.slice() }, confirmed: true };
      },
      party: async () => ({ value: sim.ids.slice(), confirmed: true }),
    });
    screen.setGate({ active: true });
  }, menuRow);
  return { context, page, errors };
}
const pads = (page) => page.evaluate(() => window.pads.slice());
const pressed = (list) => list.filter((m) => m !== 0);
const visible = (page) => page.locator('#native-order').isVisible();
const member = (page, slot) => page.locator(`#native-order .nor-member[data-slot="${slot}"]`);
const focus = (page) => page.evaluate(() => window.ff7web.orderScreen.focus);
async function tapPad(page, btn) {
  const sel = ['up', 'down', 'left', 'right'].includes(btn) ? `[data-dir="${btn}"]` : `[data-btn="${btn}"]`;
  const r = await page.locator(sel).first().boundingBox();
  await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
}
/** Enter the party column with the classic pad's Circle, as a player would. */
async function enterOrder(page) {
  await tapPad(page, 'circle');
  await until(() => visible(page), { timeout: 3000, what: 'panel shown after Circle on Order' });
  await until(() => member(page, 0).isEnabled(), { timeout: 3000, what: 'members tappable' });
}

for (const name of BROWSERS) {
  describe(`native Order screen: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off: no panel, no polling, no input', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        await page.waitForTimeout(400);
        assert.equal(await visible(page), false);
        assert.equal(await page.evaluate(() => window.ff7web.orderScreen.running), false);
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('hidden on the Order row until Circle enters the party column; shows each member\'s row; sends nothing by itself', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await page.waitForTimeout(500);
        assert.equal(await visible(page), false, 'the main column has the focus');
        assert.equal(await focus(page), 'main');
        await page.evaluate(() => { window.sim.rows[1] = 0xfe; });
        await enterOrder(page);
        assert.equal(await focus(page), 'party');
        assert.equal(await member(page, 0).textContent(), 'Character #0: Front');
        assert.equal(await member(page, 1).textContent(), 'Character #1: Back');
        assert.equal(await member(page, 0).getAttribute('data-cursor'), '');
        // An empty party slot is not offered.
        await page.evaluate(() => { window.sim.ids[2] = null; });
        await until(async () => (await page.locator('#native-order .nor-member').count()) === 2, { timeout: 3000, what: 'two members' });
        await page.evaluate(() => { window.sim.ids[2] = 2; });
        // A failed read changes nothing; leaving the Order row hides it.
        await page.evaluate(() => { window.sim.failRead = true; });
        await page.waitForTimeout(600);
        assert.equal(await visible(page), true);
        await page.evaluate(() => { window.sim.failRead = false; window.sim.inMenu = false; });
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'hidden when the menu closes' });
        assert.equal(await focus(page), 'main');
        assert.deepEqual(pressed(await pads(page)), [CIRCLE], 'only the player\'s own Circle');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a member tap moves the cursor there, then Circle, Circle toggles that member\'s row', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        await member(page, 1).click();
        await until(async () => (await page.locator('#native-order .nor-msg').textContent()) === 'Now in the back row', { timeout: 8000, what: 'row switched' });
        assert.deepEqual(await page.evaluate(() => window.sim.rows.slice(0, 3)), [0xff, 0xfe, 0xff], 'only Barret moved');
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, DOWN, CIRCLE, CIRCLE]);
        assert.equal(await page.evaluate(() => window.pads.at(-1)), 0, 'released');
        assert.equal(await member(page, 1).textContent(), 'Character #1: Back');
        assert.deepEqual(await page.evaluate(() => window.ff7web.orderScreen.last), { ok: true, toggled: true, id: 1 });
        // Again from slot 1 to slot 0: Up, Circle, Circle.
        await until(() => member(page, 0).isEnabled(), { timeout: 3000, what: 'tappable again' });
        await member(page, 0).click();
        await until(async () => (await page.evaluate(() => window.sim.rows[0])) === 0xfe, { timeout: 8000, what: 'Cloud moved' });
        await until(async () => (await page.evaluate(() => window.ff7web.orderScreen.last?.id)) === 0, { timeout: 3000, what: 'confirmed' });
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, DOWN, CIRCLE, CIRCLE, UP, CIRCLE, CIRCLE]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('#387 Swap, then two members: the cursor moves to the first, Circle, to the second, Circle; the slots swap', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        const hint = () => page.locator('#native-order .nor-hint').textContent();
        await page.locator('#native-order .nor-swap').click();
        assert.equal(await page.locator('#native-order .nor-swap').getAttribute('aria-pressed'), 'true');
        assert.equal(await hint(), 'Swap: tap the first member');
        await member(page, 0).click();
        assert.equal(await member(page, 0).getAttribute('data-swap-first'), '');
        assert.equal(await hint(), 'Swap: tap the member to swap with');
        await page.waitForTimeout(300);
        assert.deepEqual(pressed(await pads(page)), [CIRCLE], 'nothing sent for the first member');
        await member(page, 2).click();
        await until(async () => (await page.locator('#native-order .nor-msg').textContent()) === 'Swapped', { timeout: 10000, what: 'swap confirmed' });
        assert.deepEqual(await page.evaluate(() => window.sim.ids.slice()), [2, 1, 0]);
        assert.deepEqual(await page.evaluate(() => window.sim.rows.slice(0, 3)), [0xff, 0xff, 0xff], 'no row changed');
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, CIRCLE, DOWN, DOWN, CIRCLE]);
        assert.equal(await page.evaluate(() => window.pads.at(-1)), 0, 'released');
        assert.deepEqual(await page.evaluate(() => window.ff7web.orderScreen.last), { ok: true, swapped: true, a: 0, b: 2 });
        assert.equal(await page.evaluate(() => window.ff7web.orderScreen.swapping), null, 'one swap per tap of Swap');
        assert.equal(await hint(), 'Tap a member to switch front/back row');
        await until(async () => (await member(page, 0).textContent()) === 'Character #2: Front', { timeout: 3000, what: 'slot 0 shows Tifa' });
        // A second swap from the cursor on slot 2: Up to slot 1, Circle, Down to slot 2, Circle.
        await until(() => member(page, 1).isEnabled(), { timeout: 3000, what: 'tappable again' });
        await page.locator('#native-order .nor-swap').click();
        await member(page, 1).click();
        await member(page, 2).click();
        await until(async () => (await page.evaluate(() => window.ff7web.orderScreen.last?.b)) === 2 && (await page.evaluate(() => window.ff7web.orderScreen.last?.a)) === 1, { timeout: 10000, what: 'second swap confirmed' });
        assert.deepEqual(await page.evaluate(() => window.sim.ids.slice()), [2, 0, 1]);
        assert.deepEqual(pressed(await pads(page)).slice(5), [UP, CIRCLE, DOWN, CIRCLE]);
        // The toggle still works after a swap.
        await until(() => member(page, 0).isEnabled(), { timeout: 3000, what: 'tappable again' });
        await member(page, 0).click();
        await until(async () => (await page.evaluate(() => window.sim.rows[2])) === 0xfe, { timeout: 8000, what: 'Tifa (slot 0) moved' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('#387 a second tap on the first member unpicks it, Swap again turns it off: nothing is sent', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        await page.locator('#native-order .nor-swap').click();
        await member(page, 1).click();
        assert.deepEqual(await page.evaluate(() => window.ff7web.orderScreen.swapping), { first: 1 });
        await member(page, 1).click();
        assert.deepEqual(await page.evaluate(() => window.ff7web.orderScreen.swapping), { first: null });
        assert.equal(await member(page, 1).getAttribute('data-swap-first'), null);
        await page.locator('#native-order .nor-swap').click();
        assert.equal(await page.evaluate(() => window.ff7web.orderScreen.swapping), null);
        assert.equal(await page.locator('#native-order .nor-swap').getAttribute('aria-pressed'), 'false');
        await page.waitForTimeout(500);
        assert.deepEqual(pressed(await pads(page)), [CIRCLE], 'only the player\'s own Circle');
        assert.deepEqual(await page.evaluate(() => window.sim.ids.slice()), [0, 1, 2]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('#387 a cursor that does not move after the pick stops the swap: no second Circle, and the focus is unknown', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        await page.evaluate(() => { window.sim.stuckAfterPick = true; });
        await page.locator('#native-order .nor-swap').click();
        await member(page, 0).click();
        await member(page, 1).click();
        await until(async () => (await page.locator('#native-order .nor-msg').textContent()) === 'Stopped: the cursor did not move as planned', { timeout: 8000, what: 'stopped' });
        await page.waitForTimeout(1500);
        assert.equal(pressed(await pads(page)).filter((m) => m === CIRCLE).length, 2, 'the entering Circle and the pick only');
        assert.deepEqual(await page.evaluate(() => window.sim.ids.slice()), [0, 1, 2]);
        assert.equal(await focus(page), 'unknown');
        assert.equal(await member(page, 0).isEnabled(), false, 'taps off');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a cursor that does not move stops the plan: no Circle is sent', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        await page.evaluate(() => { window.sim.cursorStuck = true; });
        await member(page, 2).click();
        await until(async () => (await page.locator('#native-order .nor-msg').textContent()) === 'Stopped: the cursor did not move as planned', { timeout: 5000, what: 'stopped' });
        await page.waitForTimeout(1500);
        const sent = pressed(await pads(page));
        assert.equal(sent.filter((m) => m === CIRCLE).length, 1, 'only the entering Circle');
        assert.deepEqual(await page.evaluate(() => window.sim.rows.slice(0, 3)), [0xff, 0xff, 0xff]);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('other input on the Order screen turns the taps off until the cursor leaves Order; Back presses Cross', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        // Directions keep the focus (the cursor is read back).
        await tapPad(page, 'down');
        await until(async () => (await member(page, 1).getAttribute('data-cursor')) === '', { timeout: 3000, what: 'cursor on slot 2' });
        assert.equal(await focus(page), 'party');
        // A pad Circle picks a member the panel did not choose: unknown.
        await tapPad(page, 'circle');
        await until(async () => (await focus(page)) === 'unknown', { timeout: 2000, what: 'focus unknown' });
        await until(async () => !(await member(page, 0).isEnabled()), { timeout: 2000, what: 'taps off' });
        assert.match(await page.locator('#native-order .nor-msg').textContent(), /Pad used/);
        // The player cancels and leaves Order; the panel resets with the main column.
        await page.evaluate(() => { window.sim.focus = 'main'; window.sim.picked = null; window.sim.menuRow = 6; });
        await until(async () => (await focus(page)) === 'main', { timeout: 3000, what: 'reset off the Order row' });
        await page.evaluate(() => { window.sim.menuRow = 5; });
        await page.waitForTimeout(400);
        await enterOrder(page);
        await page.locator('#native-order .nor-back').click();
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'hidden after Back' });
        assert.equal(await page.evaluate(() => window.sim.focus), 'main');
        assert.equal(pressed(await pads(page)).at(-1), CROSS);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('the classic pad still works while the panel is up; Hide uncovers the picture until Order is left', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-order');
      try {
        await enterOrder(page);
        await tapPad(page, 'triangle');
        await until(async () => (await pads(page)).includes(TRIANGLE), { timeout: 2000, what: 'classic pad Triangle' });
        await page.locator('#native-order .nor-hide').click();
        assert.equal(await visible(page), false);
        await page.waitForTimeout(600);
        assert.equal(await visible(page), false, 'stays hidden while Order is open');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const [device, labs] of [
      ['iPhone 14 Pro', 'native-order'],
      ['iPhone 14 Pro landscape', 'native-order'],
      ['iPhone 14 Pro', 'native-order,safe-layout'],
      ['iPhone 14 Pro landscape', 'native-order,safe-layout'],
    ]) {
      test(`layout (${device}, ${labs}): covers the picture, 44 px targets, no horizontal scroll`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openApp(browser, `?labs=${labs}`, { device });
        try {
          await enterOrder(page);
          const box = await page.locator('#native-order').boundingBox();
          const pic = await page.locator('#screen').boundingBox();
          assert.ok(Math.abs(box.x - pic.x) < 1 && Math.abs(box.width - pic.width) < 1, 'covers the picture width');
          assert.ok(Math.abs(box.y - pic.y) < 1 && Math.abs(box.height - pic.height) < 1, 'covers the picture height');
          for (const b of await page.locator('#native-order .btn').all()) {
            const r = await b.boundingBox();
            assert.ok(r.height >= 44 && r.width >= 44, `target ${JSON.stringify(r)} is at least 44 px`);
          }
          const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflowX, false, 'no horizontal scroll');
          assert.deepEqual(errors, []);
        } finally { await context.close(); }
      });
    }
  });
}
