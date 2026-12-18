// The Tier 2 scenarios of #381 (native Order panel follow-ups), generated so
// the moves are the planners' output (semantic/menu-panel.js menuPanelPlan to
// reach Order, semantic/order-screen.js orderCursorPlan in the party column)
// and the press timing is the panel's own (web/js/native-order.js PRESS_MS,
// STEP_MS). order-panel.test.js checks the committed files equal this.
//
//   node runner/test/unit/order-panel-scenarios.js    rewrite the files
//
// What #376 left open (notes/376-native-order.md, its review on PR #380):
//   - the wrap of orderCursor was read from one end value (45e: Down, Down
//     from slot 1 ended on 0); 45f checks Down from slot 2 reads 0 directly;
//   - the panel's toggle was proved with 4-frame presses 60 frames apart
//     (44b, 45b), not with its own timing (a planned cursor move, 1 s, Circle
//     held 100 ms, 1 s, Circle), and its focus model (Cross from the party
//     column returns to the main column) was never run; 45g plays both.
// #387 adds 45h: the panel's swap (a planned move to the first member,
// Circle, a planned move to the second, Circle) with its own timing; 45c
// proved the swap with unplanned 4-frame presses 60 frames apart.
//
// Only frame counts, small cursor values, change signs, match counts and
// addresses leave the run; the row bytes do not. It follows
// order-scenarios.js (#376). Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { orderCursorPlan, orderSwapPlans } from '../../../semantic/order-screen.js';
import { PRESS_MS, STEP_MS } from '../../../web/js/native-order.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';
import { MEMORY, ORDER_ROW, SAVE } from './order-scenarios.js';
import { ORDER_GAP, ROW_BACK, ROW_FRONT } from './order-limit-scenarios.js';
import { OPEN_MENU } from './status-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
/** Milliseconds to game frames (60 Hz). */
export const framesOf = (ms) => Math.round((ms * 60) / 1000);
/** The panel's press and step, in frames: 6 and 60. */
export const PANEL_HOLD = framesOf(PRESS_MS);
export const PANEL_STEP = framesOf(STEP_MS);
/** 45f: Circle enters on slot 0, then Down three times; orderCursor reads these after each. */
export const WRAP_PRESSES = Object.freeze(['circle', 'down', 'down', 'down']);
export const WRAP_VALUES = Object.freeze([0, 1, 2, 0]);
/** 45g: the panel's toggle target, Tifa in party slot 2 (character record 2; 45b toggled record 1). */
export const PANEL_TARGET = 2;
/** 45h: the panel's swap, Tifa (slot 2) with Cloud (slot 0): Downs to the first, Ups after the pick (45c only moved Down). */
export const SWAP_FIRST = 2;
export const SWAP_SECOND = 0;
/** The party slots after the swap (character ids; 0, 1, 2 before). */
export const SWAP_SLOTS = Object.freeze([2, 1, 0]);

const PRESS = (button, frames = 4) => ({ buttons: [button], frames });
const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const ROWS = ['row_c', 'row_b', 'row_t'];
const unchangedSince = (mark, names) => names.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));
const inMenu = [{ expect: { mem: 'game_state', equals: 5 } }, { expect: { mem: 'map_cur', equals: 116 } }];
const readNow = (value) => ({ wait: { until: { mem: 't2row', equals: value }, timeout: 1 } });

export function orderPanelScenarios() {
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  const toOrder = (metric) => [...OPEN_MENU, ...scriptFromPlan(menuPanelPlan(0, ORDER_ROW), 'row0', metric), { wait: { frames: 60 } }, { mark: 'o0' }];
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${ORDER_ROW} (Order; semantic/menu-panel.js), wait 60 frames, mark o0`;
  const sampleNote = `The savemap sample (${SAVEMAP_SAMPLE.join(', ')}) is unchanged since o0; a sample, not a hash of the whole savemap.`;

  const wrapSteps = WRAP_PRESSES.map((b, i) => [PRESS(b), { wait: { frames: ORDER_GAP } }, readNow(WRAP_VALUES[i]), { mark: `o${i + 1}` }]).flat();
  const wrap = {
    ...base,
    name: 'save-boot-45f-order-cursor-wrap',
    description: `#381 (the wrap, read directly): 45e read the wrap from one end value (Down, Down from slot 1 ended on 0). ${opening}, then ${WRAP_PRESSES.join(', ')}, each followed by ${ORDER_GAP} frames, a one-frame check that orderCursor (t2row, g_PartyMenuTables[2].row) reads ${WRAP_VALUES.join(', ')} (enter on slot 0, Down, Down, then Down from slot 2: the scenario fails at the first that does not) and a mark (o1-o${WRAP_PRESSES.length}). Then 60 frames. Checks: t2row reads ${WRAP_VALUES[WRAP_VALUES.length - 1]} at the end (wrap: Down from the last slot goes to the first); no row byte changed since o0; still in the menu (game_state 5) in field 116; ${sampleNote} A rerun matches (match).`,
    input: [...toOrder('row_wait'), ...wrapSteps, { wait: { frames: 60 } }],
    assert: [
      { expect: { mem: 't2row', equals: WRAP_VALUES[WRAP_VALUES.length - 1] }, metric: 'wrap' },
      ...unchangedSince('o0', ROWS),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'wrap', 't2row', 'pick', 'row0', 'match'],
  };

  const plan = orderCursorPlan(0, PANEL_TARGET);
  const panel = {
    ...base,
    name: 'save-boot-45g-order-panel-timing',
    description: `#381 (the native Order panel's own timing and focus model): ${opening}. Circle (4 frames; the player enters the party column), ${ORDER_GAP} frames, a one-frame check that t2row reads 0, mark p0. Then what a tap on Tifa (party slot ${PANEL_TARGET}) sends: orderCursorPlan(0, ${PANEL_TARGET}) (semantic/order-screen.js; ${plan.steps.length} Downs held ${plan.timing.hold} frames, each checked on t2row within ${plan.timing.settle} frames, ${plan.timing.gap} frames apart; cur_wait), mark p1, ${PANEL_STEP} frames (STEP_MS), Circle held ${PANEL_HOLD} frames (PRESS_MS: pick), ${PANEL_STEP} frames, mark p2, Circle held ${PANEL_HOLD} frames (toggle), 120 frames (the panel's 8 confirm polls at 4 Hz), mark p3. Then Back: Cross held ${PANEL_HOLD} frames, ${ORDER_GAP} frames, and Down (4 frames), which in the main column moves menuCursor ${ORDER_ROW} to ${ORDER_ROW + 1} (main_wait; the focus model, orderFocusAfter: Cross returns to the main column). Checks: Tifa's order byte (row_t, record 2 +0x20) changed since p2 (t_sign: -1 front to back, 1 back to front) and reads ${hex(ROW_BACK)} or ${hex(ROW_FRONT)} (t_valid); Cloud's and Barret's unchanged since o0; t2row unchanged since p3 (the Down moved the main column, not the party column); still in the menu in field 116; ${sampleNote} A rerun matches (match). The row bytes do not leave the run.`,
    input: [
      ...toOrder('row_wait'),
      PRESS('circle'), { wait: { frames: ORDER_GAP } }, readNow(0), { mark: 'p0' },
      ...scriptFromPlan(plan, 't2row', 'cur_wait'), { mark: 'p1' },
      { wait: { frames: PANEL_STEP } }, PRESS('circle', PANEL_HOLD),
      { wait: { frames: PANEL_STEP } }, { mark: 'p2' }, PRESS('circle', PANEL_HOLD),
      { wait: { frames: 120 } }, { mark: 'p3' },
      PRESS('cross', PANEL_HOLD), { wait: { frames: ORDER_GAP } },
      PRESS('down'), { wait: { until: { mem: 'row0', equals: ORDER_ROW + 1 }, timeout: 30 }, metric: 'main_wait' },
      { wait: { frames: 20 } },
    ],
    assert: [
      { change: { mem: 'row_t', is: 'changed', since: 'p2' }, metric: 't_sign' },
      { expect: { mem: 'row_t', in: [ROW_BACK, ROW_FRONT] }, metric: 't_valid' },
      ...unchangedSince('o0', ['row_c', 'row_b']),
      ...unchangedSince('p3', ['t2row']),
      ...inMenu,
      ...unchangedSince('o0', SAVEMAP_SAMPLE),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'cur_wait', 't_sign', 't_valid', 'main_wait', 'row0', 'match'],
  };
  const swapPlans = orderSwapPlans(0, SWAP_FIRST, SWAP_SECOND);
  const describePlan = (p, mark) => `${p.steps.map((x) => x.button).join(', ')} held ${p.timing.hold} frames, each checked on t2row within ${p.timing.settle} frames, ${p.timing.gap} frames apart; ${mark}`;
  const swap = {
    ...base,
    name: 'save-boot-45h-order-panel-swap',
    description: `#387 (the native Order panel's swap, with its own timing): ${opening}. Circle (4 frames; the player enters the party column), ${ORDER_GAP} frames, a one-frame check that t2row reads 0, mark p0. Then what Swap, Tifa (slot ${SWAP_FIRST}), Cloud (slot ${SWAP_SECOND}) sends: orderSwapPlans(0, ${SWAP_FIRST}, ${SWAP_SECOND}).toFirst (semantic/order-screen.js; ${describePlan(swapPlans.toFirst, 'cur_wait')}), mark p1, ${PANEL_STEP} frames (STEP_MS), Circle held ${PANEL_HOLD} frames (PRESS_MS: pick Tifa), ${PANEL_STEP} frames, mark p2, .toSecond (${describePlan(swapPlans.toSecond, 'cur2_wait: the cursor moves Up after a pick')}), mark p3, ${PANEL_STEP} frames, Circle held ${PANEL_HOLD} frames (swap), 120 frames (the panel's 8 confirm polls at 4 Hz), mark p4. Checks: the party slots read ${SWAP_SLOTS.join(', ')} (0, 1, 2 in the save; Barret stays in slot 1); slot 0's HP now below slot 2's (hp_sign -1: Tifa's 100 against Cloud's 200 in the save; partyHp is per slot); slot 1's HP unchanged since o0; no row byte changed since o0 (a swap, not a toggle); the inventory slot and Cloud's gear (per character record) unchanged since o0; still in the menu in field 116. Reports the three slots raw (small ids). A rerun matches (match).`,
    input: [
      ...toOrder(null),
      PRESS('circle'), { wait: { frames: ORDER_GAP } }, readNow(0), { mark: 'p0' },
      ...scriptFromPlan(swapPlans.toFirst, 't2row', 'cur_wait'), { mark: 'p1' },
      { wait: { frames: PANEL_STEP } }, PRESS('circle', PANEL_HOLD),
      { wait: { frames: PANEL_STEP } }, { mark: 'p2' },
      ...scriptFromPlan(swapPlans.toSecond, 't2row', 'cur2_wait'), { mark: 'p3' },
      { wait: { frames: PANEL_STEP } }, PRESS('circle', PANEL_HOLD),
      { wait: { frames: 120 } }, { mark: 'p4' },
    ],
    assert: [
      ...SWAP_SLOTS.map((v, i) => ({ expect: { mem: `slot${i}`, equals: v } })),
      { compare: { mem: 'hp0', with: 'hp2', is: 'less' }, metric: 'hp_sign' },
      ...unchangedSince('o0', ['hp1', ...ROWS]),
      ...inMenu,
      ...unchangedSince('o0', ['inv0', 'weapon0', 'wmat0']),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'cur_wait', 'cur2_wait', 'slot0', 'slot1', 'slot2', 'hp_sign', 'match'],
  };
  return [wrap, panel, swap];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of orderPanelScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
