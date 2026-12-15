// Plants one known fault in a copy of the spike app's main.c, so that
// ports/3ds/smoke.sh can be shown to fail on it (#358). The repository's
// host/main.c is never changed.
//
//   node plant.mjs <fault> <in main.c> <out main.c>
//
// Original project code, GPL-2.0-or-later.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Each fault is a list of [exact text, replacement]; every text must occur
// exactly once, so a plant can't silently stop applying when main.c changes.
export const FAULTS = {
  // Red and blue exchanged in both blit paths.
  'swap-rb': [
    ['col[-(int)y] = *(const u16 *)((const u8 *)src + ymap[y] * pitch);',
      '{ u16 p = *(const u16 *)((const u8 *)src + ymap[y] * pitch); col[-(int)y] = (u16)((p << 11) | (p & 0x07E0) | (p >> 11)); }'],
    ['(u16)(((p >> 8) & 0xF800) | ((p >> 5) & 0x07E0) | ((p >> 3) & 0x001F))',
      '(u16)(((p << 8) & 0xF800) | ((p >> 5) & 0x07E0) | ((p >> 19) & 0x001F))'],
  ],
  // Rows written bottom to top: the picture comes out upside down.
  'flip-y': [
    ['      u16 *col = fb + (x0 + x) * TOP_H + (TOP_H - 1 - y0);\n      const u32 *src',
      '      u16 *col = fb + (x0 + x) * TOP_H + y0;\n      const u32 *src'],
    ['      u16 *col = fb + (x0 + x) * TOP_H + (TOP_H - 1 - y0);\n      const u16 *src',
      '      u16 *col = fb + (x0 + x) * TOP_H + y0;\n      const u16 *src'],
    ['        col[-(int)y] = (u16)(((p >> 8)', '        col[y] = (u16)(((p >> 8)'],
    ['        col[-(int)y] = *(const u16 *)', '        col[y] = *(const u16 *)'],
  ],
  // The app leaves before it draws anything.
  'early-exit': [
    ['  consoleInit(GFX_BOTTOM, &bottom);\n', '  consoleInit(GFX_BOTTOM, &bottom);\n  if (is_new || !is_new) goto out_gfx;\n'],
  ],
  // The SD folder is misspelt, so the app's files land in the wrong place.
  'sd-path': [
    ['#define APP_DIR      "sdmc:/ff7-3ds"', '#define APP_DIR      "sdmc:/ff7_3ds"'],
  ],
};

export function plant(source, fault) {
  const edits = FAULTS[fault];
  if (!edits) throw new Error(`unknown fault ${fault}; known: ${Object.keys(FAULTS).join(', ')}`);
  let out = source;
  for (const [from, to] of edits) {
    const count = source.split(from).length - 1;
    if (count !== 1) throw new Error(`fault ${fault}: expected one occurrence of ${JSON.stringify(from)}, found ${count}`);
    out = out.replace(from, () => to);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [fault, src, dst] = process.argv.slice(2);
  if (!fault || !src || !dst) {
    console.error(`usage: plant.mjs <${Object.keys(FAULTS).join('|')}> <in main.c> <out main.c>`);
    process.exit(2);
  }
  try {
    writeFileSync(dst, plant(readFileSync(src, 'utf8'), fault));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
