// Menu theme (#285), behind the Labs flag `menu-theme` (off by default): one
// shared window style for every native panel (main menu, battle panel, Item,
// Equip, Materia and Save screens). While the flag is on, each panel's root
// carries the class `ff-window` and <html> carries `data-menu-theme-on`; the
// look itself is CSS in css/app.css ("Menu theme"), drawn from scratch as
// design tokens (--ffw-*), so #287 can swap the gradient for the player's own
// window colours. With the flag off nothing is added, so the panels render
// exactly as before.
//
// #287 part 2: while the flag is on and the semantic gate is open, the theme
// polls layer.windowColors() (the player's four Config corner colours, decoded
// in semantic/) about once a second. With a confirmed reading the window
// background becomes those four corners, shaded as two Gouraud triangles like
// the console draws a four-point shaded quad, each corner first darkened (hue
// kept) just enough for the theme's text tokens to keep their contrast. With
// no confirmed reading the default tokens apply. Memory is only read, never
// written; which bytes and which corner is which come from semantic/.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { createSemantic } from './semantic/layer.js';

export const MENU_THEME_FLAG = 'menu-theme';
export const THEME_CLASS = 'ff-window';
// The panels' root element ids, as in index.html (native-save since #257, native-magic since #352, native-status since #354, native-order since #381).
export const THEMED_PANELS = ['menu-panel', 'battle-panel', 'native-item', 'native-equip', 'native-materia', 'native-save', 'native-magic', 'native-status', 'native-order'];

// The design tokens a test checks for contrast: text colours, and the
// backgrounds they are drawn on (both gradient stops, a row, a chosen row,
// a used save file).
export const TEXT_TOKENS = ['--ffw-text', '--ffw-accent', '--ffw-muted'];
export const DISABLED_TOKEN = '--ffw-disabled';
export const BACKGROUND_TOKENS = ['--ffw-top', '--ffw-bottom', '--ffw-row', '--ffw-row-on', '--ffw-row-used'];

// WCAG 2.x relative luminance and contrast ratio for opaque colours, given as
// '#rgb', '#rrggbb' or 'rgb(r, g, b)'. Returns NaN for anything else
// (translucent colours have no single contrast against a gradient).
export function parseColor(s) {
  const t = String(s).trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(t);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = /^#([0-9a-f]{6})$/.exec(t);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*(1|1\.0+|100%)\s*)?\)$/.exec(t);
  if (m) return [m[1], m[2], m[3]].map(Number);
  return null;
}
export function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a, b) {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return NaN;
  const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// --- #287 part 2: the player's window colours ---------------------------

// Set on <html> while the player's colours are applied: one opaque token per
// corner (after the contrast fit), and the shaded image.
export const CORNER_TOKENS = ['--ffw-tl', '--ffw-tr', '--ffw-bl', '--ffw-br'];
export const IMAGE_TOKEN = '--ffw-window-image';
export const COLORS_ATTR = 'menuColors'; // data-menu-colors on <html>
export const COLORS_HZ = 1;
// The contrast the theme promises (notes/285-menu-theme.md): text, accent and
// muted text 4.5:1, disabled text 3:1, on every window background.
export const TEXT_MIN = 4.5;
export const DISABLED_MIN = 3;
// The default text tokens (css/app.css), for when computed style is not available.
export const DEFAULT_TEXT = Object.freeze({ '--ffw-text': '#f4f6fb', '--ffw-accent': '#ffe08a', '--ffw-muted': '#ccd4ea', '--ffw-disabled': '#a9b5d8' });
export const SHADE_SIZE = 32;
// #286: the menu font's @font-face family (css/app.css) and the size used to
// ask the browser to load it. A face loads lazily, the first time text needs
// it, so a panel opened before then would draw in the fallback and then shift
// as the font swaps in. Loading it as soon as the flag is on avoids that; with
// the flag off it is never asked for.
export const MENU_FONT = 'FFW Menu';
export const MENU_FONT_LOAD = `16px "${MENU_FONT}"`;

const isByte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
const isRgb = (c) => c && isByte(c.r) && isByte(c.g) && isByte(c.b);
export const rgbCss = (c) => `rgb(${c.r}, ${c.g}, ${c.b})`;

/** Four { r, g, b } corners (top-left, top-right, bottom-left, bottom-right) or null. */
export function validCorners(v) {
  return Array.isArray(v) && v.length === 4 && v.every(isRgb) ? v.map(({ r, g, b }) => ({ r, g, b })) : null;
}

/**
 * The corner scaled towards black (hue kept) by the smallest step that gives
 * every text colour at least its minimum contrast against it. `texts` is
 * [[css colour, minimum ratio], ...]. Darkening only raises contrast with
 * light text, and black passes for every default text token.
 */
export function fitCorner(c, texts) {
  const ok = (k) => {
    const s = { r: Math.floor(c.r * k), g: Math.floor(c.g * k), b: Math.floor(c.b * k) };
    return texts.every(([t, min]) => contrastRatio(t, rgbCss(s)) >= min) ? s : null;
  };
  const whole = ok(1);
  if (whole) return whole;
  let lo = 0; // passes
  let hi = 1; // fails
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return ok(lo) ?? { r: 0, g: 0, b: 0 };
}

/**
 * RGBA pixels (w x h) of a four-point shaded quad drawn as two Gouraud
 * triangles, (top-left, top-right, bottom-left) and (top-right, bottom-left,
 * bottom-right), the way the console's shaded quad primitive splits it.
 * Corners are exact; the two triangles meet on the top-right/bottom-left
 * diagonal.
 */
export function shadeQuad([tl, tr, bl, br], w = SHADE_SIZE, h = SHADE_SIZE) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0;
    for (let x = 0; x < w; x++) {
      const u = w > 1 ? x / (w - 1) : 0;
      // Barycentric weights for tl, tr, bl, br.
      const wt = u + v <= 1 ? [1 - u - v, u, v, 0] : [0, 1 - v, 1 - u, u + v - 1];
      const i = 4 * (y * w + x);
      for (const [k, ch] of ['r', 'g', 'b'].entries()) {
        out[i + k] = Math.round(wt[0] * tl[ch] + wt[1] * tr[ch] + wt[2] * bl[ch] + wt[3] * br[ch]);
      }
      out[i + 3] = 255;
    }
  }
  return out;
}

const mid = (a, b) => ({ r: Math.round((a.r + b.r) / 2), g: Math.round((a.g + b.g) / 2), b: Math.round((a.b + b.b) / 2) });

/** Pixels to a PNG data URL through a canvas; null where there is no canvas. */
function canvasImage(doc) {
  return (pixels, w, h) => {
    try {
      const c = doc.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.putImageData(new ImageData(pixels, w, h), 0, 0);
      return c.toDataURL('image/png');
    } catch {
      return null;
    }
  };
}

// roots: the panels' root elements (missing ones are skipped); docEl: <html>.
export function createMenuTheme({
  labs, roots, docEl = document.documentElement, timers = globalThis, hz = COLORS_HZ,
  semanticFor = createSemantic, makeImage = canvasImage(docEl.ownerDocument),
}) {
  const els = roots.filter(Boolean);
  let backend = null;
  let source = null; // tests: { windowColors() }
  let semantic = null;
  let gateActive = false;
  let handle = null;
  let busy = false;
  let applied = null; // { key, corners (fitted), image } while the player's colours are on

  const flagOn = () => labs.isOn(MENU_THEME_FLAG);
  const reader = () => {
    if (source) return source;
    if (!gateActive || !backend) return null;
    semantic ??= semanticFor({
      backend: { readMem: (a, l) => backend.readMem(a, l), get frame() { return backend.frame; } },
      exeSha1: ADDRESS_TABLE.exe,
    });
    return semantic;
  };
  const shouldPoll = () => flagOn() && (source !== null || (gateActive && backend !== null));

  function textTargets() {
    let cs = null;
    try { cs = docEl.ownerDocument.defaultView.getComputedStyle(docEl); } catch { cs = null; }
    const tok = (n) => (cs?.getPropertyValue(n).trim() || DEFAULT_TEXT[n]);
    return [...TEXT_TOKENS.map((n) => [tok(n), TEXT_MIN]), [tok(DISABLED_TOKEN), DISABLED_MIN]];
  }

  function clearColors() {
    if (!applied) return;
    applied = null;
    for (const n of [...CORNER_TOKENS, IMAGE_TOKEN, '--ffw-top', '--ffw-bottom']) docEl.style.removeProperty(n);
    delete docEl.dataset[COLORS_ATTR];
  }
  function setColors(value) {
    const raw = validCorners(value);
    if (!raw || !flagOn()) { clearColors(); return; }
    const key = JSON.stringify(raw);
    if (applied?.key === key) return;
    const targets = textTargets();
    const fitted = raw.map((c) => fitCorner(c, targets));
    const image = makeImage(shadeQuad(fitted), SHADE_SIZE, SHADE_SIZE);
    CORNER_TOKENS.forEach((n, i) => docEl.style.setProperty(n, rgbCss(fitted[i])));
    // The plain gradient under the image (and in its place without a canvas).
    docEl.style.setProperty('--ffw-top', rgbCss(mid(fitted[0], fitted[1])));
    docEl.style.setProperty('--ffw-bottom', rgbCss(mid(fitted[2], fitted[3])));
    if (image) docEl.style.setProperty(IMAGE_TOKEN, `url("${image}")`);
    else docEl.style.removeProperty(IMAGE_TOKEN);
    docEl.dataset[COLORS_ATTR] = image ? 'image' : 'gradient';
    applied = { key, corners: fitted, image };
  }

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem?.windowColors) return;
      let r;
      try { r = await sem.windowColors(); } catch { r = null; }
      if (handle === null || !shouldPoll()) return;
      if (!r || !('value' in r)) return; // a failed read says nothing new
      setColors(r.confirmed === true ? r.value : null);
    } finally {
      busy = false;
    }
  }
  function stopPoll() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    clearColors();
  }
  function syncPoll() {
    if (!shouldPoll()) { stopPoll(); return; }
    if (handle !== null) return;
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  function apply() {
    const on = flagOn();
    for (const el of els) el.classList.toggle(THEME_CLASS, on);
    if (on) docEl.dataset.menuThemeOn = '';
    else delete docEl.dataset.menuThemeOn;
    if (on) docEl.ownerDocument?.fonts?.load?.(MENU_FONT_LOAD)?.catch?.(() => {});
    syncPoll();
  }
  apply();
  const off = labs.onChange((name) => { if (name === MENU_THEME_FLAG) apply(); });
  return {
    get on() { return flagOn(); },
    apply,
    tick,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      syncPoll();
    },
    setBackend(b) { backend = b; syncPoll(); },
    /** Tests: read from `fake` ({ windowColors() }) instead of game memory. The flag still applies. */
    setSource(fake) { source = fake; if (handle !== null) stopPoll(); syncPoll(); },
    /** The applied corners after the contrast fit ([{ r, g, b } x 4]), or null for the default tokens. */
    get colors() { return applied ? applied.corners.map((c) => ({ ...c })) : null; },
    get polling() { return handle !== null; },
    destroy() { off(); stopPoll(); },
  };
}
