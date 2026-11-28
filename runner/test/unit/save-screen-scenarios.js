#!/usr/bin/env node
// #257 part 1: generate the Tier 2 scenarios for the Save screen's file
// cursor and saveFilePlan.
//
//   node runner/test/unit/save-screen-scenarios.js
//
// Writes harness/scenarios/save-boot-32*.json. Each starts as save-boot-20a
// does (#226: harness/saves/disc1-wm1-kalm.json, the world map, entry window
// closed, Triangle opens the world map's menu, the planned move to Save),
// then:
//   - Circle until menuOverlay reads MENU_OVERLAY_SAVE (hypothesis: 10);
//   - checks the Save screen opens on the card choice (saveScreenState 0,
//     saveCardRow 0), then Circle until the screen reads the card (state 2),
//     and waits for the file list (state 1) with the cursor on file 1 and
//     saveSlotMask = 1 (only file 1, the generated save, exists);
//   - plays saveFilePlan to the target file, checking saveFileRow and
//     saveFileOffset after every press (and saveFileScrolling back at 0
//     after a scroll);
//   - Circle (the Yes/No prompt, state 7, with Yes on row 0), Circle (Yes),
//     and waits for saveSlotMask to gain the target file's bit.
// The format 2 card check then reads the card inside the sandbox: exactly one
// card slot changed (so file 1's block is untouched), with a right checksum
// and module 3. Only numbers leave.
//
// Every save-screen address is a source claim (SAVE_MENU_ENTRIES in
// semantic/addresses.js); these scenarios are what confirms them.
// Original project code, GPL-2.0-or-later.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_OVERLAY_SAVE } from '../../../semantic/addresses.js';
import { SAVE_CONFIRM, SAVE_SCREEN, saveFilePlan } from '../../../semantic/save-screen.js';
import { MEMORY as WORLD_MEMORY, SAVE, TO_SAVE_ROW, WORLD } from './world-save-scenarios.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../harness/scenarios');

const hex = (n) => `0x${n.toString(16)}`;
const entry = (name) => {
  const e = ADDRESS_TABLE.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no address entry ${name}`);
  return e;
};
/** A scenario memory location for an address entry (format 2 reads u8/u16/u32). */
const loc = (name, type, what) => ({ addr: hex(entry(name).address), type, description: `${name} (${entry(name).status}): ${what}` });

const MEMORY = {
  ...WORLD_MEMORY,
  menu_ovl: loc('menuOverlay', 'u32', `the menu overlay id last asked for; ${MENU_OVERLAY_SAVE} = the Save screen (YAMA_SAVEMENU, hypothesis).`),
  sv_state: loc('saveScreenState', 'u32', '0 card choice, 2/3 reading the card, 1 file list, 7 Yes/No, 4 saving.'),
  card_row: loc('saveCardRow', 'u8', '0 = memory card slot 1.'),
  file_row: loc('saveFileRow', 'u8', 'the file cursor on the page, 0-2.'),
  file_off: loc('saveFileOffset', 'u16', 'the file index on the top row, 0-12.'),
  file_scroll: loc('saveFileScrolling', 'u16', '0 when the list is not scrolling.'),
  yes_row: loc('saveConfirmRow', 'u8', '0 = Yes.'),
  slot_mask: loc('saveSlotMask', 'u16', 'bit N set when file N+1 exists on the card.'),
};

/** The file list opens on file index 0 (row 0, offset 0; a source claim). */
export const LIST_START = Object.freeze({ row: 0, offset: 0 });
/** The generated save is file 1 (index 0), so the mask reads 1 when the list opens. */
export const MASK_BEFORE = 1;
/** Frames to wait after a press for the cursor (the planner's settle). */
const SETTLE = 30;
const GAP = 8;

const PRESS = (button) => ({ buttons: [button], frames: 4 });
const wait = (frames) => ({ wait: { frames } });
const until = (mem, equals, timeout, metric) => ({ wait: { until: { mem, equals }, timeout }, ...(metric ? { metric } : {}) });

/**
 * A saveFilePlan as a script: each press, a wait of at most the plan's
 * settle for the cursor that should change (the row, or the offset on a
 * scroll), a one-frame check of the other, and after a scroll a wait for the
 * animation to end. `metric` names the last step's wait.
 */
export function scriptFromFilePlan(plan, metric) {
  const out = [];
  plan.steps.forEach((s, i) => {
    if (i > 0) out.push(wait(plan.timing.gap));
    out.push(PRESS(s.button));
    const [moving, value, other, otherValue] = s.scrolls ? ['file_off', s.offset, 'file_row', s.row] : ['file_row', s.row, 'file_off', s.offset];
    out.push(until(moving, value, plan.timing.settle, i === plan.steps.length - 1 ? metric : undefined));
    out.push(until(other, otherValue, 1));
    if (s.scrolls) out.push(until('file_scroll', 0, SETTLE));
  });
  return out;
}

/** From the main menu's Save row to the file list, checked at each screen. */
const TO_FILE_LIST = [
  // save-boot-20a's steps, without its menu_wait metric (8-metric limit).
  ...TO_SAVE_ROW().map(({ metric, ...step }) => step),
  { wait: { until: { mem: 'menu_ovl', equals: MENU_OVERLAY_SAVE }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
  wait(120),
  until('sv_state', SAVE_SCREEN.card, 1),
  until('card_row', 0, 1),
  { wait: { until: { mem: 'sv_state', equals: SAVE_SCREEN.checking }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } } },
  until('sv_state', SAVE_SCREEN.file, 1200, 'st1_wait'),
  wait(30),
  until('file_row', LIST_START.row, 1),
  until('file_off', LIST_START.offset, 1),
  until('slot_mask', MASK_BEFORE, 1),
];

/** The save scenarios: the target file index (0-14) and what the plan does. */
export const TARGETS = Object.freeze([
  Object.freeze({ name: 'save-boot-32a-save-file2', file: 1, why: 'the acceptance: file 2, one Down, no scroll' }),
  Object.freeze({ name: 'save-boot-32b-save-file5-scroll', file: 4, why: 'file 5, past the first page: two row moves, then two scrolls' }),
]);

export const maskAfter = (file) => MASK_BEFORE | (1 << file);

function saveScenario({ name, file, why }) {
  const plan = saveFilePlan(LIST_START, file, { settle: SETTLE, gap: GAP });
  const scrolls = plan.steps.filter((s) => s.scrolls).length;
  const mask = maskAfter(file);
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name,
    description: `#257 part 1 (${why}): save to file ${file + 1} by plan from the world map. Start as save-boot-20a (load ${SAVE}, close the entry window, Triangle until the world loop reads the menu, 600 frames, the planned move to Save). Circle every 60 frames until menu_ovl reads ${MENU_OVERLAY_SAVE} (ovl_wait), 120 frames, check the card choice (sv_state ${SAVE_SCREEN.card}, card_row 0), Circle every 60 frames until sv_state reads ${SAVE_SCREEN.checking} (reading the card), wait for the file list (sv_state ${SAVE_SCREEN.file}; st1_wait), 30 frames, check file_row 0, file_off 0, slot_mask ${MASK_BEFORE}. Then saveFilePlan from row 0 offset 0 to file index ${file}: ${plan.steps.length} ${plan.steps[0].button} presses (${plan.steps.length - scrolls} row moves, ${scrolls} scrolls), each followed by a wait of at most ${SETTLE} frames for the moving cursor, a one-frame check of the other, and after a scroll a wait for file_scroll 0 (w_file is the last). Then Circle, sv_state ${SAVE_SCREEN.confirm} with yes_row ${SAVE_CONFIRM.yes}, Circle, and wait for slot_mask to read ${mask} (file ${file + 1}'s bit added; mask_wait), then 120 frames. Checks: card_ok (a slot changed, the first changed one holds a save with a right checksum and module ${WORLD}); c_n 1 (one card slot changed, so file 1's block is untouched); c_slot the card block written; slot_mask ${mask}; back on the file list; a rerun matches. Only numbers leave.`,
    boot: { disc: 1, save: SAVE, slot: 1 },
    memory: MEMORY,
    input: [
      ...TO_FILE_LIST,
      wait(GAP),
      ...scriptFromFilePlan(plan, 'w_file'),
      wait(GAP),
      PRESS('circle'),
      until('sv_state', SAVE_SCREEN.confirm, SETTLE),
      until('yes_row', SAVE_CONFIRM.yes, 1),
      wait(GAP),
      PRESS('circle'),
      until('slot_mask', mask, 1200, 'mask_wait'),
      wait(120),
    ],
    assert: [
      { card: { module: WORLD, report: { changed: 'c_n', slot: 'c_slot' } }, metric: 'card_ok' },
      { expect: { mem: 'slot_mask', equals: mask } },
      { expect: { mem: 'sv_state', equals: SAVE_SCREEN.file } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['ovl_wait', 'st1_wait', 'w_file', 'mask_wait', 'card_ok', 'c_n', 'c_slot', 'match'],
  };
}

export const SCENARIOS = TARGETS.map(saveScenario);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const s of SCENARIOS) writeFileSync(path.join(OUT, `${s.name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${SCENARIOS.length} scenarios`);
}
