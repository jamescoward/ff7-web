// Menu pointer (#288 part 1), under the Labs flag `menu-theme` (off by
// default): an original pointing-hand cursor (img/pointer.svg) next to one row
// of each themed native panel, evoking the game's menu cursor. Presentation
// only: it never presses a button, reads no game memory and changes no tap
// path; it only puts the attribute `data-pointer` on one `.btn` per panel, and
// the look (and the gentle bob, still under prefers-reduced-motion) is CSS in
// css/app.css ("Menu pointer").
//
// Which row (agent default, recorded on #288): the row the player last tapped;
// once the panel then marks a chosen row (`data-chosen`) or the game's cursor
// row (`data-cursor`) differently, the chosen row, or else the cursor row.
// Panels that mark neither (main menu, battle) show it after a tap only.
// Original project code, GPL-2.0-or-later.

import { MENU_THEME_FLAG } from './menu-theme.js';

export const POINTER_ATTR = 'data-pointer';
export const ROW_SELECTOR = '.btn';
// Attribute changes that can move the pointer or change what is shown. Only
// the first two end a tap's hold on the pointer.
export const MARK_ATTRS = ['data-chosen', 'data-cursor'];
const WATCHED_ATTRS = [...MARK_ATTRS, 'data-page', 'data-view', 'hidden', 'class', 'style'];

/**
 * Index of the row that gets the pointer, or -1. `rows` are plain
 * { shown, tapped, chosen, cursor } flags in document order: the tapped row
 * if shown, else the first shown chosen row, else the first shown cursor row.
 */
export function pointerIndex(rows) {
  const first = (k) => rows.findIndex((r) => r.shown && r[k]);
  for (const k of ['tapped', 'chosen', 'cursor']) {
    const i = first(k);
    if (i >= 0) return i;
  }
  return -1;
}

const shown = (el) => el.isConnected && el.getClientRects().length > 0;

// roots: the themed panels' root elements (missing ones are skipped); docEl:
// <html>, watched because the panels open and close through its attributes.
export function createMenuPointer({ labs, roots, docEl = document.documentElement, Observer = globalThis.MutationObserver }) {
  const els = roots.filter(Boolean);
  const tapped = new Map(); // root -> the last tapped row, until a mark changes
  let observer = null;

  const flagOn = () => labs.isOn(MENU_THEME_FLAG);

  function update() {
    for (const root of els) {
      const rows = [...root.querySelectorAll(ROW_SELECTOR)];
      const tap = tapped.get(root);
      const i = flagOn() ? pointerIndex(rows.map((b) => ({
        shown: shown(b), tapped: b === tap, chosen: b.hasAttribute('data-chosen'), cursor: b.hasAttribute('data-cursor'),
      }))) : -1;
      rows.forEach((b, j) => {
        if ((j === i) !== b.hasAttribute(POINTER_ATTR)) b.toggleAttribute(POINTER_ATTR, j === i);
      });
    }
  }

  function onTap(e) {
    const root = e.currentTarget;
    const row = e.target instanceof Element ? e.target.closest(ROW_SELECTOR) : null;
    if (!row || !root.contains(row)) return;
    tapped.set(root, row);
    update();
  }

  function onMutations(records) {
    for (const r of records) {
      if (r.type !== 'attributes' || !MARK_ATTRS.includes(r.attributeName)) continue;
      const root = els.find((el) => el.contains(r.target));
      if (root) tapped.delete(root);
    }
    update();
  }

  function apply() {
    const on = flagOn();
    if (on && !observer) {
      for (const root of els) root.addEventListener('click', onTap, true);
      if (Observer) {
        observer = new Observer(onMutations);
        for (const root of els) observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: WATCHED_ATTRS });
        observer.observe(docEl, { attributes: true });
      } else {
        observer = { disconnect() {} };
      }
    } else if (!on && observer) {
      for (const root of els) root.removeEventListener('click', onTap, true);
      observer.disconnect();
      observer = null;
      tapped.clear();
    }
    update();
  }
  apply();
  const off = labs.onChange((name) => { if (name === MENU_THEME_FLAG) apply(); });
  return {
    get on() { return flagOn(); },
    update,
    /** The row carrying the pointer in `root`, or null. */
    pointed(root) { return root.querySelector(`[${POINTER_ATTR}]`); },
    /** Stop watching and take the pointer off every row (#288 part 2). */
    destroy() {
      off();
      if (observer) { for (const root of els) root.removeEventListener('click', onTap, true); observer.disconnect(); observer = null; }
      tapped.clear();
      for (const root of els) for (const b of root.querySelectorAll(`[${POINTER_ATTR}]`)) b.removeAttribute(POINTER_ATTR);
    },
  };
}
