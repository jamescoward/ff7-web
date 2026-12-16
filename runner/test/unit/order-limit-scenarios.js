// The Tier 2 scenarios of #355 (Order and Limit screens, game-state halves),
// generated so the main-menu moves are the menu planner's output
// (semantic/menu-panel.js menuPanelPlan), not hand-written.
// order-limit.test.js checks the committed files equal this.
//
//   node runner/test/unit/order-limit-scenarios.js    rewrite the files
//
// Sources, Xeeynamo/ff7-decomp@33ce78c (reference only, no code copied):
// - src/main/1F6B4.c, enum YamadaOvl: "ids 1 to 10 follow the order of the
//   main menu entries"; its seventh name is YAMA_LIMTMENU, so the Limit row
//   (row 6) should ask for overlay 7, and func_80026090 loads YAMA_LIMTMENU.
//   The sixth is YAMA_CHNGMENU (6), in the Order row's place; nothing in the
//   decompiled C loads it, and the main menu's dispatch (SysMenuShow) is not
//   decompiled, so whether Order loads an overlay is read here.
// - include/game.h, SavePartyMember: `order` at +0x20 of each 0x84-byte
//   character record, "0xFF = front row, 0xFE = back row".
// Hypothesis for Order (no source): Circle on the Order row moves to the
// party, Circle picks a member, and Circle on the same member again toggles
// that member's row. Only frame counts, overlay ids, small cursor values,
// change signs and pass/fail leave the run; the row byte itself does not.
// It follows status-scenarios.js (#353).
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CHARACTER_RECORDS, CHARACTER_RECORD_SIZE, MENU_OVERLAY_STATUS } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { MENUS } from '../../../semantic/menus.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';
import { MEMORY as STATUS_MEMORY, OPEN_MENU, OVERLAY_ANY, SAVE } from './status-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const DECOMP = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code)';

export { SAVE };
/** Main-menu rows (MENUS.main.labels). */
export const ORDER_ROW = MENUS.main.labels.indexOf('Order');
export const LIMIT_ROW = MENUS.main.labels.indexOf('Limit');
/** Source claims (enum YamadaOvl, main-menu order): Order 6 (YAMA_CHNGMENU), Limit 7 (YAMA_LIMTMENU). */
export const OVERLAY_ORDER_CLAIM = MENU_OVERLAY_STATUS + 1;
export const OVERLAY_LIMIT_CLAIM = MENU_OVERLAY_STATUS + 2;
/** SavePartyMember.order: +0x20 of a character record; 0xFF front row, 0xFE back row. */
export const ORDER_OFFSET = 0x20;
export const ROW_FRONT = 0xff;
export const ROW_BACK = 0xfe;
export const rowAddress = (record) => CHARACTER_RECORDS + record * CHARACTER_RECORD_SIZE + ORDER_OFFSET;
/** Frames after each Circle on the Order screen (as the opening waits of #348 and #353). */
export const ORDER_GAP = 60;
/** 44b: Circles from the Order row (enter, pick Cloud, Cloud again); 44c: two more (pick, again). */
export const ORDER_TOGGLE = 3;
export const ORDER_TOGGLE_TWICE = 5;

const pick = (...names) => Object.fromEntries(names.map((n) => [n, STATUS_MEMORY[n]]));
export const MEMORY = {
  ...pick('game_state', 'map_cur', 'loading', 'row0', 'menu_ovl', 'menu_prev', 'pick', 'slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'),
  ...Object.fromEntries([['c', 0, 'Cloud'], ['b', 1, 'Barret'], ['t', 2, 'Tifa']].map(([k, rec, who]) => [`row_${k}`, {
    addr: hex(rowAddress(rec)),
    type: 'u8',
    description: `Character record ${rec} (${who}) order byte (hypothesis, #355): Savemap.party[${rec}].order, ${hex(ROW_FRONT)} front row, ${hex(ROW_BACK)} back row. ${DECOMP} include/game.h (SavePartyMember +0x20; Savemap.party at +0x54). Compared inside the run only.`,
  }])),
};

const PRESS = (button) => ({ buttons: [button], frames: 4 });
const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const unchangedSince = (mark, names = SAVEMAP_SAMPLE) => names.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));
const ROW_VALUES = [ROW_BACK, ROW_FRONT];

export function orderLimitScenarios() {
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  const toRow = (row, metric) => [...OPEN_MENU, ...scriptFromPlan(menuPanelPlan(0, row), 'row0', metric), { wait: { frames: 60 } }];
  const opening = (row, label) => `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${row} (${label}; semantic/menu-panel.js), wait 60 frames`;
  const sampleNote = (mark) => `The savemap sample (${SAVEMAP_SAMPLE.join(', ')}) is unchanged since ${mark}; a sample, not a hash of the whole savemap.`;

  const limit = {
    ...base,
    name: 'save-boot-44a-limit-screen-open',
    description: `#355 (acceptance 1, 3): the Limit screen's overlay id. ${opening(LIMIT_ROW, 'Limit')}, mark before-open, then press Circle every 60 frames until menu_ovl reads ${OVERLAY_ANY[0]}-${OVERLAY_ANY[1]} (ovl_wait; 61 means a party pick came first, as for Magic and Status; 0 = never within 600 frames, and the script stops there), then 120 frames with no input. Reports the raw menu_ovl (the source claim is ${OVERLAY_LIMIT_CLAIM}, YAMA_LIMTMENU; another id refutes it), menu_prev and partyPick (pick). Checks: menu_ovl ${OVERLAY_LIMIT_CLAIM}; still in the menu (game_state 5) in field 116. ${sampleNote('before-open')} A rerun matches (match).`,
    input: [
      ...toRow(LIMIT_ROW, 'row_wait'),
      { mark: 'before-open' },
      { wait: { until: { mem: 'menu_ovl', in: [...OVERLAY_ANY] }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      { expect: { mem: 'menu_ovl', equals: OVERLAY_LIMIT_CLAIM } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('before-open'),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'ovl_wait', 'menu_ovl', 'menu_prev', 'pick', 'game_state', 'match'],
  };

  const circles = (n) => Array.from({ length: n }, (_, i) => [PRESS('circle'), { wait: { frames: ORDER_GAP } }, { mark: `o${i + 1}` }]).flat();
  const others = ['row_b', 'row_t'];
  const toggle = {
    ...base,
    name: 'save-boot-44b-order-row-toggle',
    description: `#355 (acceptance 2, 3): one row change on the Order screen. ${opening(ORDER_ROW, 'Order')}, mark o0, then Circle ${ORDER_TOGGLE} times, each followed by ${ORDER_GAP} frames and a mark (o1-o${ORDER_TOGGLE}): hypothesis, enter the party column, pick Cloud (party slot 0), Cloud again toggles his row. Then 120 frames. Reports menu_ovl and menu_prev raw (Order may load no overlay; the source claim for its slot is ${OVERLAY_ORDER_CLAIM}, YAMA_CHNGMENU) and partyPick (pick). Checks: Cloud's order byte (row_c, record 0 +0x20) changed since o0 (c_sign: -1 front to back, 1 back to front) and now reads ${hex(ROW_BACK)} or ${hex(ROW_FRONT)} (c_valid); Barret's and Tifa's are unchanged; still in the menu (game_state 5) in field 116. ${sampleNote('o0')} A rerun matches (match). The row byte itself does not leave the run.`,
    input: [...toRow(ORDER_ROW, 'row_wait'), { mark: 'o0' }, ...circles(ORDER_TOGGLE), { wait: { frames: 120 } }],
    assert: [
      { change: { mem: 'row_c', is: 'changed', since: 'o0' }, metric: 'c_sign' },
      { expect: { mem: 'row_c', in: ROW_VALUES }, metric: 'c_valid' },
      ...unchangedSince('o0', others),
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('o0'),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'menu_ovl', 'menu_prev', 'pick', 'c_sign', 'c_valid', 'match'],
  };

  const twice = {
    ...base,
    name: 'save-boot-44c-order-row-toggle-back',
    description: `#355 (acceptance 2, diagnostic): the same member twice toggles back. As 44b, but Circle ${ORDER_TOGGLE_TWICE} times (o1-o${ORDER_TOGGLE_TWICE}): after the toggle at o${ORDER_TOGGLE}, Circle picks Cloud again and the next Circle toggles him back. Checks: row_c changed since o${ORDER_TOGGLE} (back_sign: the opposite of 44b's c_sign if it toggled back) and is unchanged since o0 (end_sign 0); Barret's and Tifa's are unchanged; still in the menu in field 116. ${sampleNote('o0')} Reports menu_ovl and pick. The row byte itself does not leave the run.`,
    input: [...toRow(ORDER_ROW, undefined), { mark: 'o0' }, ...circles(ORDER_TOGGLE_TWICE), { wait: { frames: 120 } }],
    assert: [
      { change: { mem: 'row_c', is: 'changed', since: `o${ORDER_TOGGLE}` }, metric: 'back_sign' },
      { change: { mem: 'row_c', is: 'unchanged', since: 'o0' }, metric: 'end_sign' },
      { expect: { mem: 'row_c', in: ROW_VALUES } },
      ...unchangedSince('o0', others),
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('o0'),
    ],
    metrics: ['load_done', 'menu_ovl', 'pick', 'back_sign', 'end_sign'],
  };
  return [limit, toggle, twice];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of orderLimitScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
