// Tier 1 (Node): #287 part 2, the player's window colours on the menu theme.
// Pure helpers (corner check, contrast fit, two-triangle shading) and the
// poll in createMenuTheme with fake labs, timers, document element and
// readings. No emulator core and no game data: the colours here are made up.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  contrastRatio, CORNER_TOKENS, createMenuTheme, DEFAULT_TEXT, DISABLED_MIN, fitCorner, IMAGE_TOKEN,
  MENU_THEME_FLAG, rgbCss, shadeQuad, TEXT_MIN, validCorners,
} from '../js/menu-theme.js';

// Dark enough that the contrast fit keeps them as they are (checked below).
const TL = { r: 120, g: 10, b: 20 };
const TR = { r: 10, g: 90, b: 30 };
const BL = { r: 20, g: 30, b: 140 };
const BR = { r: 60, g: 50, b: 40 };
const CORNERS = [TL, TR, BL, BR];
const TARGETS = [
  [DEFAULT_TEXT['--ffw-text'], TEXT_MIN], [DEFAULT_TEXT['--ffw-accent'], TEXT_MIN],
  [DEFAULT_TEXT['--ffw-muted'], TEXT_MIN], [DEFAULT_TEXT['--ffw-disabled'], DISABLED_MIN],
];
const passes = (c) => TARGETS.every(([t, min]) => contrastRatio(t, rgbCss(c)) >= min);

describe('window colours: helpers', () => {
  test('validCorners accepts four byte triples and nothing else', () => {
    assert.deepEqual(validCorners(CORNERS), CORNERS);
    for (const c of CORNERS) assert.ok(passes(c), `fixture ${rgbCss(c)} needs no fit`);
    assert.equal(validCorners(null), null);
    assert.equal(validCorners(CORNERS.slice(0, 3)), null);
    assert.equal(validCorners([...CORNERS.slice(0, 3), { r: 256, g: 0, b: 0 }]), null);
    assert.equal(validCorners([...CORNERS.slice(0, 3), { r: 1.5, g: 0, b: 0 }]), null);
  });

  test('fitCorner keeps a dark corner and darkens a light one just enough, keeping its hue', () => {
    const dark = { r: 0, g: 40, b: 120 };
    assert.ok(passes(dark));
    assert.deepEqual(fitCorner(dark, TARGETS), dark);
    for (const light of [{ r: 255, g: 255, b: 255 }, { r: 250, g: 220, b: 60 }, { r: 120, g: 200, b: 255 }]) {
      const f = fitCorner(light, TARGETS);
      assert.ok(passes(f), `${rgbCss(light)} -> ${rgbCss(f)} passes`);
      // Hue kept: the channels keep their order, scaled by about one factor.
      const k = f.r / light.r;
      for (const ch of ['g', 'b']) assert.ok(Math.abs(f[ch] - light[ch] * k) <= 1.01, `${ch} scaled with r`);
      // Just enough: about 2% brighter would fail.
      const brighter = { r: Math.min(255, Math.ceil(f.r * 1.02) + 1), g: Math.min(255, Math.ceil(f.g * 1.02) + 1), b: Math.min(255, Math.ceil(f.b * 1.02) + 1) };
      assert.equal(passes(brighter), false, `${rgbCss(brighter)} fails`);
    }
  });

  test('shadeQuad: exact corners, two Gouraud triangles split on the top-right/bottom-left diagonal', () => {
    const w = 5;
    const h = 5;
    const px = shadeQuad(CORNERS, w, h);
    const at = (x, y) => { const i = 4 * (y * w + x); return { r: px[i], g: px[i + 1], b: px[i + 2], a: px[i + 3] }; };
    assert.deepEqual(at(0, 0), { ...TL, a: 255 });
    assert.deepEqual(at(4, 0), { ...TR, a: 255 });
    assert.deepEqual(at(0, 4), { ...BL, a: 255 });
    assert.deepEqual(at(4, 4), { ...BR, a: 255 });
    // On the diagonal only TR and BL count: the centre is their mean, not the four-corner mean.
    assert.deepEqual(at(2, 2), { r: 15, g: 60, b: 85, a: 255 });
    // Top edge: TL to TR only; bottom edge: BL to BR only.
    assert.deepEqual(at(2, 0), { r: 65, g: 50, b: 25, a: 255 });
    assert.deepEqual(at(2, 4), { r: 40, g: 40, b: 90, a: 255 });
  });

  test('shading never gets lighter than its lightest corner, so fitted corners cover the whole window', () => {
    const fitted = [{ r: 255, g: 255, b: 255 }, { r: 250, g: 220, b: 60 }, { r: 0, g: 0, b: 0 }, { r: 120, g: 200, b: 255 }].map((c) => fitCorner(c, TARGETS));
    const px = shadeQuad(fitted, 16, 16);
    for (let i = 0; i < px.length; i += 4) {
      const c = { r: px[i], g: px[i + 1], b: px[i + 2] };
      assert.ok(passes(c), `pixel ${i / 4} ${rgbCss(c)}`);
    }
  });
});

// Fakes for the poll.
function fakeLabs(on) {
  let state = on;
  const cbs = new Set();
  return {
    isOn: (f) => f === MENU_THEME_FLAG && state,
    onChange: (cb) => { cbs.add(cb); return () => cbs.delete(cb); },
    set(v) { state = v; for (const cb of cbs) cb(MENU_THEME_FLAG); },
  };
}
function fakeTimers() {
  const live = new Map();
  let n = 0;
  return {
    setInterval: (fn) => { live.set(++n, fn); return n; },
    clearInterval: (h) => { live.delete(h); },
    async fire() { for (const fn of [...live.values()]) await fn(); },
    get count() { return live.size; },
  };
}
function fakeDocEl() {
  const props = new Map();
  return {
    dataset: {},
    ownerDocument: undefined,
    style: { setProperty: (n, v) => props.set(n, v), removeProperty: (n) => props.delete(n) },
    props,
  };
}
const fakeRoot = () => ({ classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } } });
const flush = () => new Promise((r) => setImmediate(r));

function setup({ on = true, reading = { value: CORNERS, confirmed: true }, image = () => 'data:image/png;base64,AAAA' } = {}) {
  const labs = fakeLabs(on);
  const timers = fakeTimers();
  const docEl = fakeDocEl();
  const images = [];
  const theme = createMenuTheme({
    labs, roots: [fakeRoot()], docEl, timers,
    makeImage: (px, w, h) => { images.push({ px, w, h }); return image(px, w, h); },
  });
  const src = { reading, calls: 0, async windowColors() { this.calls++; if (this.reading instanceof Error) throw this.reading; return this.reading; } };
  return { labs, timers, docEl, theme, src, images };
}

describe('window colours: poll and apply', () => {
  test('flag on with a confirmed reading: the corners, gradient and image are set', async () => {
    const { theme, src, docEl, images } = setup();
    theme.setSource(src);
    await flush();
    assert.equal(src.calls, 1);
    assert.equal(docEl.dataset.menuColors, 'image');
    assert.deepEqual(CORNER_TOKENS.map((n) => docEl.props.get(n)), CORNERS.map(rgbCss));
    assert.equal(docEl.props.get('--ffw-top'), 'rgb(65, 50, 25)');
    assert.equal(docEl.props.get('--ffw-bottom'), 'rgb(40, 40, 90)');
    assert.equal(docEl.props.get(IMAGE_TOKEN), 'url("data:image/png;base64,AAAA")');
    assert.deepEqual(theme.colors, CORNERS);
    assert.equal(images.length, 1);
  });

  test('an unchanged reading draws nothing new; a changed one redraws', async () => {
    const { theme, src, timers, images, docEl } = setup();
    theme.setSource(src);
    await flush();
    await timers.fire();
    assert.equal(src.calls, 2);
    assert.equal(images.length, 1);
    src.reading = { value: [TR, TL, BR, BL], confirmed: true };
    await timers.fire();
    assert.equal(images.length, 2);
    assert.equal(docEl.props.get('--ffw-tl'), rgbCss(TR));
  });

  test('no confirmed reading: the default tokens stay', async () => {
    for (const reading of [{ value: null, confirmed: false }, { value: CORNERS, confirmed: false }, { value: [TL], confirmed: true }]) {
      const { theme, src, docEl } = setup({ reading });
      theme.setSource(src);
      await flush();
      assert.equal('menuColors' in docEl.dataset, false, JSON.stringify(reading));
      assert.equal(docEl.props.size, 0);
      assert.equal(theme.colors, null);
    }
  });

  test('a reading going unconfirmed clears the colours; a failed read keeps them', async () => {
    const { theme, src, timers, docEl } = setup();
    theme.setSource(src);
    await flush();
    src.reading = new Error('read failed');
    await timers.fire();
    assert.equal(docEl.dataset.menuColors, 'image', 'a thrown read keeps the last colours');
    src.reading = { error: 'no backend' };
    await timers.fire();
    assert.equal(docEl.dataset.menuColors, 'image', 'a read without a value keeps them');
    src.reading = { value: null, confirmed: false };
    await timers.fire();
    assert.equal('menuColors' in docEl.dataset, false);
    assert.equal(docEl.props.size, 0);
  });

  test('flag off (default): no read, nothing set; switching it off clears and stops', async () => {
    const { theme, src, docEl, timers, labs } = setup({ on: false });
    theme.setSource(src);
    await flush();
    assert.equal(src.calls, 0);
    assert.equal(timers.count, 0);
    assert.equal(docEl.props.size, 0);
    labs.set(true);
    await flush();
    assert.equal(docEl.dataset.menuColors, 'image');
    labs.set(false);
    assert.equal(timers.count, 0);
    assert.equal('menuColors' in docEl.dataset, false);
    assert.equal(docEl.props.size, 0);
  });

  test('without a canvas the plain gradient from the fitted corners stands in', async () => {
    const { theme, src, docEl } = setup({ image: () => null });
    theme.setSource(src);
    await flush();
    assert.equal(docEl.dataset.menuColors, 'gradient');
    assert.equal(docEl.props.has(IMAGE_TOKEN), false);
    assert.equal(docEl.props.get('--ffw-top'), 'rgb(65, 50, 25)');
  });

  test('game memory: polls only with the gate open and a backend; the gate closing clears', async () => {
    const reads = [];
    const labs = fakeLabs(true);
    const timers = fakeTimers();
    const docEl = fakeDocEl();
    const theme = createMenuTheme({
      labs, roots: [], docEl, timers, makeImage: () => 'data:x',
      semanticFor: () => ({ async windowColors() { reads.push(1); return { value: CORNERS, confirmed: true }; } }),
    });
    theme.setBackend({ readMem: async () => new Uint8Array(0), frame: 0 });
    await flush();
    assert.equal(reads.length, 0, 'gate closed: no read');
    theme.setGate({ active: true });
    await flush();
    assert.equal(reads.length, 1);
    assert.equal(docEl.dataset.menuColors, 'image');
    theme.setGate({ active: false });
    assert.equal(timers.count, 0);
    assert.equal('menuColors' in docEl.dataset, false);
  });
});
