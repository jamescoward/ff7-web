// The Tier 2 scenarios of #351 (Magic screen cursors), generated so the
// main-menu move to Magic is the menu planner's output.
// magic-cursor.test.js checks the committed files equal this.
//
//   node runner/test/unit/magic-cursor-scenarios.js    rewrite the files
//
// The Magic screen's overlay is not decompiled in Xeeynamo/ff7-decomp@33ce78c
// (reference only, no code copied: src/menu holds bginmenu, cnfgmenu,
// itemmenu, savemenu and title only, and config/ has no symbols file for a
// magic menu), so its cursor variables have no source. As #216 (Equip) and
// #244 (Materia) did, these scenarios find candidates with track checks: the
// cursor is moved by known pad steps between marks, and the run reports only
// the addresses whose byte read the expected index at every mark
// (runner/format2.js, the `overlay` window, #221).
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { planCursorMove } from '../../../semantic/planner.js';
import { MENUS } from '../../../semantic/menus.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const entry = (name) => {
  const e = ADDRESS_TABLE.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no address entry ${name}`);
  return e;
};

/**
 * The save the scenarios load: harness/saves/disc1-md1stin-magic-party.json.
 * Party Cloud, Barret, Tifa (records 0, 1, 2), each below maximum HP; Cloud's
 * weapon holds materia 53 (AP 40000) and 49 (AP 0), as #253's save, so the
 * spell list holds spell 0 (which #348 cast on Cloud) and more. All values
 * are author-chosen.
 */
export const SAVE = 'disc1-md1stin-magic-party';
export const MAGIC_ROW = MENUS.main.labels.indexOf('Magic');
/** menuOverlay value of the Magic screen (confirmed #348, save-boot-39a). */
export const OVERLAY_MAGIC = 2;
/** The party in the save (party slots 0-2). */
export const PARTY = Object.freeze([0, 1, 2]);
/** The `overlay` track window (runner/format2.js TRACK_WINDOWS): 0x801D0000 to the end of RAM. */
export const OVERLAY_RANGE = Object.freeze({ from: 0x801d0000, bytes: 0x30000 });

/**
 * 40a: on the opening screen (the category row, #348), Down, Down, Up, Up.
 * Hypothesis: the category cursor reads 0, 1, 2, 1, 0 (three categories, and
 * the cursor moves onto a category even with no materia for it; may miss).
 */
export const UP_DOWN = Object.freeze({ presses: ['down', 'down', 'up', 'up'], values: [0, 1, 2, 1, 0] });
/**
 * 40b: in the spell list (the second Circle, #348), Right, Right, Left, Left,
 * Down, Up. Hypotheses (each may miss): the list is a grid of three columns
 * that opens on its first entry; the column reads 0, 1, 2, 1, 0, 0, 0; the
 * row reads 0, 0, 0, 0, 0, 1, 0 (a weak sequence); or one index
 * row * 3 + column reads 0, 1, 2, 1, 0, 3, 0.
 */
export const SPELL_STEPS = Object.freeze(['right', 'right', 'left', 'left', 'down', 'up']);
export const COLUMN_VALUES = Object.freeze([0, 1, 2, 1, 0, 0, 0]);
export const ROW_VALUES = Object.freeze([0, 0, 0, 0, 0, 1, 0]);
export const INDEX_VALUES = Object.freeze([0, 1, 2, 1, 0, 3, 0]);
/**
 * 40c: Down presses before each mark (cumulative) in the spell list. The
 * offset prediction holds if the list has at least 11 rows (as when every
 * spell has a fixed place); a short list may not scroll at all, so every
 * search may miss.
 */
export const SCROLL_DOWNS = Object.freeze([0, 4, 5, 6, 7, 8, 9, 10]);
/** Visible rows tried, three per scenario (40c, 40d): one search each, all `mayMiss` (at most one is right). */
export const PAGE_SIZES = Object.freeze([5, 6, 7, 8, 9, 10]);
/** The list offset after d Downs from the top, if the list shows `page` rows and scrolls by one at the bottom. */
export const offsetAfter = (d, page) => Math.max(0, d - (page - 1));
/**
 * 40e: in target selection (the third Circle picks the first spell, #348),
 * Down, Down, Up, Up. Hypothesis: the target cursor starts on party slot 0
 * (the caster, Cloud) and reads 0, 1, 2, 1, 0. Uses UP_DOWN.
 */

/**
 * Candidates from attempt 1 (tier2 on 98dc3f4, check 152540028623, notes/351-magic-cursors.md):
 * the only byte each search found (the 7-row offset search found two; the
 * first is used). They sit as three consecutive MenuTables (#135, #216, #244:
 * 0x12 bytes, rowOffset at +0x02, column at +0x0A, row at +0x0B): the
 * category table at 0x801D2A7C, the target table at 0x801D2A8E and the spell
 * table at 0x801D2AA0.
 */
export const CANDIDATES = Object.freeze({ category: 0x801d2a87, target: 0x801d2a99, spellColumn: 0x801d2aaa, spellRow: 0x801d2aab, spellOffset: 0x801d2aa2 });
/** The spell list shows 7 rows (40c: only the 7-row offset hypothesis matched). */
export const SPELL_PAGE = 7;
/** 41a: Downs in the spell list: rows 1-6, then the offset 1-3 with the row at 6. */
export const SPELL_DOWNS = 9;
/** 41b: the party slot the spell is cast on (Barret, below maximum HP). */
export const TARGET_SLOT = 1;
/** HP of party slot 1 in the save. */
export const SAVE_HP1 = 100;

export const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1, menu 5.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field (the field-loaded segment waits on it).' },
  row0: { addr: '0x8009a0d3', type: 'u8', description: 'menuCursor (confirmed #78): the main-menu cursor, row 0 = Item.' },
  menu_ovl: { addr: hex(entry('menuOverlay').address), type: 'u32', description: `menuOverlay (confirmed; ${OVERLAY_MAGIC} = the Magic screen, #348).` },
  cat: { addr: hex(CANDIDATES.category), type: 'u8', description: 'Magic screen category cursor (candidate, #351 40a): row of the MenuTable at 0x801D2A7C. In the Magic overlay; meaningful only while menuOverlay reads 2.' },
  tgt: { addr: hex(CANDIDATES.target), type: 'u8', description: 'Magic screen target cursor (candidate, #351 40e): row of the MenuTable at 0x801D2A8E, the party slot.' },
  s_col: { addr: hex(CANDIDATES.spellColumn), type: 'u8', description: 'Magic screen spell cursor column (candidate, #351 40b): +0x0A of the MenuTable at 0x801D2AA0.' },
  s_row: { addr: hex(CANDIDATES.spellRow), type: 'u8', description: 'Magic screen spell cursor row on the page (candidate, #351 40b): +0x0B of the MenuTable at 0x801D2AA0.' },
  s_off: { addr: hex(CANDIDATES.spellOffset), type: 'u8', description: 'Magic screen spell list offset (candidate, #351 40c): rowOffset (+0x02) of the MenuTable at 0x801D2AA0, the list row on the top visible row.' },
  hp0: { addr: hex(entry('partyHp0').address), type: 'u16', description: 'partyHp0 (confirmed #78): Cloud, 200 in the save.' },
  hp1: { addr: hex(entry('partyHp1').address), type: 'u16', description: `partyHp1 (confirmed #101): Barret, ${SAVE_HP1} in the save.` },
  hp2: { addr: hex(entry('partyHp2').address), type: 'u16', description: 'partyHp2 (confirmed #101): Tifa, 100 in the save.' },
  mp0: { addr: hex(entry('partyMp0').address), type: 'u16', description: "partyMp0 (s16 as u16; confirmed #130): Cloud's current MP, 300 in the save." },
};

/** Load the save and open the field menu, as save-boot-22a does. */
export const OPEN_MENU = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  { segment: 'field-loaded' },
  { wait: { until: { mem: 'map_cur', equals: 116 }, timeout: 1 } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'game_state', equals: 5 }, timeout: 600, press: { buttons: ['triangle'], every: 60, hold: 4 } } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'row0', equals: 0 }, timeout: 1 } },
];
const PRESS = (button) => ({ buttons: [button], frames: 4 });
const SETTLE = 30;
const range = () => ({ from: hex(OVERLAY_RANGE.from), bytes: OVERLAY_RANGE.bytes });

export function magicCursorScenarios() {
  const openMagic = [
    ...OPEN_MENU,
    ...scriptFromPlan(menuPanelPlan(0, MAGIC_ROW), 'row0', undefined),
    { wait: { frames: 60 } },
    { wait: { until: { mem: 'menu_ovl', equals: OVERLAY_MAGIC }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
    { wait: { frames: 120 } },
  ];
  const openList = [...openMagic, PRESS('circle'), { wait: { frames: 60 } }];
  const openTarget = [...openList, PRESS('circle'), { wait: { frames: 60 } }];
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  /** A mark, then each press followed by SETTLE frames and a mark: p0..pN. */
  const stepsWithMarks = (p, presses) => [
    { mark: `${p}0` },
    ...presses.flatMap((b, i) => [PRESS(b), { wait: { frames: SETTLE } }, { mark: `${p}${i + 1}` }]),
  ];
  const marks = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const what = 'Only match counts and addresses leave the run (track checks, #216, #221).';
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa below maximum HP; materia 53 and 49 on Cloud's weapon), open the field menu, plan the main-menu cursor 0 to ${MAGIC_ROW} (semantic/menu-panel.js), Circle every 60 frames until menu_ovl reads ${OVERLAY_MAGIC} (ovl_wait; the first Circle picks Cloud, #348), 120 frames.`;
  const where = `Searches the overlay window (${hex(OVERLAY_RANGE.from)}, ${hex(OVERLAY_RANGE.bytes)} bytes).`;

  const category = {
    ...base,
    name: 'save-boot-40a-magic-category-track',
    description: `#351 (diagnostic): candidates for the Magic screen's category cursor. ${opening} Then mark, and Down, Down, Up, Up, each followed by ${SETTLE} frames and a mark. Hypothesis: the category cursor reads ${UP_DOWN.values.join(', ')} (three categories, and the cursor moves onto one with no materia for it; may miss). ${where} k_n, k_a1-k_a3. ${what}`,
    input: [...openMagic, ...stepsWithMarks('k', UP_DOWN.presses)],
    assert: [
      { track: { ...range(), marks: marks('k', UP_DOWN.values.length), values: [...UP_DOWN.values], found: ['k_a1', 'k_a2', 'k_a3'], mayMiss: true }, metric: 'k_n', note: 'category' },
    ],
    metrics: ['load_done', 'ovl_wait', 'k_n', 'k_a1', 'k_a2', 'k_a3'],
  };

  const spell = {
    ...base,
    name: 'save-boot-40b-magic-spell-track',
    description: `#351 (diagnostic): candidates for the Magic screen's spell cursor. As 40a to the open screen, then Circle (opens the spell list, #348) and 60 frames. Then mark, and ${SPELL_STEPS.join(', ')}, each followed by ${SETTLE} frames and a mark (s0-s6). Hypotheses (each may miss): a grid of three columns opening on its first entry, so the column reads ${COLUMN_VALUES.join(', ')} (c_n, c_a1), the row ${ROW_VALUES.join(', ')} (r_n, r_a1; a weak sequence), or one index row * 3 + column ${INDEX_VALUES.join(', ')} (i_n, i_a1). ${where} ${what}`,
    input: [...openList, ...stepsWithMarks('s', SPELL_STEPS)],
    assert: [
      { track: { ...range(), marks: marks('s', COLUMN_VALUES.length), values: [...COLUMN_VALUES], found: ['c_a1'], mayMiss: true }, metric: 'c_n', note: 'spell column' },
      { track: { ...range(), marks: marks('s', ROW_VALUES.length), values: [...ROW_VALUES], found: ['r_a1'], mayMiss: true }, metric: 'r_n', note: 'spell row' },
      { track: { ...range(), marks: marks('s', INDEX_VALUES.length), values: [...INDEX_VALUES], found: ['i_a1'], mayMiss: true }, metric: 'i_n', note: 'spell index' },
    ],
    metrics: ['load_done', 'ovl_wait', 'c_n', 'c_a1', 'r_n', 'r_a1', 'i_n', 'i_a1'],
  };

  const scrollInput = [...openList];
  SCROLL_DOWNS.forEach((d, i) => {
    const before = i === 0 ? 0 : SCROLL_DOWNS[i - 1];
    for (let k = before; k < d; k++) scrollInput.push(PRESS('down'), { wait: { frames: SETTLE } });
    scrollInput.push({ mark: `d${d}` });
  });
  const scroll = (letter, pages) => ({
    ...base,
    name: `save-boot-40${letter}-magic-spell-offset-track-${pages[0]}-${pages.at(-1)}`,
    description: `#351 (diagnostic): candidates for the spell list's scroll offset. As 40b to the open list, then Down presses (each followed by ${SETTLE} frames) with a mark after ${SCROLL_DOWNS.join(', ')} presses in all. Hypothesis: the list shows P rows, has at least 11 rows, and scrolls by one row at the bottom, so its offset after d presses is max(0, d - (P - 1)). One search per P in ${pages.join(', ')} (o<P>_n matches, o<P>_a the first; 40c and 40d split the page sizes ${PAGE_SIZES.join(', ')} for the metric cap), each may miss (a short list does not scroll). ${where} ${what}`,
    input: scrollInput,
    assert: pages.map((P) => ({
      track: { ...range(), marks: SCROLL_DOWNS.map((d) => `d${d}`), values: SCROLL_DOWNS.map((d) => offsetAfter(d, P)), found: [`o${P}_a`], mayMiss: true },
      metric: `o${P}_n`,
      note: `page of ${P} rows`,
    })),
    metrics: ['load_done', 'ovl_wait', ...pages.flatMap((P) => [`o${P}_n`, `o${P}_a`])],
  });

  const target = {
    ...base,
    name: 'save-boot-40e-magic-target-track',
    description: `#351 (diagnostic): candidates for the Magic screen's target cursor. As 40b to the open list, then Circle (picks the first spell, #348) and 60 frames. Then mark, and Down, Down, Up, Up, each followed by ${SETTLE} frames and a mark; no further Circle, so nothing is cast. Hypothesis: the target cursor starts on party slot 0 and reads ${UP_DOWN.values.join(', ')} (may miss). ${where} t_n, t_a1-t_a3. ${what}`,
    input: [...openTarget, ...stepsWithMarks('t', UP_DOWN.presses)],
    assert: [
      { track: { ...range(), marks: marks('t', UP_DOWN.values.length), values: [...UP_DOWN.values], found: ['t_a1', 't_a2', 't_a3'], mayMiss: true }, metric: 't_n', note: 'target' },
    ],
    metrics: ['load_done', 'ovl_wait', 't_n', 't_a1', 't_a2', 't_a3'],
  };
  // Acceptance (step 2): each candidate reads the expected index after known
  // presses, checked with plain waits on the candidate address.
  const until = (mem, equals, metric, timeout = SETTLE) => ({ wait: { until: { mem, equals }, timeout }, ...(metric ? { metric } : {}) });
  /** Frames after a value is seen before the next press, as the menu planner's gap. */
  const GAP = { wait: { frames: 10 } };
  const listSteps = [];
  for (let k = 1; k <= SPELL_DOWNS; k++) {
    listSteps.push(PRESS('down'));
    if (k < SPELL_PAGE) listSteps.push(until('s_row', k, k === SPELL_PAGE - 1 ? 'w_row6' : undefined));
    else listSteps.push(until('s_off', k - (SPELL_PAGE - 1), k === SPELL_DOWNS ? 'w_off3' : undefined));
    listSteps.push(GAP);
  }
  const cursors = {
    ...base,
    name: 'save-boot-41a-magic-cursors',
    description: `#351 (acceptance): the category ${hex(CANDIDATES.category)}, spell column ${hex(CANDIDATES.spellColumn)}, spell row ${hex(CANDIDATES.spellRow)} and spell offset ${hex(CANDIDATES.spellOffset)} candidates follow the pad. ${opening} The category reads 0; Down (1, w_k1), Up (0). Circle (the spell list); column, row and offset read 0; Right, Right (column 2, w_c2), Left, Left (0); then Down ${SPELL_DOWNS} times: the row reads 1 to ${SPELL_PAGE - 1} (w_row6), then the offset reads 1 to ${SPELL_DOWNS - SPELL_PAGE + 1} (w_off3) while the row stays ${SPELL_PAGE - 1}. Each step is a 4-frame press, a wait of at most ${SETTLE} frames for the value, then 10 frames. Checks: the column reads 0 and the category 0 at the end; HP and MP of the party unchanged (nothing cast); still on overlay ${OVERLAY_MAGIC} in the menu; a rerun matches. Only frame counts and 1/0 leave.`,
    input: [
      ...openMagic,
      { mark: 'before' },
      until('cat', 0, undefined, 1),
      PRESS('down'), until('cat', 1, 'w_k1'), GAP,
      PRESS('up'), until('cat', 0), GAP,
      PRESS('circle'), { wait: { frames: 60 } },
      until('s_col', 0, undefined, 1), until('s_row', 0, undefined, 1), until('s_off', 0, undefined, 1),
      PRESS('right'), until('s_col', 1), GAP,
      PRESS('right'), until('s_col', 2, 'w_c2'), GAP,
      PRESS('left'), until('s_col', 1), GAP,
      PRESS('left'), until('s_col', 0), GAP,
      ...listSteps,
      { wait: { until: { mem: 's_row', equals: SPELL_PAGE - 1 }, timeout: 1 } },
      { wait: { frames: SETTLE } },
    ],
    assert: [
      { expect: { mem: 's_col', equals: 0 } },
      { expect: { mem: 'cat', equals: 0 } },
      { change: { mem: 'hp0', is: 'unchanged', since: 'before' } },
      { change: { mem: 'hp1', is: 'unchanged', since: 'before' } },
      { change: { mem: 'mp0', is: 'unchanged', since: 'before' } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { expect: { mem: 'game_state', equals: 5 } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'w_k1', 'w_c2', 'w_row6', 'w_off3', 'match'],
  };

  const toTarget = planCursorMove({ from: 0, to: TARGET_SLOT, rows: PARTY.length });
  const cast = {
    ...base,
    name: 'save-boot-41b-magic-cast-target',
    description: `#351 (acceptance): a planned target move casts the first spell on party slot ${TARGET_SLOT}. As 41a to the open spell list; the spell column and row read 0 (the first spell); Circle picks it (#348), 60 frames; the target ${hex(CANDIDATES.target)} reads 0; the menu planner's move 0 to ${TARGET_SLOT} (semantic/planner.js, no wrap; checked on the candidate after each press, w_t); mark; Circle; wait until hp1 differs from ${SAVE_HP1} (cast_wait, at most 120 frames), then 120 frames. Checks: slot ${TARGET_SLOT}'s HP increased and Cloud's MP decreased since the mark (hp_d, mp_d: signs only); Cloud's and Tifa's HP unchanged; still on overlay ${OVERLAY_MAGIC} in the menu; a rerun matches. No HP or MP value leaves the run.`,
    input: [
      ...openList,
      until('s_col', 0, undefined, 1), until('s_row', 0, undefined, 1), until('s_off', 0, undefined, 1),
      PRESS('circle'), { wait: { frames: 60 } },
      until('tgt', 0, undefined, 1),
      ...scriptFromPlan(toTarget, 'tgt', 'w_t'),
      { wait: { frames: 10 } },
      { mark: 'before-cast' },
      PRESS('circle'),
      { wait: { until: { mem: 'hp1', differs: SAVE_HP1 }, timeout: 120 }, metric: 'cast_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      { change: { mem: 'hp1', is: 'increased', since: 'before-cast' }, metric: 'hp_d' },
      { change: { mem: 'mp0', is: 'decreased', since: 'before-cast' }, metric: 'mp_d' },
      { change: { mem: 'hp0', is: 'unchanged', since: 'before-cast' } },
      { change: { mem: 'hp2', is: 'unchanged', since: 'before-cast' } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { expect: { mem: 'game_state', equals: 5 } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'w_t', 'cast_wait', 'hp_d', 'mp_d', 'match'],
  };
  return [category, spell, scroll('c', PAGE_SIZES.slice(0, 3)), scroll('d', PAGE_SIZES.slice(3)), target, cursors, cast];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of magicCursorScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
