// The menu window's corner colours (#287): the 12 bytes of g_MenuColors as
// four { r, g, b } corners. Pure functions over plain data; platform-neutral
// (no DOM, Worker, Node or timers). The colours are the player's own Config
// choice, read at run time; nothing from the game is stored here.
// Original project code, GPL-2.0-or-later.

import { MENU_COLOR_BYTES, MENU_COLOR_CORNERS } from './addresses.js';

/**
 * Four corners, in MENU_COLOR_CORNERS order (top-left, top-right,
 * bottom-left, bottom-right): [{ r, g, b } x 4]. null unless `bytes` is 12
 * integers in 0-255.
 */
export function decodeWindowColors(bytes) {
  if (!bytes || bytes.length !== MENU_COLOR_BYTES) return null;
  const v = Array.from(bytes);
  if (!v.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) return null;
  return Object.freeze(MENU_COLOR_CORNERS.map((_, i) => Object.freeze({ r: v[3 * i], g: v[3 * i + 1], b: v[3 * i + 2] })));
}
