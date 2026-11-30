// The Tier 2 scenario of #287 part 1 (the menu window's corner colours),
// generated from the address table so the scenario reads the same bytes
// semantic/ reads. window-colors.test.js checks the committed file equals this.
//
//   node runner/test/unit/window-colors-scenarios.js    rewrite the file
//
// Source claim (Xeeynamo/ff7-decomp@33ce78c, reference only, no code copied):
// the savemap header keeps 12 bytes of window colours at +0x48 (four corners,
// R, G, B), and a load copies them into g_MenuColors (0x80049208), which the
// window drawing reads. The scenario loads a generated save with four
// author-chosen corners and reads both copies back.
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_COLOR_BYTES } from '../../../semantic/addresses.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const entry = (name) => {
  const e = ADDRESS_TABLE.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no address entry ${name}`);
  return e;
};

/** The save the scenario loads: harness/saves/disc1-md1stin-window-colors.json. */
export const SAVE = 'disc1-md1stin-window-colors';
/**
 * Author-chosen corners (top-left, top-right, bottom-left, bottom-right).
 * All 12 bytes differ, so a read in the wrong order or at a shifted address
 * fails, and none is a byte the same corner could plausibly hold by default.
 */
export const COLORS = Object.freeze([
  Object.freeze({ r: 200, g: 16, b: 40 }),
  Object.freeze({ r: 24, g: 180, b: 60 }),
  Object.freeze({ r: 90, g: 30, b: 210 }),
  Object.freeze({ r: 250, g: 240, b: 8 }),
]);
/** The 12 bytes in g_MenuColors order. */
export const BYTES = Object.freeze(COLORS.flatMap((c) => [c.r, c.g, c.b]));

const byteMem = (prefix, name, label) =>
  Object.fromEntries(
    [...Array(MENU_COLOR_BYTES).keys()].map((i) => [
      `${prefix}${i}`,
      { addr: hex(entry(name).address + i), type: 'u8', description: `${label} byte ${i}: corner ${Math.floor(i / 3)} (0 top-left, 1 top-right, 2 bottom-left, 3 bottom-right), ${'RGB'[i % 3]} (hypothesis #287).` },
    ]),
  );
const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1, menu 5.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field (the field-loaded segment waits on it).' },
  ...byteMem('mc', 'menuColors', 'g_MenuColors (0x80049208)'),
  ...byteMem('sv', 'savemapMenuColors', 'savemap header menu_color (0x8009C72C)'),
};
const equalsAll = (prefix, metricFirst, metricLast) =>
  BYTES.map((v, i) => ({
    expect: { mem: `${prefix}${i}`, equals: v },
    ...(i === 0 && metricFirst ? { metric: metricFirst } : {}),
    ...(i === MENU_COLOR_BYTES - 1 && metricLast ? { metric: metricLast } : {}),
  }));

export function windowColorScenarios() {
  const load = {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'save-boot-33a-window-colors',
    description: `#287 part 1 (acceptance): the menu window's four corner colours read back from RAM. Load harness/saves/${SAVE}.json (Cloud alone at md1stin; author-chosen corners ${COLORS.map((c) => `(${c.r},${c.g},${c.b})`).join(', ')}, top-left, top-right, bottom-left, bottom-right) as save-boot-1-load does, wait for the field to load and 60 frames. Checks: all 12 bytes of g_MenuColors (menuColors) and of the savemap header copy (savemapMenuColors) equal the save's, in order. Then open the field menu with Triangle (menu_wait), 60 frames, and check g_MenuColors again (the menu draws with it). A rerun matches. Reports the raw first and last bytes of g_MenuColors; only frame counts, 1/0 and author-chosen bytes leave.`,
    boot: { disc: 1, save: SAVE, slot: 1 },
    memory: MEMORY,
    input: [
      { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
      { segment: 'field-loaded' },
      { wait: { until: { mem: 'map_cur', equals: 116 }, timeout: 1 } },
      { wait: { frames: 60 } },
      { mark: 'field' },
      { wait: { until: { mem: 'game_state', equals: 5 }, timeout: 600, press: { buttons: ['triangle'], every: 60, hold: 4 } }, metric: 'menu_wait' },
      { wait: { frames: 60 } },
    ],
    assert: [
      ...BYTES.map((v, i) => ({ change: { mem: `mc${i}`, is: 'unchanged', since: 'field' } })),
      ...equalsAll('mc', 'mc0_ok', 'mc11_ok'),
      ...equalsAll('sv', 'sv0_ok'),
      { expect: { mem: 'game_state', equals: 5 } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'menu_wait', 'mc0_ok', 'mc11_ok', 'sv0_ok', 'mc0', 'mc11', 'match'],
  };
  return [load];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of windowColorScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
