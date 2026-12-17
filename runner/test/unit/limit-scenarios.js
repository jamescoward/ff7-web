// The Tier 2 scenarios of #377 (Limit screen, game-state half), generated so
// the main-menu move to Limit is the menu planner's output
// (semantic/menu-panel.js menuPanelPlan), not hand-written.
// limit.test.js checks the committed files equal this.
//
//   node runner/test/unit/limit-scenarios.js    rewrite the files
//
// The Limit screen is menuOverlay 7 (MENU_OVERLAY_LIMIT, confirmed #355
// save-boot-44a; a party pick comes first). Its overlay (LIMTMENU) is not
// decompiled in Xeeynamo/ff7-decomp@33ce78c (reference only, no code
// copied), so its cursors have no source; as #351 (Magic) did, these
// scenarios find candidates with track checks over the `overlay` window.
//
// Savemap entries, source claims (decomp include/game.h SavePartyMember,
// 0x84-byte records from savemap 0x54; the wiki's "Character Record" agrees):
// - +0x0E limit level, u8, 1-4 (wiki: "current limit level");
// - +0x22 limit_learn, u16, one bit per limit, bit 0 = the first level-1
//   limit (wiki: "learned limit skills").
// The save generator (runner/savegen) writes neither, so the save's values
// are the New Game baseline's (the disc's initialization data). Hypothesis,
// as the game is commonly played: a New Game starts every character on
// limit level 1 with only the first level-1 limit learned, so both read 1.
// Pass/fail and change signs leave the run; the bytes themselves do not.
// It follows order-limit-scenarios.js (#355).
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHARACTER_RECORDS, CHARACTER_RECORD_SIZE, MENU_OVERLAY_LIMIT } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { MENUS } from '../../../semantic/menus.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';
import { MEMORY as STATUS_MEMORY, OPEN_MENU, OVERLAY_RANGE, SAVE } from './status-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const DECOMP = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code)';

export { SAVE, OVERLAY_RANGE };
export const LIMIT_ROW = MENUS.main.labels.indexOf('Limit');
/** SavePartyMember offsets (source claims, see the header). */
export const LEVEL_OFFSET = 0x0e;
export const BAR_OFFSET = 0x0f;
export const LEARN_OFFSET = 0x22;
/** Hypothesis: a New Game's limit level and learned-limit bits for records 0-2. */
export const NEW_GAME_LEVEL = 1;
export const NEW_GAME_LEARN = 0x0001;
export const recordAddress = (record, offset) => CHARACTER_RECORDS + record * CHARACTER_RECORD_SIZE + offset;

/**
 * Track sequences for Down, Down, Up, Up (46a) or Right, Right, Left, Left
 * (46b) from the opening cursor. Each is one layout hypothesis (no source):
 * - line: a list of at least three rows that moves onto every row, learned
 *   or not (levels 1-4 as rows), 0, 1, 2, 1, 0;
 * - stop2: two entries (commands such as Set and Check), no wrap, 0, 1, 1, 0, 0;
 * - wrap2: two entries that wrap, 0, 1, 0, 1, 0.
 * A cursor that skips unlearned levels (only level 1 is learned) does not
 * move at all, and every search misses.
 */
export const STEPS = Object.freeze({ vertical: ['down', 'down', 'up', 'up'], horizontal: ['right', 'right', 'left', 'left'] });
export const LAYOUTS = Object.freeze({ line: [0, 1, 2, 1, 0], stop2: [0, 1, 1, 0, 0], wrap2: [0, 1, 0, 1, 0] });
/** 46d: Circles on the opening cursor, each followed by this many frames and a mark. */
export const SELECT_CIRCLES = 2;
export const SELECT_GAP = 60;

const pick = (...names) => Object.fromEntries(names.map((n) => [n, STATUS_MEMORY[n]]));
const WHO = [['c', 0, 'Cloud'], ['b', 1, 'Barret'], ['t', 2, 'Tifa']];
export const MEMORY = {
  ...pick('game_state', 'map_cur', 'loading', 'row0', 'menu_ovl', 'pick', 'slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'),
  ...Object.fromEntries(WHO.map(([k, rec, who]) => [`lv_${k}`, {
    addr: hex(recordAddress(rec, LEVEL_OFFSET)),
    type: 'u8',
    description: `Character record ${rec} (${who}) limit level (hypothesis, #377): SavePartyMember +0x0E, 1-4. ${DECOMP} include/game.h. Compared inside the run only.`,
  }])),
  ...Object.fromEntries(WHO.map(([k, rec, who]) => [`ln_${k}`, {
    addr: hex(recordAddress(rec, LEARN_OFFSET)),
    type: 'u16',
    description: `Character record ${rec} (${who}) learned limits (hypothesis, #377): SavePartyMember.limit_learn +0x22, a bit per limit. ${DECOMP} include/game.h. Compared inside the run only.`,
  }])),
  bar_c: {
    addr: hex(recordAddress(0, BAR_OFFSET)),
    type: 'u8',
    description: "Character record 0 (Cloud) limit bar (runner/savegen/layout.js `limit`, +0x0F; 0 in the save). Compared inside the run only.",
  },
};

const PRESS = (button) => ({ buttons: [button], frames: 4 });
const SETTLE = 30;
const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const unchangedSince = (mark, names = SAVEMAP_SAMPLE) => names.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));
const range = () => ({ from: hex(OVERLAY_RANGE.from), bytes: OVERLAY_RANGE.bytes });

export function limitScenarios() {
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  // As #355's 44a: the planned move, Circle every 60 frames until the Limit
  // overlay is asked for (the first Circle picks Cloud), then 120 frames.
  const openLimit = [
    ...OPEN_MENU,
    ...scriptFromPlan(menuPanelPlan(0, LIMIT_ROW), 'row0', undefined),
    { wait: { frames: 60 } },
    { mark: 'before-open' },
    { wait: { until: { mem: 'menu_ovl', equals: MENU_OVERLAY_LIMIT }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
    { wait: { frames: 120 } },
  ];
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa; no limit level or learned limits written, so the New Game baseline's), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${LIMIT_ROW} (semantic/menu-panel.js), mark before-open, Circle every 60 frames until menu_ovl reads ${MENU_OVERLAY_LIMIT} (ovl_wait; the first Circle picks Cloud, #355), 120 frames.`;
  const where = `Searches the overlay window (${hex(OVERLAY_RANGE.from)}, ${hex(OVERLAY_RANGE.bytes)} bytes).`;
  const what = 'Only match counts and addresses leave the run (track checks, #216, #221).';
  const stepsWithMarks = (p, presses) => [
    { mark: `${p}0` },
    ...presses.flatMap((b, i) => [PRESS(b), { wait: { frames: SETTLE } }, { mark: `${p}${i + 1}` }]),
  ];
  const marks = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const layoutsNote = Object.entries(LAYOUTS).map(([k, v]) => `${k} ${v.join(', ')}`).join('; ');

  const track = (letter, dir, p) => ({
    ...base,
    name: `save-boot-46${letter}-limit-cursor-${dir}-track`,
    description: `#377 (diagnostic): candidates for the Limit screen's cursor. ${opening} Then mark, and ${STEPS[dir].join(', ')}, each followed by ${SETTLE} frames and a mark (${p}0-${p}4). One search per layout hypothesis (no source; each may miss): ${layoutsNote} (<k>_n matches, <k>_a the first). A cursor that skips unlearned levels does not move, and all three miss. ${where} ${what}`,
    input: [...openLimit, ...stepsWithMarks(p, STEPS[dir])],
    assert: Object.entries(LAYOUTS).map(([k, values]) => ({
      track: { ...range(), marks: marks(p, values.length), values: [...values], found: [`${p}${k}_a`], mayMiss: true },
      metric: `${p}${k}_n`,
      note: `${dir}, ${k}`,
    })),
    metrics: ['load_done', 'ovl_wait', ...Object.keys(LAYOUTS).flatMap((k) => [`${p}${k}_n`, `${p}${k}_a`])],
  });

  const entries = {
    ...base,
    name: 'save-boot-46c-limit-savemap-entries',
    description: `#377 (acceptance 2): the limit level (record +0x0E) and learned-limit (record +0x22, u16) entries, source claims, against the New Game hypothesis. ${opening} Checks, for records 0-2 (Cloud, Barret, Tifa): the limit level reads ${NEW_GAME_LEVEL} (lv_c, lv_b, lv_t) and the learned bits read ${hex(NEW_GAME_LEARN)}, the first level-1 limit only (ln1_c, ln1_b, ln1_t); each is unchanged since before-open (opening the screen writes neither). Still in the Limit screen (menu_ovl ${MENU_OVERLAY_LIMIT}) in the menu (game_state 5). A rerun matches (checked; no metric, for the cap). Pass/fail only; the bytes do not leave the run.`,
    input: openLimit,
    assert: [
      ...WHO.map(([k]) => ({ expect: { mem: `lv_${k}`, equals: NEW_GAME_LEVEL }, metric: `lv1_${k}` })),
      ...WHO.map(([k]) => ({ expect: { mem: `ln_${k}`, equals: NEW_GAME_LEARN }, metric: `ln1_${k}` })),
      ...unchangedSince('before-open', WHO.flatMap(([k]) => [`lv_${k}`, `ln_${k}`])),
      { expect: { mem: 'menu_ovl', equals: MENU_OVERLAY_LIMIT } },
      { expect: { mem: 'game_state', equals: 5 } },
      ...unchangedSince('before-open'),
      { sameState: 'rerun' },
    ],
    metrics: ['load_done', 'ovl_wait', 'lv1_c', 'lv1_b', 'lv1_t', 'ln1_c', 'ln1_b', 'ln1_t'],
  };

  const circles = Array.from({ length: SELECT_CIRCLES }, (_, i) => [PRESS('circle'), { wait: { frames: SELECT_GAP } }, { mark: `l${i + 1}` }]).flat();
  const select = {
    ...base,
    name: 'save-boot-46d-limit-select',
    description: `#377 (acceptance 3, diagnostic): what Circle does on the Limit screen's opening cursor. ${opening} Then mark l0 and Circle ${SELECT_CIRCLES} times, each followed by ${SELECT_GAP} frames and a mark (l1, l2), then 120 frames. Hypothesis: only level 1 is learned, so nothing can set another level; Cloud's limit level (lv_s), learned bits (ln_s) and limit bar (bar_s) are unchanged since l0 (a sign other than 0 refutes it). Reports menu_ovl raw (still ${MENU_OVERLAY_LIMIT}, or the screen closed) and game_state. The savemap sample (${SAVEMAP_SAMPLE.join(', ')}) is unchanged since l0. A rerun matches (match).`,
    input: [...openLimit, { mark: 'l0' }, ...circles, { wait: { frames: 120 } }],
    assert: [
      { change: { mem: 'lv_c', is: 'unchanged', since: 'l0' }, metric: 'lv_s' },
      { change: { mem: 'ln_c', is: 'unchanged', since: 'l0' }, metric: 'ln_s' },
      { change: { mem: 'bar_c', is: 'unchanged', since: 'l0' }, metric: 'bar_s' },
      ...unchangedSince('l0', ['lv_b', 'lv_t']),
      ...unchangedSince('l0'),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'lv_s', 'ln_s', 'bar_s', 'menu_ovl', 'game_state', 'match'],
  };

  return [track('a', 'vertical', 'v'), track('b', 'horizontal', 'h'), entries, select];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of limitScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
