// Tier 1 (Chromium + WebKit): the native Magic screen (#352, Labs flag
// `native-magic`) with a fake semantic source that simulates the game's
// Magic screen: a category page, a 3-column spell grid (7 rows a page,
// scrolling by one), a target page with a party cursor, Circle to go on,
// Cross to go back. The backend is stubbed, so this runs without the Wasm
// core. Also checks the visible panel's layout (44 px targets, inside the
// picture, no horizontal scroll) in portrait and landscape.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const DOWN = 1 << 5;
const RIGHT = 1 << 7;
const CROSS = 1 << 0;
const TRIANGLE = 1 << 9;
const CIRCLE = 1 << 8;

async function openApp(browser, query, { device = 'iPhone 14 Pro', page0 = 'category', fault = null } = {}) {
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
  await page.evaluate(({ p0, fault }) => {
    // Spells at list entries 0, 1, 2, 9 and 24; ids 0 and 1 are the ones the
    // panel offers (cast from the menu in Tier 2), so entry 24 holds id 1 to
    // reach a scrolled cell. Id 0 heals 50.
    const ids = Array(54).fill(0xff);
    for (const i of [0, 1, 2, 9]) ids[i] = i;
    ids[24] = 1;
    const sim = {
      frame: 1000, prev: 0, page: p0, category: 0, row: 0, offset: 0, column: 0, target: 0, chosen: null,
      hp: [200, 100, 100], maxHp: [600, 500, 400], mp: [300, 0, 0], failRead: false, fault,
    };
    window.sim = sim;
    setInterval(() => {
      const cur = window.pads.length ? window.pads[window.pads.length - 1] : 0;
      const rising = cur & ~sim.prev;
      sim.prev = cur;
      if (sim.page === 'category') {
        if (rising & (1 << 5)) sim.category = Math.min(2, sim.category + 1);
        if (rising & (1 << 4)) sim.category = Math.max(0, sim.category - 1);
        if (rising & (1 << 8)) sim.page = 'list';
        else if (rising & (1 << 0)) sim.page = null;
      } else if (sim.page === 'list') {
        if (rising & (1 << 5)) { if (sim.row < 6) sim.row++; else { sim.offset++; if (sim.fault === 'scroll') sim.row--; } }
        if (rising & (1 << 4)) { if (sim.row > 0) sim.row--; else if (sim.offset > 0) sim.offset--; }
        if (rising & (1 << 7)) sim.column = Math.min(2, sim.column + 1);
        if (rising & (1 << 6)) sim.column = Math.max(0, sim.column - 1);
        const index = (sim.offset + sim.row) * 3 + sim.column;
        if (rising & (1 << 8) && ids[index] !== 0xff) { sim.chosen = index; sim.page = 'target'; sim.target = 0; }
        else if (rising & (1 << 0)) sim.page = 'category';
      } else if (sim.page === 'target') {
        if (rising & (1 << 5)) sim.target = Math.min(2, sim.target + 1);
        if (rising & (1 << 4)) sim.target = Math.max(0, sim.target - 1);
        if (rising & (1 << 8)) {
          sim.mp[0] -= 4;
          if (sim.chosen === 0) sim.hp[sim.target] = Math.min(sim.maxHp[sim.target], sim.hp[sim.target] + 50);
        } else if (rising & (1 << 0)) sim.page = 'list';
      }
      sim.frame++;
    }, 1000 / 60);
    const screen = window.ff7web.magicScreen;
    screen.setSource({
      get frame() { return sim.frame; },
      // No page is read (#352): the panel tracks it; the sim's page stays inside the sim.
      magicScreen: async () => {
        if (sim.failRead) return { value: null, confirmed: false, reason: 'read failed' };
        if (!sim.page) return { value: { open: false, member: null, category: null, spellRow: null, spellOffset: null, spellColumn: null, target: null }, confirmed: true };
        return { value: { open: true, member: 0, category: sim.category, spellRow: sim.row, spellOffset: sim.offset, spellColumn: sim.column, target: sim.target }, confirmed: true };
      },
      magicSpells: async (m) => (m === 0 ? { value: ids.slice(), confirmed: true } : { value: null, confirmed: false }),
      partyStatus: async (s) => ({ value: { hp: sim.hp[s], maxHp: sim.maxHp[s], mp: sim.mp[s], maxMp: 300, limit: null, atb: null }, confirmed: true }),
    });
    screen.setGate({ active: true });
  }, { p0: page0, fault });
  return { context, page, errors };
}
const pads = (page) => page.evaluate(() => window.pads.slice());
const visible = (page) => page.locator('#native-magic').isVisible();
const pressed = (list) => list.filter((m) => m !== 0);
const msgText = (page) => page.locator('#native-magic .nmg-msg').textContent();
const sim = (page) => page.evaluate(() => ({ ...window.sim }));

for (const name of BROWSERS) {
  describe(`native Magic screen: ${name}`, () => {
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
        assert.equal(await page.evaluate(() => window.ff7web.magicScreen.running), false);
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('shown only while the Magic screen is open: one row per spell, three party rows', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic', { page0: null });
      try {
        await page.waitForTimeout(400);
        assert.equal(await visible(page), false);
        await page.evaluate(() => { window.sim.page = 'category'; });
        await until(() => visible(page), { timeout: 3000, what: 'panel shown on the category page' });
        await until(async () => (await page.locator('.nmg-spell').count()) === 5, { timeout: 3000, what: 'five spell rows' });
        assert.deepEqual(await page.locator('.nmg-spell').allTextContents(), ['Spell #0', 'Spell #1', 'Spell #2', 'Spell #9', 'Spell #1']);
        assert.equal(await page.locator('.nmg-member').count(), 3);
        await until(async () => !(await page.locator('.nmg-spell[data-index="0"]').isDisabled()), { timeout: 3000, what: 'id 0 offered' });
        assert.equal(await page.locator('.nmg-spell[data-index="1"]').isDisabled(), false, 'id 1 offered');
        assert.equal(await page.locator('.nmg-spell[data-index="2"]').isDisabled(), true, 'id 2 not cast from the menu in Tier 2: shown, not offered');
        assert.equal(await page.locator('.nmg-spell[data-index="9"]').isDisabled(), true);
        await page.evaluate(() => window.ff7web.magicScreen.tapSpell(2));
        await page.waitForTimeout(300);
        assert.equal(await page.locator('.nmg-member[data-slot="0"]').isDisabled(), true, 'party rows wait for the target page');
        // A failed read changes nothing; leaving the Magic screen hides it.
        await page.evaluate(() => { window.sim.failRead = true; });
        await page.waitForTimeout(600);
        assert.equal(await visible(page), true);
        await page.evaluate(() => { window.sim.failRead = false; window.sim.page = null; });
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'panel hidden when Magic closes' });
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('spell, then member, from the category page: exactly Circle, plans, Circle, Circle; the cast is confirmed', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic');
      try {
        await until(async () => (await page.locator('.nmg-spell').count()) === 5, { timeout: 3000, what: 'spell rows' });
        await page.locator('.nmg-spell[data-index="1"]').click();
        await until(async () => (await sim(page)).page === 'target', { timeout: 5000, what: 'target page' });
        assert.equal((await sim(page)).chosen, 1);
        await until(async () => !(await page.locator('.nmg-member[data-slot="2"]').isDisabled()), { timeout: 3000, what: 'party rows on' });
        await page.locator('.nmg-member[data-slot="2"]').click();
        await until(async () => (await msgText(page)).startsWith('Cast'), { timeout: 5000, what: 'cast confirmed' });
        assert.equal((await sim(page)).target, 2);
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, RIGHT, CIRCLE, DOWN, DOWN, CIRCLE]);
        assert.equal(await page.evaluate(() => window.ff7web.magicScreen.last.ok), true);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a spell past the first page scrolls the game list, every step checked', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic');
      try {
        await until(async () => (await page.locator('.nmg-spell').count()) === 5, { timeout: 3000, what: 'spell rows' });
        await page.locator('.nmg-spell[data-index="24"]').click();
        await until(async () => (await sim(page)).page === 'target', { timeout: 8000, what: 'target page' });
        const s = await sim(page);
        assert.equal(s.chosen, 24);
        assert.deepEqual([s.row, s.offset, s.column], [6, 2, 0]);
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, ...Array(8).fill(DOWN), CIRCLE]);
        assert.equal(await page.evaluate(() => window.ff7web.magicScreen.page), 'target');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('a cursor that does not move as planned stops the plan: no Circle after it', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic', { fault: 'scroll' });
      try {
        await until(async () => (await page.locator('.nmg-spell').count()) === 5, { timeout: 3000, what: 'spell rows' });
        // Entry 24 is grid row 8: six Downs, then a scroll the faulty game gets wrong.
        await page.locator('.nmg-spell[data-index="24"]').click();
        await until(async () => (await page.evaluate(() => window.ff7web.magicScreen.last))?.ok === false, { timeout: 8000, what: 'plan stopped' });
        await page.waitForTimeout(300);
        const sent = pressed(await pads(page));
        assert.equal(sent[0], CIRCLE, 'the Circle that opened the list');
        assert.ok(sent.slice(1).every((m) => m === DOWN), 'no Circle after the stop');
        assert.equal((await sim(page)).page, 'list');
        assert.match(await msgText(page), /Stopped/);
        assert.equal(await page.evaluate(() => window.pads.at(-1)), 0, 'released');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('other input on the Magic screen: the page is unknown, nothing is offered until it reopens', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic');
      try {
        await until(async () => !(await page.locator('.nmg-spell[data-index="0"]').isDisabled()), { timeout: 3000, what: 'spells offered on the opening page' });
        // Triangle does nothing in the simulator: only the mixer listener sees it.
        const tri = await page.locator('[data-btn="triangle"]').boundingBox();
        await page.touchscreen.tap(tri.x + tri.width / 2, tri.y + tri.height / 2);
        await until(async () => (await pads(page)).includes(TRIANGLE), { timeout: 2000, what: 'classic pad Triangle' });
        await until(async () => (await page.evaluate(() => window.ff7web.magicScreen.page)) === null, { timeout: 2000, what: 'page unknown' });
        await page.waitForTimeout(600);
        assert.equal(await visible(page), true);
        assert.equal(await page.locator('.nmg-spell[data-index="0"]').isDisabled(), true);
        assert.match(await msgText(page), /reopen/);
        const before = (await pads(page)).length;
        await page.evaluate(() => window.ff7web.magicScreen.tapSpell(0));
        await page.waitForTimeout(400);
        assert.equal((await pads(page)).length, before, 'a tap sends nothing');
        // Reopen: the opening page is known again.
        await page.evaluate(() => { window.sim.page = null; });
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'closed' });
        await page.evaluate(() => { window.sim.page = 'category'; });
        await until(async () => !(await page.locator('.nmg-spell[data-index="0"]').isDisabled()), { timeout: 3000, what: 'offered again' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('Back presses Cross and moves the tracked page back; Hide uncovers the picture until the screen closes', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-magic');
      try {
        await until(async () => !(await page.locator('.nmg-spell[data-index="0"]').isDisabled()), { timeout: 3000, what: 'spells offered' });
        await page.locator('.nmg-spell[data-index="0"]').click();
        await until(async () => (await sim(page)).page === 'target', { timeout: 8000, what: 'target page' });
        await until(async () => !(await page.locator('.nmg-member[data-slot="1"]').isDisabled()), { timeout: 3000, what: 'party rows on' });
        await page.locator('#native-magic .nmg-back').click();
        await until(async () => (await sim(page)).page === 'list', { timeout: 3000, what: 'back to the list' });
        assert.equal(await page.evaluate(() => window.ff7web.magicScreen.page), 'list');
        assert.deepEqual(pressed(await pads(page)), [CIRCLE, CIRCLE, CROSS]);
        await page.locator('#native-magic .nmg-hide').click();
        assert.equal(await visible(page), false);
        await page.waitForTimeout(600);
        assert.equal(await visible(page), false, 'stays hidden while the screen is open');
        await page.evaluate(() => { window.sim.page = null; });
        await page.waitForTimeout(600);
        await page.evaluate(() => { window.sim.page = 'category'; });
        await until(() => visible(page), { timeout: 3000, what: 'shown again on reopen' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const [device, labs] of [
      ['iPhone 14 Pro', 'native-magic'],
      ['iPhone 14 Pro landscape', 'native-magic'],
      ['iPhone 14 Pro', 'native-magic,safe-layout'],
      ['iPhone 14 Pro landscape', 'native-magic,safe-layout'],
    ]) {
      test(`layout (${device}, ${labs}): covers the picture, 44 px targets, no horizontal scroll`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openApp(browser, `?labs=${labs}`, { device });
        try {
          await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
          await until(async () => (await page.locator('.nmg-spell').count()) === 5, { timeout: 3000, what: 'spell rows' });
          const box = await page.locator('#native-magic').boundingBox();
          const pic = await page.locator('#screen').boundingBox();
          assert.ok(Math.abs(box.x - pic.x) < 1 && Math.abs(box.width - pic.width) < 1, 'covers the picture width');
          assert.ok(Math.abs(box.y - pic.y) < 1 && Math.abs(box.height - pic.height) < 1, 'covers the picture height');
          for (const b of await page.locator('#native-magic .btn').all()) {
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
