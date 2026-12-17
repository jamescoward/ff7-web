// Tier 1 (Chromium + WebKit, iPhone 14 Pro): the menu theme (#285, Labs flag
// `menu-theme`). The backend is stubbed, so this runs without the Wasm core or
// any game data. It checks that the flag puts the shared window class on every
// native panel's root and that its tokens resolve, that with the flag off
// nothing changes, the text contrast computed from the tokens, and the rows'
// touch size and shared selected state with the theme on.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import {
  BACKGROUND_TOKENS, contrastRatio, DISABLED_TOKEN, MENU_THEME_FLAG, parseColor, TEXT_TOKENS, THEME_CLASS, THEMED_PANELS,
} from '../js/menu-theme.js';
import { BROWSERS, launch, loadPlaywright, serveWeb } from './helpers.js';

const pw = loadPlaywright();
let server;
before(async () => { server = await serveWeb(); });
after(() => server?.close());

const STUB = 'export async function createWorkerBackend() { return { loaded: false, onFrameEnd() {}, setPad() {} }; }';
const ALL_TOKENS = [...TEXT_TOKENS, DISABLED_TOKEN, ...BACKGROUND_TOKENS, '--ffw-edge', '--ffw-edge-dark', '--ffw-row-edge', '--ffw-cursor', '--ffw-radius'];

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

// Per panel root: whether it has the class, and the computed look.
const panelLooks = (page, ids) => page.evaluate(({ ids, cls }) => ids.map((id) => {
  const el = document.getElementById(id);
  const cs = getComputedStyle(el);
  return {
    id, exists: true, themed: el.classList.contains(cls),
    bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, border: cs.borderTopWidth,
    radius: cs.borderTopLeftRadius, color: cs.color, numeric: cs.fontVariantNumeric, shadow: cs.textShadow,
  };
}), { ids, cls: THEME_CLASS });

const tokens = (page, names) => page.evaluate((names) => {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(names.map((n) => [n, cs.getPropertyValue(n).trim()]));
}, names);

describe('menu theme: contrast helper', () => {
  test('known ratios', () => {
    assert.equal(contrastRatio('#000', '#fff'), 21);
    assert.equal(contrastRatio('#777777', '#777777'), 1);
    assert.ok(Math.abs(contrastRatio('rgb(118, 118, 118)', '#ffffff') - 4.54) < 0.01);
    assert.deepEqual(parseColor('#0a1B2c'), [10, 27, 44]);
    assert.ok(Number.isNaN(contrastRatio('#ffffff80', '#000')), 'translucent colours are refused');
  });
});

for (const name of BROWSERS) {
  describe(`menu theme: ${name}`, () => {
    let browser;
    let skip;
    before(async () => {
      const r = await launch(pw, name);
      browser = r.browser;
      skip = r.skip;
    });
    after(() => browser?.close());

    test('flag off (default): no panel is themed and the panels look as before', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        assert.equal(await page.evaluate((f) => window.ff7web.labs.isOn(f), MENU_THEME_FLAG), false);
        assert.equal(await page.evaluate(() => 'menuThemeOn' in document.documentElement.dataset), false);
        const looks = await panelLooks(page, THEMED_PANELS);
        for (const l of looks) {
          assert.equal(l.themed, false, l.id);
          assert.equal(l.bgImage, 'none', `${l.id}: no gradient`);
          assert.equal(l.border, '0px', `${l.id}: no border`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: every native panel carries the theme and its tokens resolve', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        assert.equal(await page.evaluate(() => 'menuThemeOn' in document.documentElement.dataset), true);
        const tk = await tokens(page, ALL_TOKENS);
        for (const [k, v] of Object.entries(tk)) assert.notEqual(v, '', `${k} resolves`);
        for (const k of [...TEXT_TOKENS, DISABLED_TOKEN, ...BACKGROUND_TOKENS]) assert.ok(parseColor(tk[k]), `${k} is an opaque colour: ${tk[k]}`);
        const looks = await panelLooks(page, THEMED_PANELS);
        assert.equal(looks.length, 9, 'the six panels before #352, plus native-magic, native-status (#354) and native-order (#381)');
        for (const l of looks) {
          assert.equal(l.themed, true, l.id);
          assert.match(l.bgImage, /linear-gradient/, `${l.id}: gradient fill`);
          assert.equal(l.border, '2px', `${l.id}: border`);
          assert.equal(l.radius, tk['--ffw-radius'], `${l.id}: rounded corners`);
          assert.equal(contrastRatio(l.color, tk['--ffw-text']), 1, `${l.id}: light text`);
          assert.match(l.numeric, /tabular-nums/, `${l.id}: tabular figures`);
          assert.notEqual(l.shadow, 'none', `${l.id}: text shadow`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('contrast computed from the tokens: text 4.5:1, disabled 3:1 on every background', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        const tk = await tokens(page, [...TEXT_TOKENS, DISABLED_TOKEN, ...BACKGROUND_TOKENS]);
        for (const bg of BACKGROUND_TOKENS) {
          for (const fg of TEXT_TOKENS) {
            const r = contrastRatio(tk[fg], tk[bg]);
            assert.ok(r >= 4.5, `${fg} ${tk[fg]} on ${bg} ${tk[bg]}: ${r.toFixed(2)}:1`);
          }
          const r = contrastRatio(tk[DISABLED_TOKEN], tk[bg]);
          assert.ok(r >= 3, `${DISABLED_TOKEN} on ${bg}: ${r.toFixed(2)}:1`);
        }
      } finally { await context.close(); }
    });

    test('switching the flag in a visit adds and removes the theme', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page, errors } = await openApp(browser, '');
      try {
        const themed = async () => (await panelLooks(page, THEMED_PANELS)).map((l) => l.themed);
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, true), MENU_THEME_FLAG);
        assert.deepEqual(await themed(), THEMED_PANELS.map(() => true));
        await page.evaluate((f) => window.ff7web.labs.setFlag(f, false), MENU_THEME_FLAG);
        assert.deepEqual(await themed(), THEMED_PANELS.map(() => false));
        assert.equal(await page.evaluate(() => 'menuThemeOn' in document.documentElement.dataset), false);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('rows: 44 px targets, one chosen state, greyed disabled rows (main menu panel shown)', async (t) => {
      if (skip) return t.skip(skip);
      const { context, page } = await openApp(browser, `?labs=${MENU_THEME_FLAG}`);
      try {
        const m = await page.evaluate(() => {
          const root = document.getElementById('menu-panel');
          root.hidden = false;
          const btns = [...root.querySelectorAll('.btn')];
          const [a, b] = btns;
          b.setAttribute('data-chosen', '');
          const d = document.createElement('button');
          d.className = 'btn';
          d.disabled = true;
          d.textContent = 'x';
          root.append(d);
          const cs = (el) => getComputedStyle(el);
          return {
            n: btns.length,
            sizes: btns.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }),
            plain: cs(a).backgroundColor, chosen: cs(b).backgroundColor,
            disabledColor: cs(d).color, disabledOpacity: cs(d).opacity,
          };
        });
        const tk = await tokens(page, ['--ffw-row', '--ffw-row-on', DISABLED_TOKEN]);
        assert.ok(m.n >= 10, `menu rows: ${m.n}`);
        for (const [w, h] of m.sizes) assert.ok(w >= 44 && h >= 44, `row ${w}x${h}`);
        assert.equal(contrastRatio(m.plain, tk['--ffw-row']), 1, `plain row ${m.plain}`);
        assert.equal(contrastRatio(m.chosen, tk['--ffw-row-on']), 1, `chosen row ${m.chosen}`);
        assert.equal(contrastRatio(m.disabledColor, tk[DISABLED_TOKEN]), 1, `disabled text ${m.disabledColor}`);
        assert.equal(m.disabledOpacity, '1', 'disabled rows are greyed by colour, not faded');
      } finally { await context.close(); }
    });
  });
}
