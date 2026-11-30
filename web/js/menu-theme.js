// Menu theme (#285), behind the Labs flag `menu-theme` (off by default): one
// shared window style for every native panel (main menu, battle panel, Item,
// Equip, Materia and Save screens). While the flag is on, each panel's root
// carries the class `ff-window` and <html> carries `data-menu-theme-on`; the
// look itself is CSS in css/app.css ("Menu theme"), drawn from scratch as
// design tokens (--ffw-*), so #287 can swap the gradient for the player's own
// window colours. With the flag off nothing is added, so the panels render
// exactly as before.
//
// This is rendering only: it reads no game memory and knows nothing about FF7.

export const MENU_THEME_FLAG = 'menu-theme';
export const THEME_CLASS = 'ff-window';
// The panels' root element ids, as in index.html (native-save since #257).
export const THEMED_PANELS = ['menu-panel', 'battle-panel', 'native-item', 'native-equip', 'native-materia', 'native-save'];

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

// roots: the panels' root elements (missing ones are skipped); docEl: <html>.
export function createMenuTheme({ labs, roots, docEl = document.documentElement }) {
  const els = roots.filter(Boolean);
  function apply() {
    const on = labs.isOn(MENU_THEME_FLAG);
    for (const el of els) el.classList.toggle(THEME_CLASS, on);
    if (on) docEl.dataset.menuThemeOn = '';
    else delete docEl.dataset.menuThemeOn;
  }
  apply();
  const off = labs.onChange((name) => { if (name === MENU_THEME_FLAG) apply(); });
  return {
    get on() { return labs.isOn(MENU_THEME_FLAG); },
    apply,
    destroy: off,
  };
}
