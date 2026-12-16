// Tier 1 (Chromium + WebKit): the native Status screen (#354, Labs flag
// `native-status`) with a fake semantic source that simulates the game's
// Status screen: a member index that R1 moves forward and L1 back, wrapping
// (#353 save-boot-43d, 43e). The backend is stubbed, so this runs without
// the Wasm core. Also checks the visible panel's layout (44 px targets,
// inside the picture, no horizontal scroll) in portrait and landscape.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BROWSERS, launch, loadPlaywright, serveWeb, until } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const L1 = 1 << 10;
const R1 = 1 << 11;
const TRIANGLE = 1 << 9;

async function openApp(browser, query, { device = 'iPhone 14 Pro', open = true } = {}) {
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
  await page.evaluate((open0) => {
    const sim = {
      open: open0, member: 0, prev: 0, failRead: false, unconfirmedMp: false, memberUnread: false, equipUnconfirmed: false,
      ids: [0, 1, 2],
      hp: [314, 220, 180], maxHp: [450, 500, 400], mp: [54, 12, 30], maxMp: [60, 20, 40], limit: [100, 50, 200],
      weapon: [0, 1, 2], armor: [3, 4, 5],
    };
    window.sim = sim;
    setInterval(() => {
      const cur = window.pads.length ? window.pads[window.pads.length - 1] : 0;
      const rising = cur & ~sim.prev;
      sim.prev = cur;
      if (!sim.open) return;
      if (rising & (1 << 11)) sim.member = (sim.member + 1) % 3;
      if (rising & (1 << 10)) sim.member = (sim.member + 2) % 3;
    }, 1000 / 60);
    const screen = window.ff7web.statusScreen;
    screen.setSource({
      statusScreen: async () => {
        if (sim.failRead) return { value: null, confirmed: false, reason: 'read failed' };
        if (!sim.open) return { value: { open: false, member: null }, confirmed: true, reason: 'not the Status screen' };
        return { value: { open: true, member: sim.memberUnread ? null : sim.member }, confirmed: true };
      },
      party: async () => ({ value: sim.ids.slice(), confirmed: true }),
      partyStatus: async (s) => (sim.ids[s] === null ? { value: null, confirmed: true, reason: 'empty slot' } : { value: { hp: sim.hp[s], maxHp: sim.maxHp[s], mp: sim.unconfirmedMp ? null : sim.mp[s], maxMp: sim.unconfirmedMp ? null : sim.maxMp[s], limit: sim.limit[s], atb: null }, confirmed: true }),
      equipment: async (s) => (sim.ids[s] === null ? { value: null, confirmed: true, reason: 'empty slot' } : {
        value: { record: sim.ids[s], weapon: sim.weapon[s], armor: sim.armor[s], accessory: null, weaponMateria: [{ id: 53, ap: 40000 }, null], armorMateria: [null] },
        confirmed: !sim.equipUnconfirmed,
      }),
    });
    screen.setGate({ active: true });
  }, open);
  return { context, page, errors };
}
const pads = (page) => page.evaluate(() => window.pads.slice());
const pressed = (list) => list.filter((m) => m !== 0);
const visible = (page) => page.locator('#native-status').isVisible();
const title = (page) => page.locator('#native-status .nst-title').textContent();
const valueOf = (page, key) => page.locator(`#native-status dd[data-key="${key}"]`).textContent();
const keys = (page) => page.locator('#native-status dd').evaluateAll((els) => els.map((e) => e.dataset.key));

for (const name of BROWSERS) {
  describe(`native Status screen: ${name}`, () => {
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
        assert.equal(await page.evaluate(() => window.ff7web.statusScreen.running), false);
        assert.deepEqual(await pads(page), []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('shown only while the Status screen is open, with the member\'s confirmed values; sends nothing by itself', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-status', { open: false });
      try {
        await page.waitForTimeout(400);
        assert.equal(await visible(page), false);
        await page.evaluate(() => { window.sim.open = true; });
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        await until(async () => (await keys(page)).length === 8, { timeout: 3000, what: 'value lines' });
        assert.equal(await title(page), 'Status: slot 1 (character #0)');
        assert.equal(await valueOf(page, 'hp'), '314/450');
        assert.equal(await valueOf(page, 'mp'), '54/60');
        assert.equal(await valueOf(page, 'limit'), '100/255');
        assert.equal(await valueOf(page, 'weapon'), '#0');
        assert.equal(await valueOf(page, 'armor'), '#3');
        assert.equal(await valueOf(page, 'accessory'), 'none');
        assert.equal(await valueOf(page, 'weaponMateria'), '#53, —');
        // An unconfirmed value is left out, not guessed.
        await page.evaluate(() => { window.sim.unconfirmedMp = true; });
        await until(async () => !(await keys(page)).includes('mp'), { timeout: 3000, what: 'MP left out' });
        assert.ok((await keys(page)).includes('hp'));
        // An unconfirmed equipment read is left out as a whole.
        await page.evaluate(() => { window.sim.equipUnconfirmed = true; });
        await until(async () => !(await keys(page)).includes('weapon'), { timeout: 3000, what: 'equipment left out' });
        assert.deepEqual(await keys(page), ['hp', 'limit']);
        await page.evaluate(() => { window.sim.equipUnconfirmed = false; window.sim.unconfirmedMp = false; });
        // An empty party slot read back: the heading with no values.
        await page.evaluate(() => { window.sim.ids[0] = null; });
        await until(async () => (await keys(page)).length === 0, { timeout: 3000, what: 'empty slot: no values' });
        assert.equal(await title(page), 'Status: slot 1');
        await page.evaluate(() => { window.sim.ids[0] = 0; });
        await until(async () => (await keys(page)).length === 8, { timeout: 3000, what: 'values back' });
        // An unread member: the panel stays up with no values.
        await page.evaluate(() => { window.sim.memberUnread = true; });
        await until(async () => (await keys(page)).length === 0, { timeout: 3000, what: 'no values' });
        assert.equal(await title(page), 'Status');
        // A failed read changes nothing; leaving the Status screen hides it.
        await page.evaluate(() => { window.sim.memberUnread = false; window.sim.failRead = true; });
        await page.waitForTimeout(600);
        assert.equal(await visible(page), true);
        await page.evaluate(() => { window.sim.failRead = false; window.sim.open = false; });
        await until(async () => !(await visible(page)), { timeout: 3000, what: 'hidden when Status closes' });
        assert.deepEqual(await pads(page), [], 'a read-only panel sends no input unless Prev or Next is tapped');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('Next and Prev press R1 and L1; the panel follows the member read back', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-status');
      try {
        await until(async () => (await title(page)) === 'Status: slot 1 (character #0)', { timeout: 3000, what: 'slot 1' });
        const enabled = () => page.locator('#native-status .nst-next').isEnabled();
        await page.locator('#native-status .nst-next').click();
        await until(async () => (await title(page)) === 'Status: slot 2 (character #1)', { timeout: 3000, what: 'slot 2' });
        assert.equal(await valueOf(page, 'hp'), '220/500');
        await until(enabled, { timeout: 2000, what: 'Next on again' });
        await page.locator('#native-status .nst-next').click();
        await until(async () => (await title(page)) === 'Status: slot 3 (character #2)', { timeout: 3000, what: 'slot 3' });
        await until(enabled, { timeout: 2000, what: 'Prev on again' });
        await page.locator('#native-status .nst-prev').click();
        await until(async () => (await title(page)) === 'Status: slot 2 (character #1)', { timeout: 3000, what: 'back to slot 2' });
        await until(enabled, { timeout: 2000, what: 'released' });
        // Two taps at once: the second comes while the first press runs and is ignored.
        await page.evaluate(() => { window.ff7web.statusScreen.tapAction('prev'); window.ff7web.statusScreen.tapAction('prev'); });
        await until(async () => (await title(page)) === 'Status: slot 1 (character #0)', { timeout: 3000, what: 'slot 1' });
        await page.waitForTimeout(300);
        assert.deepEqual(pressed(await pads(page)), [R1, R1, L1, L1], 'one press per tap; a tap while a press runs is ignored');
        assert.equal(await page.evaluate(() => window.pads.at(-1)), 0, 'released');
        assert.equal(await page.evaluate(() => window.ff7web.statusScreen.member), 0);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('the classic pad still works while the panel is up; Hide uncovers the picture until the screen closes', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '?labs=native-status');
      try {
        await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
        const tri = await page.locator('[data-btn="triangle"]').boundingBox();
        await page.touchscreen.tap(tri.x + tri.width / 2, tri.y + tri.height / 2);
        await until(async () => (await pads(page)).includes(TRIANGLE), { timeout: 2000, what: 'classic pad Triangle' });
        await page.locator('#native-status .nst-hide').click();
        assert.equal(await visible(page), false);
        await page.waitForTimeout(600);
        assert.equal(await visible(page), false, 'stays hidden while the screen is open');
        await page.evaluate(() => { window.sim.open = false; });
        await page.waitForTimeout(600);
        await page.evaluate(() => { window.sim.open = true; });
        await until(() => visible(page), { timeout: 3000, what: 'shown again on reopen' });
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    for (const [device, labs] of [
      ['iPhone 14 Pro', 'native-status'],
      ['iPhone 14 Pro landscape', 'native-status'],
      ['iPhone 14 Pro', 'native-status,safe-layout'],
      ['iPhone 14 Pro landscape', 'native-status,safe-layout'],
    ]) {
      test(`layout (${device}, ${labs}): covers the picture, 44 px targets, no horizontal scroll`, async (t) => {
        if (skip) return t.skip(skip);
        const { context, page, errors } = await openApp(browser, `?labs=${labs}`, { device });
        try {
          await until(() => visible(page), { timeout: 3000, what: 'panel shown' });
          await until(async () => (await keys(page)).length === 8, { timeout: 3000, what: 'value lines' });
          const box = await page.locator('#native-status').boundingBox();
          const pic = await page.locator('#screen').boundingBox();
          assert.ok(Math.abs(box.x - pic.x) < 1 && Math.abs(box.width - pic.width) < 1, 'covers the picture width');
          assert.ok(Math.abs(box.y - pic.y) < 1 && Math.abs(box.height - pic.height) < 1, 'covers the picture height');
          for (const b of await page.locator('#native-status .btn').all()) {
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
