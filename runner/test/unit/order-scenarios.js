// The Tier 2 scenarios of #376 (native Order panel, game-state questions),
// generated so the main-menu moves are the menu planner's output
// (semantic/menu-panel.js menuPanelPlan), not hand-written.
// order.test.js checks the committed files equal this.
//
//   node runner/test/unit/order-scenarios.js    rewrite the files
//
// What #355 left open (notes/355-order-limit-screens.md): the Order screen
// loads no overlay; Circle on the Order row enters the party column, Circle
// picks a member, Circle on the same member toggles that member's row
// (characterRow, confirmed for record 0 only). partyPick read 0 during that
// toggle, but the member was party slot 0, so that does not rule it out as
// the Order cursor.
//
// Sources, Xeeynamo/ff7-decomp@33ce78c (reference only, no code copied):
// config/symbols.main.us.txt names g_PartyMenuTables (0x8009A0C8, three
// MenuTables of 0x12 bytes; include/game.h: row at +0x0B). The main menu
// (SysMenuDrawMainMenu, SysMenuShow) is in the main executable and is not
// decompiled; these are its only menu tables (notes/78-menu-party.md).
// Table 0's row is menuCursor, table 1's is partyPick; table 2's row is
// unread. Hypotheses (no source): the Order party cursor is table 1's row
// (partyPick), and the second cursor after a pick is table 2's row or table 1
// again; Circle on a different member swaps the two party slots.
//
// Only frame counts, small cursor values (0-2), party slot ids (0-2), change
// signs, match counts and addresses leave the run; the row bytes do not.
// It follows order-limit-scenarios.js (#355).
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';
import { MEMORY as ORDER_LIMIT_MEMORY, ORDER_GAP, ORDER_ROW, ROW_BACK, ROW_FRONT, SAVE } from './order-limit-scenarios.js';
import { OPEN_MENU, OVERLAY_RANGE } from './status-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const DECOMP = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code)';

export { SAVE, ORDER_ROW };
/** g_PartyMenuTables (symbols.main.us.txt): three MenuTables of 0x12 bytes, row at +0x0B. */
export const PARTY_MENU_TABLES = 0x8009a0c8;
export const MENU_TABLE_SIZE = 0x12;
export const MENU_TABLE_ROW = 0x0b;
/** Table 2's row: unread before #376 (#78 saw it stay 0 in the main menu). */
export const TABLE2_ROW = PARTY_MENU_TABLES + 2 * MENU_TABLE_SIZE + MENU_TABLE_ROW;
/** 45a: from the party column, Down, Down, Up; the hypothesis is a cursor reading 0, 1, 2, 1. */
export const CURSOR_PRESSES = Object.freeze(['down', 'down', 'up']);
export const CURSOR_VALUES = Object.freeze([0, 1, 2, 1]);
/** Party slot ids in the save (Cloud, Barret, Tifa) and after a swap of slots 0 and 1. */
export const PARTY = Object.freeze([0, 1, 2]);
export const SWAPPED = Object.freeze([1, 0, 2]);

export const MEMORY = {
  ...ORDER_LIMIT_MEMORY,
  t2row: {
    addr: hex(TABLE2_ROW),
    type: 'u8',
    description: `g_PartyMenuTables[2].row (hypothesis, #376): the third main-menu MenuTable's selected row. ${DECOMP} config/symbols.main.us.txt (g_PartyMenuTables 0x8009A0C8, size 0x36) and include/game.h (MenuTable, size 0x12, row at +0x0B). #78 saw it read 0 in the main menu. Reported raw only as a small cursor value.`,
  },
};

const PRESS = (button) => ({ buttons: [button], frames: 4 });
const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const ROWS = ['row_c', 'row_b', 'row_t'];
/** What a swap must leave alone: slot 2's HP, and values kept per character record (inventory, Cloud's gear). */
const RECORD_SAMPLE = ['hp2', 'inv0', 'weapon0', 'wmat0'];
const unchangedSince = (mark, names) => names.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));
const inMenu = [{ expect: { mem: 'game_state', equals: 5 } }, { expect: { mem: 'map_cur', equals: 116 } }];

/** Presses on the Order screen, each followed by ORDER_GAP frames and a mark o1, o2, ... */
export const steps = (buttons) => buttons.map((b, i) => [PRESS(b), { wait: { frames: ORDER_GAP } }, { mark: `o${i + 1}` }]).flat();

export function orderScenarios() {
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  const toOrder = (metric) => [...OPEN_MENU, ...scriptFromPlan(menuPanelPlan(0, ORDER_ROW), 'row0', metric), { wait: { frames: 60 } }, { mark: 'o0' }];
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${ORDER_ROW} (Order; semantic/menu-panel.js), wait 60 frames, mark o0`;
  const sampleNote = `The savemap sample (${SAVEMAP_SAMPLE.join(', ')}) is unchanged since o0 unless stated; a sample, not a hash of the whole savemap.`;
  const pressNote = (buttons) => `then ${buttons.join(', ')}, each followed by ${ORDER_GAP} frames and a mark (o1-o${buttons.length})`;

  const cursorButtons = ['circle', ...CURSOR_PRESSES];
  const cursor = {
    ...base,
    name: 'save-boot-45a-order-cursor',
    description: `#376 (Order cursor): which byte moves on the Order screen's party column? ${opening}, ${pressNote(cursorButtons)}: Circle enters the party column (#355), then Down, Down, Up. Hypothesis: a cursor reads ${CURSOR_VALUES.join(', ')} at o1-o4. Reports partyPick (pick; g_PartyMenuTables[1].row, the hypothesis: 1 at the end), table 2's row (t2row) and menuCursor (row0; ${ORDER_ROW} if the main-menu cursor stays on Order) raw, and a track check searches the overlay window (${hex(OVERLAY_RANGE.from)}, ${hex(OVERLAY_RANGE.bytes)} bytes) for bytes reading ${CURSOR_VALUES.join(', ')} (trk_n matches, trk_a1 the first; may miss, as Order loads no overlay). Checks: no row byte changed since o0; still in the menu (game_state 5) in field 116; ${sampleNote} A rerun matches (match).`,
    input: [...toOrder('row_wait'), ...steps(cursorButtons), { wait: { frames: 60 } }],
    assert: [
      { track: { from: hex(OVERLAY_RANGE.from), bytes: OVERLAY_RANGE.bytes, marks: ['o1', 'o2', 'o3', 'o4'], values: [...CURSOR_VALUES], found: ['trk_a1'], mayMiss: true }, metric: 'trk_n', note: 'Order party cursor' },
      ...unchangedSince('o0', ROWS),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'pick', 't2row', 'row0', 'trk_n', 'trk_a1', 'match'],
  };

  const toggleButtons = ['circle', 'down', 'circle', 'circle'];
  const toggle = {
    ...base,
    name: 'save-boot-45b-order-row-toggle-barret',
    description: `#376 (a second member's row): ${opening}, ${pressNote(toggleButtons)}: enter the party column, Down to Barret (party slot 1), pick him, and Circle on him again toggles his row (as #355's 44b did for Cloud). Checks: Barret's order byte (row_b, record 1 +0x20) changed since o2 (b_sign: -1 front to back, 1 back to front) and reads ${hex(ROW_BACK)} or ${hex(ROW_FRONT)} (b_valid); Cloud's and Tifa's are unchanged since o0; the party and the rest of the savemap sample unchanged since o0; still in the menu in field 116. Reports pick and t2row raw. A rerun matches (match). The row bytes do not leave the run.`,
    input: [...toOrder('row_wait'), ...steps(toggleButtons), { wait: { frames: 120 } }],
    assert: [
      { change: { mem: 'row_b', is: 'changed', since: 'o2' }, metric: 'b_sign' },
      { expect: { mem: 'row_b', in: [ROW_BACK, ROW_FRONT] }, metric: 'b_valid' },
      ...unchangedSince('o0', ['row_c', 'row_t']),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'b_sign', 'b_valid', 'pick', 't2row', 'match'],
  };

  const swapButtons = ['circle', 'circle', 'down', 'circle'];
  const swap = {
    ...base,
    name: 'save-boot-45c-order-swap',
    description: `#376 (a swap): ${opening}, ${pressNote(swapButtons)}: enter the party column, pick Cloud (slot 0), Down, Circle on Barret (slot 1). Cloud and Barret swap places, so the party slots read ${SWAPPED.join(', ')} (they read ${PARTY.join(', ')} before). Attempt 1 (40d5362) read the slots swapped but failed its own check that HP and MP were unchanged: partyHp0-2 and partyMp0 are per party slot (g_ActiveCharacters), so they move with the members. Checks: slot0 ${SWAPPED[0]}, slot1 ${SWAPPED[1]}, slot2 ${SWAPPED[2]}; slot 0's HP now below slot 1's (hp_sign -1: Barret's 100 against Cloud's 200 in the save) and slot 2's unchanged; no row byte changed since o0; the inventory slot and Cloud's gear (per character record) unchanged since o0; still in the menu in field 116. Reports the three slots, pick and t2row raw (small ids and cursor values). A rerun matches (match).`,
    input: [...toOrder(undefined), ...steps(swapButtons), { wait: { frames: 120 } }],
    assert: [
      { expect: { mem: 'slot0', equals: SWAPPED[0] } },
      { expect: { mem: 'slot1', equals: SWAPPED[1] } },
      { expect: { mem: 'slot2', equals: SWAPPED[2] } },
      { compare: { mem: 'hp0', with: 'hp1', is: 'less' }, metric: 'hp_sign' },
      ...unchangedSince('o0', ROWS),
      ...inMenu,
      ...unchangedSince('o0', RECORD_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'slot0', 'slot1', 'slot2', 'hp_sign', 'pick', 't2row', 'match'],
  };

  const pickedButtons = ['circle', 'circle', 'down'];
  const picked = {
    ...base,
    name: 'save-boot-45d-order-picked-cursor',
    description: `#376 (the cursor after a pick, diagnostic): ${opening}, ${pressNote(pickedButtons)}: enter the party column, pick Cloud, Down (towards Barret), and stop before a second Circle. Reports pick and t2row raw: which table's row moves after a pick (1 in one of them, if so). Checks: the party, the row bytes and the savemap sample unchanged since o0 (nothing is committed before the second Circle); still in the menu in field 116.`,
    input: [...toOrder(undefined), ...steps(pickedButtons), { wait: { frames: 60 } }],
    assert: [
      ...unchangedSince('o0', ROWS),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
    ],
    metrics: ['load_done', 'pick', 't2row', 'row0', 'game_state'],
  };
  const seqButtons = ['circle', ...CURSOR_PRESSES, 'down', 'down'];
  const seqSteps = seqButtons.map((b, i) => [
    PRESS(b),
    { wait: { frames: ORDER_GAP } },
    ...(i < CURSOR_VALUES.length ? [{ wait: { until: { mem: 't2row', equals: CURSOR_VALUES[i] }, timeout: 1 } }] : []),
    { mark: `o${i + 1}` },
  ]).flat();
  const sequence = {
    ...base,
    name: 'save-boot-45e-order-cursor-sequence',
    description: `#376 (Order cursor, attempt 2): table 2's row read after every press. Attempt 1 read t2row 1 at the end of Circle, Down, Down, Up (45a) and after Circle, Circle, Down (45d), with partyPick 0 both times. ${opening}, ${pressNote(seqButtons)}. After each of the first four presses, a one-frame wait checks t2row reads ${CURSOR_VALUES.join(', ')} (enter on slot 0, Down, Down, Up; the scenario fails at the first that does not). Then Down, Down from slot 1: t2row is reported raw at the end (0: Down wraps from the last slot to the first; 2: it stops at the last). Checks: no row byte and the savemap sample unchanged since o0; still in the menu in field 116. A rerun matches (match).`,
    input: [...toOrder(undefined), ...seqSteps, { wait: { frames: 60 } }],
    assert: [
      ...unchangedSince('o0', ROWS),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 't2row', 'pick', 'row0', 'match'],
  };
  return [cursor, toggle, swap, picked, sequence];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of orderScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
