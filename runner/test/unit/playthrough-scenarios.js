// #120: the headless touch-action playthrough, generated from the touch layer
// so the committed scripts are its output, not hand-written:
//   - drag-to-walk directions come from web/js/field-drag.js (a drag of
//     DRAG_PX CSS pixels, short of a run, gives one direction's pad bits);
//   - field buttons from FIELD_ACTIONS (semantic/controls.js);
//   - battle turns from the battle panel's plan (semantic/battle-panel.js,
//     #116) and BATTLE_PANEL_ACTIONS.
// playthrough.test.js checks the committed files equal this.
//
//   node runner/test/unit/playthrough-scenarios.js    rewrite the files
//
// Only one Tier 2 slot was free (63 of 64 used), so the playthrough is ONE
// scenario that grows stretch by stretch: each stretch is a segment, and the
// scenario runs them in order. Every stretch ends on a wait.until (mode or
// field ID); a timeout fails the scenario, so earlier stretches stay checked.
//
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, BATTLE_WIDGET_COMMAND, BATTLE_WIDGET_NONE, BATTLE_WIDGET_TARGET, FIELD_GATEWAYS } from '../../../semantic/addresses.js';
import { battlePanelPlan } from '../../../semantic/battle-panel.js';
import { BATTLE_PANEL_ACTIONS, FIELD_ACTIONS, NAMING_ACTIONS } from '../../../semantic/controls.js';
import { createFieldDrag } from '../../../web/js/field-drag.js';
import { padNames } from '../../../web/js/pad.js';
import { MD1_2, NAME_ENTRY, ROUTE as GATE_ROUTE } from './naming-scenarios.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';

export { SCENARIO_DIR, serialise };
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SEGMENT_DIR = path.resolve(HERE, '../../../harness/scenarios/segments');

/** A drag this long (CSS px) walks; RUN_DISTANCE (64) would add Cross (run). */
export const DRAG_PX = 40;
const DIAG = DRAG_PX / Math.SQRT2;
/** Screen offsets (y grows downwards) for each walking direction. */
const DRAG_VECTORS = Object.freeze({
  up: [0, -DRAG_PX],
  'up-left': [-DIAG, -DIAG],
  left: [-DRAG_PX, 0],
  'down-left': [-DIAG, DIAG],
  down: [0, DRAG_PX],
  'down-right': [DIAG, DIAG],
  right: [DRAG_PX, 0],
  'up-right': [DIAG, -DIAG],
});

/** Every drag direction the generator may use. */
export const DRAG_DIRECTIONS = Object.freeze(Object.keys(DRAG_VECTORS));

/** The pad buttons field-drag.js holds for a drag in direction `dir` (lower-case PAD names). */
export function dragButtons(dir) {
  const v = DRAG_VECTORS[dir];
  if (!v) throw new RangeError(`unknown drag direction ${dir}`);
  const drag = createFieldDrag();
  const mask = drag.move(v[0], v[1], 0);
  return padNames(mask).map((n) => n.toLowerCase());
}

const fieldButton = (id) => {
  const a = FIELD_ACTIONS.find((x) => x.id === id);
  if (!a) throw new RangeError(`no field action ${id}`);
  return a.button;
};

const DECOMP = 'Xeeynamo/ff7-decomp@9411173 (reference only, no code)';
const DECOMP_BATTLE = 'Xeeynamo/ff7-decomp@d4db3de3c3aaf61269e048cf3f6a458996290de0 (reference only, no code)';
export const MEMORY = Object.freeze({
  game_state: {
    addr: '0x8009c560',
    type: 'u16',
    description: `gameState: g_GameState (s16 as u16; confirmed #76): field 1, battle 2. ${DECOMP} config/symbols.main.us.txt`,
  },
  map_cur: {
    addr: '0x8009a05c',
    type: 'u16',
    description: `fieldId: g_FieldCurrentMap (s16 as u16; confirmed #77): md1stin 0x74, md1_1 0x75. ${DECOMP} config/symbols.main.us.txt, include/game.h`,
  },
  loading: {
    addr: '0x800965e8',
    type: 'u16',
    description: `fieldLoading: g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field. ${DECOMP} config/symbols.main.us.txt`,
  },
  widget: {
    addr: '0x800f3896',
    type: 'u16',
    description: `battleMenuWidget: g_BattleMenuModalWidgetId (s16 as u16; confirmed #110): 0xffff none, 1 the command menu, 0 target selection. ${DECOMP_BATTLE} config/symbols.battle.txt, src/battle/battle3.c`,
  },
  row0: {
    addr: '0x800f90bf',
    type: 'u8',
    description: `battleCommandRow0: D_800F90B4[0].table00.row (confirmed #110): party slot 0's command cursor row, 0 = Attack. ${DECOMP_BATTLE} src/battle/battle_private.h, include/game.h MenuTable`,
  },
  hp0: {
    addr: '0x8009d85c',
    type: 'u16',
    description: `partyHp0: g_ActiveCharacters[0].hp (s16 as u16; confirmed #78): Cloud's current HP. ${DECOMP} config/symbols.main.us.txt, include/game.h ActiveCharacterData`,
  },
});

/** A signed battleMenuWidget value from semantic/ as the u16 the `widget` entry reads. */
export const widgetU16 = (v) => v & 0xffff;
export const WIDGET_NONE = widgetU16(BATTLE_WIDGET_NONE);
export const WIDGET_TARGET = widgetU16(BATTLE_WIDGET_TARGET);
export const WIDGET_COMMAND = widgetU16(BATTLE_WIDGET_COMMAND);
const HOLD = 4;
const SETTLE = 30;
/** Frames between the command menu opening and the first tap (as reactor-mode-4f). */
export const MENU_SETTLE = 30;

/**
 * Walk with a drag in `dir` while tapping Interact, until `until` holds.
 * format 2 holds one set of buttons per press, so the drag and the tap are
 * held together for `hold` of every `every` frames (a re-landed drag gives the
 * same mask: field-drag.js keeps no state across a release).
 */
function walk(dir, until, timeout, { interact = false, every = 60, hold = 59, metric } = {}) {
  const buttons = [...dragButtons(dir), ...(interact ? [fieldButton('interact')] : [])];
  const w = { wait: { until, timeout, press: { buttons, every, hold } } };
  if (metric) w.metric = metric;
  return w;
}

/**
 * One battle turn of party slot 0 with the battle panel (#116): wait for the
 * command menu, check the cursor is where the plan starts (the executor's
 * `start` check), run the plan to row `to` (scriptFromPlan: each press waits
 * for the planned row, as the executor does), tap the row (select), then in
 * target selection tap Confirm. Each wait ends on the widget value #110
 * confirmed; a timeout fails the scenario.
 */
export function battleTurn(to, metric, { target, done, menuTimeout = 1800 } = {}) {
  const from = 0; // the command cursor at menu open (#110: reads 0 in the first guard battle)
  const plan = battlePanelPlan(from, to);
  return [
    { wait: { until: { mem: 'widget', equals: WIDGET_COMMAND }, timeout: menuTimeout }, ...(metric ? { metric } : {}) },
    // A tap can't come the frame the panel appears; reactor-mode-4f (#110) also
    // left the menu 30 frames before its first press.
    { wait: { frames: MENU_SETTLE } },
    { wait: { until: { mem: 'row0', equals: from }, timeout: SETTLE } },
    ...scriptFromPlan(plan, 'row0'),
    { buttons: [BATTLE_PANEL_ACTIONS.select.button], frames: HOLD },
    { wait: { until: { mem: 'widget', equals: WIDGET_TARGET }, timeout: SETTLE }, ...(target ? { metric: target } : {}) },
    { buttons: [BATTLE_PANEL_ACTIONS.confirm.button], frames: HOLD },
    { wait: { until: { mem: 'widget', equals: WIDGET_NONE }, timeout: SETTLE }, ...(done ? { metric: done } : {}) },
  ];
}

/**
 * Stretch 1: reactor-entrance → the first guard battle → md1_1.
 * - Drag up with Interact taps until battle (#76: Up reached it in 839 frames).
 * - Battle: wait for BattleMenuInit (widget none), then two Attack turns with
 *   the battle panel (two guards, and one Attack fells at most one, so the
 *   battle lasts at least two turns). Then, until field mode, Circle every 30
 *   frames: that is Command 1 (Attack, plan from row 0 is empty) and Confirm
 *   tapped as the panel offers them, and the classic pad's ○ on the result
 *   screens (auto-controls shows the classic pad outside field mode; the panel
 *   is hidden there).
 * - Field: Interact taps until the picture is still for 5 s (#77's
 *   after-battle rule), then drag up-left until the field ID leaves md1stin
 *   (#77: the only exit side), then #77's load rule.
 */
export function stretch1() {
  return {
    $schema: '../../schema/scenario.schema.json',
    name: 'touch-1-first-battle',
    description: '#120 stretch 1, generated by runner/test/unit/playthrough-scenarios.js from the touch layer (field-drag.js directions, FIELD_ACTIONS, the battle panel plan): from reactor-entrance, drag up with Interact taps until battle; two Attack turns with the battle panel (Command 1, Confirm); Command 1 / Confirm taps and the classic pad ○ until field mode; Interact taps until a still picture; drag up-left until the field ID leaves md1stin; wait for the field to load. Needs memory names game_state, map_cur, loading, widget, row0. Metrics: battle_wait, turn1, t1_target, t1_done, turn2, end_wait, next_wait.',
    steps: [
      walk('up', { mem: 'game_state', equals: 2 }, 1800, { interact: true, every: 20, hold: 15, metric: 'battle_wait' }),
      { wait: { until: { mem: 'widget', equals: WIDGET_NONE }, timeout: 600 } },
      ...battleTurn(0, 'turn1', { target: 't1_target', done: 't1_done' }),
      // Attempt 1 (5c866b4): turn2 0 with turn1 496, so some wait from turn 1's
      // select onwards timed out; t1_target/t1_done say which, and turn 2's
      // menu wait is longer in case the guards act first.
      ...battleTurn(0, 'turn2', { menuTimeout: 3600 }),
      {
        wait: {
          until: { mem: 'game_state', equals: 1 },
          timeout: 10800,
          press: { buttons: [BATTLE_PANEL_ACTIONS.confirm.button], every: 30, hold: HOLD },
        },
        metric: 'end_wait',
      },
      { wait: { stillFrames: 300, timeout: 3600, press: { buttons: [fieldButton('interact')], every: 60, hold: HOLD } } },
      walk('up-left', { mem: 'map_cur', differs: 0x74 }, 3600, { metric: 'next_wait' }),
      { wait: { until: { mem: 'loading', differs: 2 }, timeout: 600 } },
      { wait: { until: { mem: 'loading', equals: 2 }, timeout: 3600 } },
    ],
  };
}

/**
 * Branch-only diagnostics of #120 stretch 2's blocker. The merged generator
 * has DIAGNOSTIC false, so the committed touch-playthrough stays stretch 1.
 * - #200 (PR #201) replayed PR #197 attempt 3 (up-left 2400, up 1200) and
 *   found Cloud stops dead 60-100 frames into the up leg, with no window open
 *   and models 1-2 still: a wall or solid obstacle (notes, "#200").
 * - #202 (PR #203): the same up-left leg, up 200 frames (into the stall),
 *   then up-right / up-left probes: both move Cloud, neither reaches gateway
 *   1's line; the obstacle spans its x-range just below it (notes, "#202").
 * - #204 (this): the same input up to the stall point (up-left 2400, up 200),
 *   then 30 frames still. Signs say where field models 1-6 lie against
 *   Cloud and gateway 1 (DIAG_RUN below), to tell a solid model from the
 *   walkmesh; map_cur says he is still in md1_1.
 * Interact taps 15 of every 20 frames throughout, as attempt 3.
 */
export const DIAGNOSTIC = false;
/**
 * #204 run 1 ('models-y', c03ca4e) put every model 1-6 above Cloud in y.
 * Run 2 ('models-line') compares gateway 1's y1 with each model's PosY
 * (+1: the model is below the md1_2 line, so between Cloud and it), and y2
 * with Cloud's (the line's other end).
 */
export const DIAG_RUN = 'models-line';
export const DIAG_LEGS = Object.freeze([['up-left', 2400], ['up', 200]]);
/** The other field models (md1_1 has 7; #200). */
export const DIAG_MODELS = Object.freeze([1, 2, 3, 4, 5, 6]);

export function stretch2Diagnostic() {
  const steps = [{ wait: { frames: 30 } }];
  for (const [dir, frames] of DIAG_LEGS) {
    const drag = dragButtons(dir);
    const tap = [...drag, fieldButton('interact')];
    for (let f = 0; f < frames; f += 20) steps.push({ buttons: tap, frames: 15 }, { buttons: drag, frames: 5 });
  }
  steps.push({ wait: { frames: 30 } });
  return {
    $schema: '../../schema/scenario.schema.json',
    name: 'touch-2-md1-1-diagnostic',
    description: `#204 (diagnostic for #120 stretch 2), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in md1_1 after it loads, wait 30 frames, then drag (field-drag.js) with Interact taps (FIELD_ACTIONS): ${DIAG_LEGS.map(([d, f]) => `${d} ${f} frames`).join(', then ')} (to #200's stall point); wait 30 frames. Needs memory names pos_x, pos_y, gw1_y1, gw1_y2 and the model positions m<k>_x / m<k>_y.`,
    steps,
  };
}

const DIAG_DESC = `${DECOMP} config/symbols.main.us.txt, include/game.h FieldEntity`;
const DECOMP_FIELD = 'Xeeynamo/ff7-decomp@2c9239a4da08f039b1dcd4a3c9c34fe3fe7287fe (reference only, no code)';
/** Byte offsets inside one FieldGateway (#112): LinePos x1, y1 at +0/+2, x2, y2 at +6/+8. */
export const GATEWAY_FIELDS = Object.freeze({ x1: 0x0, y1: 0x2, x2: 0x6, y2: 0x8 });
/** A deref location for gateway `i`'s `field` (#112: g_FieldTriggers -> gateways[i]). */
export function gatewayLocation(i, field) {
  const off = FIELD_GATEWAYS.offset + i * FIELD_GATEWAYS.size + GATEWAY_FIELDS[field];
  return {
    addr: '0x800716c4',
    deref: `0x${off.toString(16)}`,
    type: 'u16',
    description: `fieldTriggers -> gateways[${i}] ${field} (s16 as u16; layout confirmed #112: gateways at +0x38, 0x18 bytes, x/y at +0/+2 and +6/+8). In md1_1, gateway 1 leads to md1_2 (PR #197 attempt 1). ${DECOMP_FIELD} include/game.h FieldTriggers, FieldGateway, LinePos`,
  };
}
/** fieldX/fieldY element 0's address and the FieldEntity stride (#77, #99). */
export const FIELD_X0 = 0x80074eb0;
export const FIELD_Y0 = 0x80074eb4;
export const FIELD_ENTITY_STRIDE = 0x84;
/** m<k>_x / m<k>_y: field model k's PosX/PosY (hypotheses for k >= 1; #99 confirmed only model 0). */
function modelMemory() {
  const out = {};
  for (const k of DIAG_MODELS) {
    out[`m${k}_x`] = { addr: `0x${(FIELD_X0 + k * FIELD_ENTITY_STRIDE).toString(16)}`, type: 'u32', description: `fieldX[${k}]: g_FieldEntity[${k}].PosX (s32 as u32; the array is confirmed for element 0 only, #77/#99; element ${k} is a hypothesis). ${DIAG_DESC}` };
    out[`m${k}_y`] = { addr: `0x${(FIELD_Y0 + k * FIELD_ENTITY_STRIDE).toString(16)}`, type: 'u32', description: `fieldY[${k}]: g_FieldEntity[${k}].PosY (s32 as u32; the array is confirmed for element 0 only, #77/#99; element ${k} is a hypothesis). ${DIAG_DESC}` };
  }
  return out;
}
export const DIAG_MEMORY = Object.freeze({
  pos_x: { addr: '0x80074eb0', type: 'u32', description: `fieldX[0]: g_FieldEntity[0].PosX (s32 as u32; confirmed #77): the player (playerModel 0, #99); field units << 12. ${DIAG_DESC}` },
  pos_y: { addr: '0x80074eb4', type: 'u32', description: `fieldY[0]: g_FieldEntity[0].PosY (s32 as u32; confirmed #77): the player; field units << 12. ${DIAG_DESC}` },
  gw1_x1: gatewayLocation(1, 'x1'),
  gw1_y1: gatewayLocation(1, 'y1'),
  gw1_x2: gatewayLocation(1, 'x2'),
  gw1_y2: gatewayLocation(1, 'y2'),
  ...modelMemory(),
});

const sign = (mem, withMem, metric, shift = 12) => ({ compare: { mem, with: withMem, shift, signed: true, is: 'unequal' }, metric });
const RUN1_END = Object.freeze({
  summary: 'field mode; and, as signs whatever the checks say: m1y .. m6y (field model k\'s PosY against Cloud\'s at the end, both raw), g1y (gateway 1\'s y1 against Cloud); raw map_cur at the end.',
  assert: [
    { expect: { mem: 'game_state', equals: 1 } },
    ...DIAG_MODELS.map((k) => sign(`m${k}_y`, 'pos_y', `m${k}y`, 0)),
    sign('gw1_y1', 'pos_y', 'g1y'),
  ],
  metrics: [...DIAG_MODELS.map((k) => `m${k}y`), 'g1y', 'map_cur'],
});
const RUN2_END = Object.freeze({
  summary: 'field mode; and, as signs whatever the checks say: l1 .. l6 (gateway 1\'s y1 against field model k\'s PosY: +1 when the model is below the md1_2 line), g1y2 (gateway 1\'s y2 against Cloud); raw map_cur at the end.',
  assert: [
    { expect: { mem: 'game_state', equals: 1 } },
    ...DIAG_MODELS.map((k) => sign('gw1_y1', `m${k}_y`, `l${k}`)),
    sign('gw1_y2', 'pos_y', 'g1y2'),
  ],
  metrics: [...DIAG_MODELS.map((k) => `l${k}`), 'g1y2', 'map_cur'],
});
/** End checks of the diagnostic. Its compare checks may fail by design: their metrics (signs) are what it is for. */
export const DIAG_END = DIAG_RUN === 'models-y' ? RUN1_END : RUN2_END;

export const STRETCHES = DIAGNOSTIC ? [stretch1, stretch2Diagnostic] : [stretch1];

/** A segment without its waits' metric names (the scenario's 8 metrics go to the diagnostic); waits stay, so a timeout still fails. */
export function withoutMetrics(segment) {
  return { ...segment, steps: segment.steps.map(({ metric, ...rest }) => rest) };
}

function diagnosticScenario(segments) {
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'touch-playthrough',
    description: `#204: a diagnostic of #120 stretch 2's blocker, on the #204 branch only (the merged scenario is stretch 1). The input is the generated segments ${segments.map((s) => s.name).join(', ')} (runner/test/unit/playthrough-scenarios.js). Stretch 1's waits still fail the scenario on a timeout. End checks: ${DIAG_END.summary} Only signs and small state values leave.`,
    boot: { from: 'reactor-entrance' },
    memory: { ...MEMORY, ...DIAG_MEMORY },
    input: segments.map((s) => ({ segment: s.name })),
    assert: DIAG_END.assert,
    metrics: DIAG_END.metrics,
  };
}

export function playthroughScenario(segments) {
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'touch-playthrough',
    description: `#120: the M3 exit chain, played with touch-layer actions only. One scenario that grows stretch by stretch (63 of 64 Tier 2 slots were taken); the input is the generated segments ${segments.map((s) => s.name).join(', ')} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Each stretch ends on a wait.until, and a timeout fails the scenario. End checks: the field ID is md1_1 (0x75), field mode, Cloud's HP is above 0, and a rerun matches (match). Only frame counts and 1/0 leave.`,
    boot: { from: 'reactor-entrance' },
    memory: MEMORY,
    input: segments.map((s) => ({ segment: s.name })),
    assert: [
      { expect: { mem: 'map_cur', equals: 0x75 } },
      { expect: { mem: 'game_state', equals: 1 } },
      { expect: { mem: 'hp0', in: [1, 9999] } },
      { sameState: 'rerun', metric: 'match' },
    ],
    snapshot: 'touch-md1-1',
    // next_ok and hp_ok stay checks (they count in pass/fail) without metrics: 8 is the limit.
    metrics: ['battle_wait', 'turn1', 't1_target', 't1_done', 'turn2', 'end_wait', 'next_wait', 'match'],
  };
}

/**
 * Stretch 2 (#120 budget 4): md1_1 → md1_2 through the gate scene, as a
 * chained scenario. touch-playthrough stays stretch 1 and keeps its
 * snapshot touch-md1-1, because #289's touch-s2n-naming-confirm boots from
 * it; touch-s2-md1-2 boots from the same snapshot (its name sorts after
 * touch-playthrough, and a snapshot chain stays in one Tier 2 shard) and
 * keeps touch-md1-2 for stretch 3 (agent default, recorded on PR #197).
 *
 * The segment is one route step (#282, #293): the route steers Cloud over
 * md1_1's walkmesh to gateway 1 with drag directions, presses Interact
 * through every message window that waits for Circle, and on the naming
 * screen plays the touch layer's "Use default name" action
 * (NAMING_ACTIONS.useDefault, #289). Limits are touch-s2n-naming-confirm's
 * (budget 4 attempt 2 reached md1_2 with them, PR #197 touch-s2s-gw-sc).
 */
export const STRETCH2_SEGMENT = 'touch-2-gate-scene';
export function stretch2() {
  const use = NAMING_ACTIONS.useDefault;
  const seq = use.sequence.map((g) => g.join(' + ')).join(', then ');
  return {
    $schema: '../../schema/scenario.schema.json',
    name: STRETCH2_SEGMENT,
    description: `#120 stretch 2, generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in md1_1 after it loads, wait 30 frames, then route to gateway 1 (md1_2) over the walkmesh with drag directions, at most ${GATE_ROUTE.timeout} frames, driving the gate scene: Interact (FIELD_ACTIONS) through every message window that waits for Circle and, on the naming screen (gameState 5 with fieldEventCmd ${NAME_ENTRY}), NAMING_ACTIONS.useDefault (${seq}); then wait for md1_2 to load. Needs memory names map_cur and loading; metrics out_g, named, nleft.`,
    steps: [
      { wait: { frames: 30 } },
      {
        route: {
          to: { gateway: 1 },
          ...GATE_ROUTE,
          naming: use.sequence.map((g) => [...g]),
          report: { outcome: 'out_g', named: 'named', nleft: 'nleft' },
        },
      },
      { wait: { until: { mem: 'map_cur', equals: MD1_2 }, timeout: 600 } },
      { wait: { until: { mem: 'loading', equals: 2 }, timeout: 3600 } },
    ],
  };
}

export function playthrough2Scenario(segment) {
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'touch-s2-md1-2',
    description: `#120 stretch 2 of the M3 exit chain, played with touch-layer actions only: boots from touch-md1-1 (kept by touch-playthrough, stretch 1) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). End checks: the field ID is md1_2 (0x76), field mode, fieldEventCmd is no longer ${NAME_ENTRY} (the naming screen closed), Cloud's HP is above 0, and a rerun matches (match). Keeps snapshot touch-md1-2 for stretch 3. Metrics: out_g (route outcome: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path), named (route frame + 1 when the naming screen was first seen, 0 never), nleft (frames on the naming screen, 0 never), and the end checks (1 holds, 0 not). Only those numbers leave.`,
    boot: { from: 'touch-md1-1' },
    memory: {
      game_state: MEMORY.game_state,
      map_cur: { ...MEMORY.map_cur, description: MEMORY.map_cur.description.replace('md1_1 0x75', 'md1_1 0x75, md1_2 0x76') },
      loading: MEMORY.loading,
      hp0: MEMORY.hp0,
      event_cmd: {
        addr: `0x${ADDRESS_TABLE.entries.find((e) => e.name === 'fieldEventCmd').address.toString(16)}`,
        type: 'u8',
        description: 'fieldEventCmd: g_FieldState.eventCmd (u8; #289 confirms 6, character name entry). Xeeynamo/ff7-decomp@33ce78c (reference only, no code) include/game.h',
      },
    },
    input: [{ segment: segment.name }],
    assert: [
      { expect: { mem: 'map_cur', equals: MD1_2 }, metric: 'md1_2' },
      { expect: { mem: 'game_state', equals: 1 }, metric: 'field' },
      { expect: { mem: 'event_cmd', differs: NAME_ENTRY }, metric: 'evt_off' },
      { expect: { mem: 'hp0', in: [1, 9999] } },
      { sameState: 'rerun', metric: 'match' },
    ],
    snapshot: 'touch-md1-2',
    metrics: ['out_g', 'named', 'nleft', 'md1_2', 'field', 'evt_off', 'match'],
  };
}

/**
 * Stretch 3 (fresh budget), attempt 2: md1_2 through gateway 1, booting
 * from touch-md1-2 (kept by touch-s2-md1-2). Attempt 1's probes (PR #297,
 * tier2-eval 46001970003) found gateway 0 leads back to md1_1 (117), and
 * gateway 1 is 36 triangles away with none locked, but a random battle
 * stopped the route (smode 2) 21 triangles short. So the route now drives
 * battles too: inside a scene drive, in battle mode it presses the battle
 * panel's select, then Confirm (BATTLE_PANEL_ACTIONS; both Circle), one
 * every 30 frames in turn: Command 1 (Attack) with the empty row-0 plan and
 * the first target, as stretch 1's fallback, and the classic pad's Circle
 * on the result screens. Gateway 1's field is not known yet, so the end
 * checks are "left md1_2" in field mode, HP above 0 and a rerun match; the
 * field ID reached is a metric.
 */
export const S3_BOOT = 'touch-md1-2';
export const S3_GATEWAY = 1;
/**
 * Where gateway 1 leads: field 119 (0x77), measured in Tier 2 on PR #297
 * (3f951b5, budget 2 attempt 2: out_g 1, left 1, map_cur 119, mfail 8).
 */
export const S3_END_FIELD = 119;
/** The snapshot stretch 3 keeps at its end, for the next stretch to boot from. */
export const S3_SNAPSHOT = 'touch-s3-end';
export const S3_SEGMENT = 'touch-3-md1-2-gw1';
export const S3_ROUTE = Object.freeze({ timeout: 24000, patience: 120, detour: 6, nudge: 300, scene: 6000 });
export const S3_BATTLE = Object.freeze([BATTLE_PANEL_ACTIONS.select.button, BATTLE_PANEL_ACTIONS.confirm.button]);
export const S3_SETTLE = 600;

export function stretch3() {
  return {
    $schema: '../../schema/scenario.schema.json',
    name: S3_SEGMENT,
    description: `#120 stretch 3, generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in md1_2 after it loads, wait 30 frames, then route to gateway ${S3_GATEWAY} over the walkmesh with drag directions, at most ${S3_ROUTE.timeout} frames, driving scenes (Interact, FIELD_ACTIONS, through every message window that waits for Circle) and battles (the battle panel's select, then Confirm, BATTLE_PANEL_ACTIONS, one every 30 frames in turn); then wait ${S3_SETTLE} frames. If the walkmesh's two sources still disagree after the re-plan wait, use the first consistent single source (meshFallback: the overlay variables', then the header's). Metrics out_g, remain, and why a re-plan after a drive failed (mfail, mwait, mpos; budget 2).`,
    steps: [
      { wait: { frames: 30 } },
      {
        route: {
          to: { gateway: S3_GATEWAY },
          ...S3_ROUTE,
          battle: S3_BATTLE.map((b) => [b]),
          meshFallback: true,
          report: { outcome: 'out_g', remain: 'remain', mfail: 'mfail', mwait: 'mwait', mpos: 'mpos' },
        },
      },
      { wait: { frames: S3_SETTLE } },
    ],
  };
}

export function playthrough3Scenario(segment) {
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'touch-s3-md1-2-gw1',
    description: `#120 stretch 3 (budget 2, attempt 2, end pinned), played with touch-layer actions only: boots from ${S3_BOOT} (kept by touch-s2-md1-2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). End checks: field mode, the field ID is ${S3_END_FIELD} (0x${S3_END_FIELD.toString(16)}, where gateway 1 leads; at_end), Cloud's HP is above 0, and a rerun matches (match). Keeps snapshot ${S3_SNAPSHOT} for the next stretch. Metrics: out_g (route outcome: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path), remain (triangles left to the goal), mfail (why the first re-plan read after a drive failed: 1-4 walkmesh header, data, count, pointers; 5 no player; 6 triangle index out of range; 7 or 8 the pointers disagreed and the overlay variables' (7) or the header's (8) mesh was used instead; 0 none), mwait (frames the re-plan waited for a good read, at most 600), mpos (the player's triangle index + 1 at that failure), map_cur (the field ID at the end, raw), at_end and match (1 holds, 0 not). Only those numbers leave.`,
    boot: { from: S3_BOOT },
    memory: {
      game_state: MEMORY.game_state,
      map_cur: { ...MEMORY.map_cur, description: MEMORY.map_cur.description.replace('md1_1 0x75', `md1_1 0x75, md1_2 0x76, gateway 1 of md1_2 ${S3_END_FIELD}`) },
      hp0: MEMORY.hp0,
    },
    input: [{ segment: segment.name }],
    assert: [
      { expect: { mem: 'game_state', equals: 1 } },
      { expect: { mem: 'map_cur', equals: S3_END_FIELD }, metric: 'at_end' },
      { expect: { mem: 'hp0', in: [1, 9999] } },
      { sameState: 'rerun', metric: 'match' },
    ],
    snapshot: S3_SNAPSHOT,
    metrics: ['out_g', 'remain', 'mfail', 'mwait', 'mpos', 'map_cur', 'at_end', 'match'],
  };
}

/**
 * Stretch 4 (fresh budget): field 119 through gateway 2, booting from
 * touch-s3-end (kept by touch-s3-md1-2-gw1). Attempt 1's probes (PR #306,
 * 75354a2, tier2 check 141489911250) found gateway 0 leads back to md1_2
 * (118), gateway 1 stalls 2 triangles short (out_g 2), gateways 3-5 are
 * unused (out_g 6), and gateway 2 leads to field 120 in 4 triangles with
 * no scene and no battle. So stretch 4 routes to gateway 2 with stretch 3's
 * limits, battle groups and single-source mesh fallback, pins field 120 and
 * keeps a snapshot there for the next stretch.
 */
export const S4_BOOT = S3_SNAPSHOT;
export const S4_GATEWAY = 2;
/** Where gateway 2 of field 119 leads: field 120, measured in Tier 2 (PR #306, 75354a2: out_g 1, map_cur 120). */
export const S4_END_FIELD = 120;
export const S4_SNAPSHOT = 'touch-s4-end';
export const S4_SEGMENT = 'touch-4-f119-gw2';

export function stretch4() {
  return {
    $schema: '../../schema/scenario.schema.json',
    name: S4_SEGMENT,
    description: `#120 stretch 4, generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S3_END_FIELD}, wait 30 frames, then route to gateway ${S4_GATEWAY} over the walkmesh with drag directions, at most ${S3_ROUTE.timeout} frames, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm, BATTLE_PANEL_ACTIONS, one every 30 frames in turn), with meshFallback; then wait ${S3_SETTLE} frames. Metrics out_g, remain, battles, mfail.`,
    steps: [
      { wait: { frames: 30 } },
      {
        route: {
          to: { gateway: S4_GATEWAY },
          ...S3_ROUTE,
          battle: S3_BATTLE.map((b) => [b]),
          meshFallback: true,
          report: { outcome: 'out_g', remain: 'remain', battles: 'battles', mfail: 'mfail' },
        },
      },
      { wait: { frames: S3_SETTLE } },
    ],
  };
}

export function playthrough4Scenario(segment) {
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: 'touch-s4-f119-gw2',
    description: `#120 stretch 4, played with touch-layer actions only: boots from ${S4_BOOT} (field ${S3_END_FIELD}, kept by touch-s3-md1-2-gw1) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). End checks: field mode, the field ID is ${S4_END_FIELD} (0x${S4_END_FIELD.toString(16)}, where gateway ${S4_GATEWAY} leads; at_end), Cloud's HP is above 0, and a rerun matches (match). Keeps snapshot ${S4_SNAPSHOT} for the next stretch. Metrics: out_g (route outcome: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path), remain (triangles left to the goal), battles (entered during drives), mfail (why the first re-plan read after a drive failed, as touch-s3-md1-2-gw1; 0 none), map_cur (the field ID at the end, raw), at_end and match (1 holds, 0 not). Only those numbers leave.`,
    boot: { from: S4_BOOT },
    memory: {
      game_state: MEMORY.game_state,
      map_cur: { ...MEMORY.map_cur, description: MEMORY.map_cur.description.replace('md1_1 0x75', `md1_1 0x75, md1_2 0x76, field ${S3_END_FIELD} (gateway 1 of md1_2), field ${S4_END_FIELD} (gateway ${S4_GATEWAY} of field ${S3_END_FIELD})`) },
      hp0: MEMORY.hp0,
    },
    input: [{ segment: segment.name }],
    assert: [
      { expect: { mem: 'game_state', equals: 1 } },
      { expect: { mem: 'map_cur', equals: S4_END_FIELD }, metric: 'at_end' },
      { expect: { mem: 'hp0', in: [1, 9999] } },
      { sameState: 'rerun', metric: 'match' },
    ],
    snapshot: S4_SNAPSHOT,
    metrics: ['out_g', 'remain', 'battles', 'mfail', 'map_cur', 'at_end', 'match'],
  };
}

/**
 * Stretch 5, fresh budget (owner, 2026-12-10), attempt 1. The first budget
 * (PR #307; notes "Stretch 5 stops") found one barrier in field 120: the
 * routes to gateway 1 and to models 2, 4 and 5 all stop 17 triangles along
 * their free paths, next to model 3, with no solid contact and no window.
 * Gateway 1 is the only way on, and no path to it respects the 8 locked
 * triangles. The owner's plan starts from facts. So these probes act at
 * the barrier itself:
 * - touch-s5i-<dir>: route to gateway 1 with the diagnostic limits (the
 *   stall), face one of the 8 drag directions (a drag held
 *   S5I_FACE frames) and tap Interact, wait, then route to gateway 1 again
 *   with scene driving. The second route's locked / path say whether that
 *   Interact opened the lock; its scenes whether a window opened.
 * - touch-s5i-m3: the same stall, then a talk route to model 3 from the
 *   barrier side (attempt 2 reached model 3 from the start, with no window),
 *   then gateway 1.
 * - touch-s5i-m6: model 6 was 2 triangles short at 6000 frames; a route to
 *   it with S5I_LONG frames and a talk phase, then gateway 1.
 */
export const S5_BOOT = S4_SNAPSHOT;
export const S5_GATEWAY = 1;
/** Stretch 5's first budget: the diagnostic route limit (attempt 3) and the talk phase (attempt 2). */
export const S5_DIAG_TIMEOUT = 6000;
export const S5_TALK = 600;
export const S5I_FACE = 8;
export const S5I_LONG = 12000;
export const S5I_AFTER = 3000;
export const S5I_METRICS = Object.freeze(['out_a', 'remain_a', 'scenes', 'out_g', 'path', 'locked', 'remain', 'map_cur']);
export const S5I_M3_METRICS = Object.freeze(['out_a', 'out_t', 'talk', 'out_g', 'path', 'locked', 'remain', 'map_cur']);
export const S5I_M6_METRICS = Object.freeze(['out_t', 'talk', 'talked', 'out_g', 'path', 'locked', 'remain', 'map_cur']);
export const S5I_PROBES = Object.freeze([...DRAG_DIRECTIONS.map((dir) => ({ dir })), { model: 3 }, { model: 6 }]);
const s5iTag = (p) => (p.dir !== undefined ? p.dir : `m${p.model}`);
const s5iCommon = () => ({ ...S3_ROUTE, battle: S3_BATTLE.map((b) => [b]), meshFallback: true });
const s5iGateway = () => ({ route: { to: { gateway: S5_GATEWAY }, ...s5iCommon(), timeout: S5I_AFTER, report: { outcome: 'out_g', path: 'path', locked: 'locked', remain: 'remain' } } });
const s5iStall = (report = { outcome: 'out_a', remain: 'remain_a' }) => ({ route: { to: { gateway: S5_GATEWAY }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, report } });

export function stretch5Interact(p) {
  const tag = s5iTag(p);
  let steps;
  let what;
  if (p.dir !== undefined) {
    const after = s5iGateway();
    after.route.report.scenes = 'scenes';
    steps = [
      { wait: { frames: 30 } },
      s5iStall(),
      { buttons: dragButtons(p.dir), frames: S5I_FACE },
      { buttons: [fieldButton('interact')], frames: 4 },
      { wait: { frames: 60 } },
      after,
    ];
    what = `route to gateway ${S5_GATEWAY} (at most ${S5_DIAG_TIMEOUT} frames: the barrier stall), drag ${p.dir} for ${S5I_FACE} frames (field-drag.js) and tap Interact (FIELD_ACTIONS), wait 60 frames, then route to gateway ${S5_GATEWAY} again (at most ${S5I_AFTER} frames)`;
  } else if (p.model === 3) {
    steps = [
      { wait: { frames: 30 } },
      s5iStall({ outcome: 'out_a' }),
      { route: { to: { model: 3 }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, talk: S5_TALK, report: { outcome: 'out_t', talk: 'talk' } } },
      s5iGateway(),
    ];
    what = `route to gateway ${S5_GATEWAY} (at most ${S5_DIAG_TIMEOUT} frames: the barrier stall), route to model 3 from there with a ${S5_TALK}-frame talk phase (Interact), then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames)`;
  } else {
    steps = [
      { wait: { frames: 30 } },
      { route: { to: { model: p.model }, ...s5iCommon(), timeout: S5I_LONG, talk: S5_TALK, report: { outcome: 'out_t', talk: 'talk', talked: 'talked' } } },
      s5iGateway(),
    ];
    what = `route to model ${p.model} (at most ${S5I_LONG} frames) with a ${S5_TALK}-frame talk phase (Interact), then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames)`;
  }
  steps.push({ wait: { frames: S3_SETTLE } });
  return {
    $schema: '../../schema/scenario.schema.json',
    name: `touch-5i-${tag}`,
    description: `#120 stretch 5 probe (fresh budget, attempt 1), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD}, wait 30 frames, ${what}; every route over the walkmesh with drag directions, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm), with meshFallback; then wait ${S3_SETTLE} frames.`,
    steps,
  };
}

export function stretch5InteractScenario(segment, p) {
  const tag = s5iTag(p);
  const talk = p.model !== undefined;
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: `touch-s5i-${tag}`,
    description: `#120 stretch 5, fresh budget, attempt 1 (a probe, may fail by design): boots from ${S5_BOOT} (field ${S4_END_FIELD}, kept by touch-s4-f119-gw2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Passes when the game is in field mode in another field at the end. Metrics: ${talk ? (p.model === 3 ? 'out_a (the stall route\'s outcome), out_t (the talk route\'s outcome), talk (frames until a window opened in the talk phase, 0 none)' : 'out_t (the talk route\'s outcome), talk (frames until a window opened in the talk phase, 0 none), talked (frames until every window closed again, 0 not)') : 'out_a and remain_a (the stall route\'s outcome and triangles left), scenes (scene drives on the second gateway route: a window opened)'}, out_g (the last gateway route\'s outcome), path (triangles to gateway ${S5_GATEWAY} respecting locked accesses when it started, 0 none), locked (triangles blocked then), remain (triangles left at its end) and map_cur (the field ID at the end, raw). Outcomes: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path. Only those numbers leave.`,
    boot: { from: S5_BOOT },
    memory: {
      game_state: MEMORY.game_state,
      map_cur: { ...MEMORY.map_cur, description: MEMORY.map_cur.description.replace('md1_1 0x75', `md1_1 0x75, md1_2 0x76, field ${S3_END_FIELD} (gateway 1 of md1_2), field ${S4_END_FIELD} (gateway ${S4_GATEWAY} of field ${S3_END_FIELD})`) },
    },
    input: [{ segment: segment.name }],
    assert: [
      { expect: { mem: 'game_state', equals: 1 } },
      { expect: { mem: 'map_cur', differs: S4_END_FIELD } },
    ],
    metrics: [...(!talk ? S5I_METRICS : p.model === 3 ? S5I_M3_METRICS : S5I_M6_METRICS)],
  };
}

/**
 * Stretch 5, fresh budget, attempt 2: the owner's walkthrough hint (#120,
 * 2026-12-10; a source claim): Barret's opening talk, then Interact with
 * Biggs on the right side of the first door, then Jessie at the second
 * door's keypad, then the elevator's panel. Attempt 1 found the route to
 * model 6 (on this side of the barrier) always times out 2 triangles
 * short, and route.js runs its talk phase only after reached or stuck, so
 * model 6 was never talked to. Hypothesis: model 6 is Biggs. Each probe
 * routes to model 6 (ending next to it), then walks one drag direction with
 * Interact taps (S5H_TAPS times: drag S5H_STEP frames, then drag + Interact
 * 4 frames), then routes to gateway 1 with scene driving.
 */
export const S5H_STEP = 6;
export const S5H_TAPS = 8;
export const S5H_METRICS = Object.freeze(['out_t', 'remain_t', 'scenes', 'wmask', 'out_g', 'path', 'locked', 'map_cur']);

export function stretch5Hint(dir) {
  const drag = dragButtons(dir);
  const taps = [];
  for (let i = 0; i < S5H_TAPS; i++) taps.push({ buttons: drag, frames: S5H_STEP }, { buttons: [...drag, fieldButton('interact')], frames: 4 });
  const after = s5iGateway();
  after.route.report = { outcome: 'out_g', path: 'path', locked: 'locked', scenes: 'scenes', wmask: 'wmask' };
  return {
    $schema: '../../schema/scenario.schema.json',
    name: `touch-5h-${dir}`,
    description: `#120 stretch 5 probe (fresh budget, attempt 2, the owner's walkthrough hint), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD}, wait 30 frames, route to model 6 (at most ${S5_DIAG_TIMEOUT} frames), then drag ${dir} (field-drag.js) ${S5H_TAPS} times for ${S5H_STEP} frames, each followed by 4 frames of the drag with an Interact tap (FIELD_ACTIONS); wait 60 frames; then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames). Every route over the walkmesh with drag directions, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm), with meshFallback; then wait ${S3_SETTLE} frames.`,
    steps: [
      { wait: { frames: 30 } },
      { route: { to: { model: 6 }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, report: { outcome: 'out_t', remain: 'remain_t' } } },
      ...taps,
      { wait: { frames: 60 } },
      after,
      { wait: { frames: S3_SETTLE } },
    ],
  };
}

export function stretch5HintScenario(segment, dir) {
  const sc = stretch5InteractScenario(segment, { dir });
  return {
    ...sc,
    name: `touch-s5h-${dir}`,
    description: `#120 stretch 5, fresh budget, attempt 2 (a probe, may fail by design; the owner's hint that Biggs opens the first door): boots from ${S5_BOOT} (field ${S4_END_FIELD}, kept by touch-s4-f119-gw2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Passes when the game is in field mode in another field at the end. Metrics: out_t and remain_t (the route to model 6: outcome, triangles left), scenes and wmask (scene drives on the gateway route, and the windows seen open, bit i for window i: a talk that the Interact taps started), out_g (the gateway route's outcome), path (triangles to gateway ${S5_GATEWAY} respecting locked accesses when it started, 0 none), locked (triangles blocked then) and map_cur (the field ID at the end, raw). Outcomes: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path. Only those numbers leave.`,
    metrics: [...S5H_METRICS],
  };
}

/**
 * Stretch 5, fresh budget, attempt 3 (the budget's last): the owner's order.
 * Attempt 2 (0580d46, tier2 check 149193491638) gave identical results in
 * all 8 directions: no window from the taps next to model 6, and the gateway
 * route's 3 scene drives (windows 0 and 1) came only after them. Every route
 * to gateway 1 passes those scenes on the way in, so the hypothesis is that
 * they are Barret's opening talk (hint step 1), and Biggs (model 6, step 2)
 * only opens the door after it. So each probe first routes to gateway 1 (the
 * scenes, then the barrier stall), then to model 6, then walks one drag
 * direction with Interact taps, then routes to gateway 1 again.
 */
export const S5B_METRICS = Object.freeze(['scenes_a', 'remain_t', 'scenes', 'wmask', 'path', 'locked', 'remain', 'map_cur']);

export function stretch5Barret(dir) {
  const hint = stretch5Hint(dir);
  const steps = hint.steps.map((x) => structuredClone(x));
  steps[1].route.report = { remain: 'remain_t' };
  const last = steps.findLastIndex((x) => x.route);
  steps[last].route.report = { path: 'path', locked: 'locked', remain: 'remain', scenes: 'scenes', wmask: 'wmask' };
  steps.splice(1, 0, s5iStall({ scenes: 'scenes_a' }));
  return {
    $schema: '../../schema/scenario.schema.json',
    name: `touch-5b-${dir}`,
    description: `#120 stretch 5 probe (fresh budget, attempt 3, the owner's walkthrough order), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD}, wait 30 frames, route to gateway ${S5_GATEWAY} (at most ${S5_DIAG_TIMEOUT} frames: the scenes on the way, then the barrier stall), route to model 6 (at most ${S5_DIAG_TIMEOUT} frames), then drag ${dir} (field-drag.js) ${S5H_TAPS} times for ${S5H_STEP} frames, each followed by 4 frames of the drag with an Interact tap (FIELD_ACTIONS); wait 60 frames; then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames). Every route over the walkmesh with drag directions, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm), with meshFallback; then wait ${S3_SETTLE} frames.`,
    steps,
  };
}

export function stretch5BarretScenario(segment, dir) {
  const sc = stretch5InteractScenario(segment, { dir });
  return {
    ...sc,
    name: `touch-s5b-${dir}`,
    description: `#120 stretch 5, fresh budget, attempt 3 (a probe, may fail by design; the owner's hint: Barret's talk, then Biggs opens the first door): boots from ${S5_BOOT} (field ${S4_END_FIELD}, kept by touch-s4-f119-gw2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Passes when the game is in field mode in another field at the end. Metrics: scenes_a (scene drives on the first route to gateway ${S5_GATEWAY}), remain_t (triangles left on the route to model 6), scenes and wmask (scene drives on the last gateway route, and the windows seen open then, bit i for window i: a talk the taps started), path (triangles to gateway ${S5_GATEWAY} respecting locked accesses when the last route started, 0 none), locked (triangles blocked then), remain (triangles left at its end) and map_cur (the field ID at the end, raw). Only those numbers leave.`,
    metrics: [...S5B_METRICS],
  };
}

/**
 * Stretch 5, second fresh budget (owner, 2026-12-11), attempt 1. The first
 * fresh budget's attempt 3 (c5c8bef) found that, after Barret's scenes, a
 * left drag with Interact taps next to model 6 (Biggs) starts a talk, and the
 * next route to gateway 1 then stalls 15 triangles short instead of 21: past
 * the first door. The owner's hint puts Jessie at the keypad left of the
 * second door, and the elevator panel (Confirm) north of it. Every probe
 * first replays touch-5b-left (S5J_PREFIX: deterministic, so it ends at the
 * same stall), then:
 * - touch-s5j-<dir>: walks one drag direction with Interact taps at that
 *   stall, then routes to gateway 1 again, then walks up-left with Interact
 *   taps (the elevator panel, hint step 5, should the route end there).
 *   remain_a / near_a (the prefix's last route: triangles left, the nearest
 *   model at its last stall) name the model at the second door.
 * - touch-s5j-m<k>: a talk route to model k (one not yet talked to after the
 *   first door opened), then gateway 1.
 */
export const S5J_MODELS = Object.freeze([2, 4, 5, 7, 8]);
export const S5J_PANEL = 'up-left';
export const S5J_METRICS = Object.freeze(['remain_a', 'near_a', 'scenes', 'wmask', 'path', 'locked', 'remain', 'map_cur']);
export const S5J_M_METRICS = Object.freeze(['out_t', 'remain_t', 'talk', 'scenes', 'path', 'locked', 'remain', 'map_cur']);
export const S5J_PROBES = Object.freeze([...DRAG_DIRECTIONS.map((dir) => ({ dir })), ...S5J_MODELS.map((model) => ({ model }))]);
const s5jTag = (p) => (p.dir !== undefined ? p.dir : `m${p.model}`);
const s5jTaps = (dir) => {
  const drag = dragButtons(dir);
  const taps = [];
  for (let i = 0; i < S5H_TAPS; i++) taps.push({ buttons: drag, frames: S5H_STEP }, { buttons: [...drag, fieldButton('interact')], frames: 4 });
  return taps;
};

/** touch-5b-left's steps without its settle wait, every route report removed (the last route's set by `lastReport`). */
export function s5jPrefix(lastReport) {
  const steps = stretch5Barret('left').steps.slice(0, -1).map((x) => structuredClone(x));
  for (const x of steps) if (x.route) delete x.route.report;
  if (lastReport) steps[steps.findLastIndex((x) => x.route)].route.report = lastReport;
  return steps;
}

export function stretch5Jessie(p) {
  const tag = s5jTag(p);
  let steps;
  let what;
  if (p.dir !== undefined) {
    const after = s5iGateway();
    after.route.report = { scenes: 'scenes', wmask: 'wmask', path: 'path', locked: 'locked', remain: 'remain' };
    steps = [...s5jPrefix({ remain: 'remain_a', near: 'near_a' }), ...s5jTaps(p.dir), { wait: { frames: 60 } }, after, ...s5jTaps(S5J_PANEL), { wait: { frames: 60 } }];
    what = `then drag ${p.dir} ${S5H_TAPS} times for ${S5H_STEP} frames, each followed by 4 frames of the drag with an Interact tap; wait 60 frames; route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames); then the same taps dragging ${S5J_PANEL} (the elevator panel) and wait 60 frames`;
  } else {
    const after = s5iGateway();
    after.route.report = { scenes: 'scenes', path: 'path', locked: 'locked', remain: 'remain' };
    steps = [...s5jPrefix(), { route: { to: { model: p.model }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, talk: S5_TALK, report: { outcome: 'out_t', remain: 'remain_t', talk: 'talk' } } }, after];
    what = `then route to model ${p.model} (at most ${S5_DIAG_TIMEOUT} frames) with a ${S5_TALK}-frame talk phase (Interact), then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames)`;
  }
  steps.push({ wait: { frames: S3_SETTLE } });
  return {
    $schema: '../../schema/scenario.schema.json',
    name: `touch-5j-${tag}`,
    description: `#120 stretch 5 probe (second fresh budget, attempt 1: the second door), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD}, touch-5b-left's steps (Barret's scenes, Biggs's talk by a left drag with Interact taps, then the route to gateway ${S5_GATEWAY} that stalls past the first door), ${what}. Every route over the walkmesh with drag directions, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm), with meshFallback; then wait ${S3_SETTLE} frames.`,
    steps,
  };
}

export function stretch5JessieScenario(segment, p) {
  const tag = s5jTag(p);
  const sc = stretch5InteractScenario(segment, { dir: 'left' });
  const m = p.model !== undefined;
  return {
    ...sc,
    name: `touch-s5j-${tag}`,
    description: `#120 stretch 5, second fresh budget, attempt 1 (a probe, may fail by design; the owner's hint: Jessie at the second door's keypad, then the elevator panel): boots from ${S5_BOOT} (field ${S4_END_FIELD}, kept by touch-s4-f119-gw2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Passes when the game is in field mode in another field at the end. Metrics: ${m ? 'out_t, remain_t and talk (the route to the model: outcome, triangles left, frames until a window opened in its talk phase, 0 none)' : 'remain_a and near_a (the route past the first door: triangles left to gateway ' + S5_GATEWAY + ', and the nearest model at its last stall, index + 1, 0 none), wmask (windows seen open on the last gateway route, bit i for window i)'}, scenes (scene drives on the last gateway route), path (triangles to gateway ${S5_GATEWAY} respecting locked accesses when it started, 0 none), locked (triangles blocked then), remain (triangles left at its end) and map_cur (the field ID at the end, raw). Outcomes: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path. Only those numbers leave.`,
    metrics: [...(m ? S5J_M_METRICS : S5J_METRICS)],
  };
}

/**
 * Stretch 5, second fresh budget, attempt 2. Attempt 1 (76b3307) found that
 * Biggs's talk opens 4 of the 8 locked triangles, that no model stands at the
 * second stall, and that model 4's route ends 5 triangles short; 7 probes hit
 * the shard deadline because each replayed the ~15000-frame prefix. So
 * touch-s5-biggs plays that prefix once and keeps a snapshot (a passing
 * link: field 120, field mode, HP, rerun match), and the probes boot from it:
 * talk routes to models 5, 7 and 8 (untested), and the Biggs pattern at
 * model 4 (route there, then a drag with Interact taps) in three directions.
 */
export const S5_BIGGS_SNAPSHOT = 'touch-s5-door1';
export const S5K_MODELS = Object.freeze([5, 7, 8]);
export const S5K_M4_DIRS = Object.freeze(['left', 'up-left', 'up']);
export const S5K_SWEEP_METRICS = Object.freeze(['out_t', 'remain_t', 'scenes', 'wmask', 'path', 'locked', 'remain', 'map_cur']);
export const S5K_PROBES = Object.freeze([...S5K_MODELS.map((model) => ({ model })), ...S5K_M4_DIRS.map((dir) => ({ model: 4, dir }))]);
/**
 * Attempt 3 (the second budget's last). Attempt 2 (dc05daf): touch-s5-biggs
 * passes; model 7 talks (talk 3) but opens nothing; models 4 and 5 both end
 * 5 triangles short (timeout), and the Biggs pattern at model 4 (left, up-left,
 * up) opens nothing. Model 5 was never given the pattern. So: the pattern at
 * model 5 in every drag direction, and at model 4 in the two right-side
 * directions not yet tried. Ten probes, to stay inside the chain shard's
 * deadline.
 */
export const S5L_PROBES = Object.freeze([...DRAG_DIRECTIONS.map((dir) => ({ model: 5, dir })), { model: 4, dir: 'right' }, { model: 4, dir: 'down-right' }]);
const s5kTag = (p) => (p.dir !== undefined ? `m${p.model}-${p.dir}` : `m${p.model}`);
const S5_ATTEMPT = 3;

export function stretch5Biggs() {
  return {
    $schema: '../../schema/scenario.schema.json',
    name: 'touch-5-biggs',
    description: `#120 stretch 5, generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD}, touch-5b-left's steps (wait 30 frames; route to gateway ${S5_GATEWAY} through Barret's scenes to the first door; route to model 6, Biggs; drag left ${S5H_TAPS} times for ${S5H_STEP} frames, each followed by 4 frames of the drag with an Interact tap, which starts Biggs's talk; wait 60 frames; route to gateway ${S5_GATEWAY}, which drives that talk and ends past the first door), then wait ${S3_SETTLE} frames. Every route over the walkmesh with drag directions, driving scenes and battles, with meshFallback.`,
    steps: [...s5jPrefix({ remain: 'remain' }), { wait: { frames: S3_SETTLE } }],
  };
}

export function stretch5BiggsScenario(segment) {
  const sc = playthrough4Scenario(segment);
  return {
    ...sc,
    name: 'touch-s5-biggs',
    description: `#120 stretch 5, a link of the chain played with touch-layer actions only: boots from ${S5_BOOT} (field ${S4_END_FIELD}, kept by touch-s4-f119-gw2) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files): Barret's scenes, then Biggs opens the first door. End checks: field mode, still field ${S4_END_FIELD} (at_end), Cloud's HP is above 0, and a rerun matches (match). Keeps snapshot ${S5_BIGGS_SNAPSHOT} for the probes at the second door. Metrics: remain (triangles left to gateway ${S5_GATEWAY} at the end of the last route), map_cur (the field ID at the end, raw), at_end and match (1 holds, 0 not). Only those numbers leave.`,
    boot: { from: S5_BOOT },
    snapshot: S5_BIGGS_SNAPSHOT,
    metrics: ['remain', 'map_cur', 'at_end', 'match'],
  };
}

export function stretch5Second(p) {
  const tag = s5kTag(p);
  const after = s5iGateway();
  let steps;
  let what;
  if (p.dir === undefined) {
    after.route.report = { scenes: 'scenes', path: 'path', locked: 'locked', remain: 'remain' };
    steps = [{ wait: { frames: 30 } }, { route: { to: { model: p.model }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, talk: S5_TALK, report: { outcome: 'out_t', remain: 'remain_t', talk: 'talk' } } }, after];
    what = `route to model ${p.model} (at most ${S5_DIAG_TIMEOUT} frames) with a ${S5_TALK}-frame talk phase (Interact)`;
  } else {
    after.route.report = { scenes: 'scenes', wmask: 'wmask', path: 'path', locked: 'locked', remain: 'remain' };
    steps = [{ wait: { frames: 30 } }, { route: { to: { model: p.model }, ...s5iCommon(), timeout: S5_DIAG_TIMEOUT, report: { outcome: 'out_t', remain: 'remain_t' } } }, ...s5jTaps(p.dir), { wait: { frames: 60 } }, after];
    what = `route to model ${p.model} (at most ${S5_DIAG_TIMEOUT} frames), then drag ${p.dir} ${S5H_TAPS} times for ${S5H_STEP} frames, each followed by 4 frames of the drag with an Interact tap; wait 60 frames`;
  }
  steps.push({ wait: { frames: S3_SETTLE } });
  return {
    $schema: '../../schema/scenario.schema.json',
    name: `touch-5k-${tag}`,
    description: `#120 stretch 5 probe (second fresh budget, attempt ${S5_ATTEMPT}: the second door), generated by runner/test/unit/playthrough-scenarios.js from the touch layer: in field ${S4_END_FIELD} past the first door, wait 30 frames, ${what}, then route to gateway ${S5_GATEWAY} (at most ${S5I_AFTER} frames). Every route over the walkmesh with drag directions, driving scenes (Interact through every waiting message window) and battles (the battle panel's select, then Confirm), with meshFallback; then wait ${S3_SETTLE} frames.`,
    steps,
  };
}

export function stretch5SecondScenario(segment, p) {
  const sc = stretch5JessieScenario(segment, { model: p.model });
  const sweep = p.dir !== undefined;
  return {
    ...sc,
    name: `touch-s5k-${s5kTag(p)}`,
    description: `#120 stretch 5, second fresh budget, attempt ${S5_ATTEMPT} (a probe, may fail by design): boots from ${S5_BIGGS_SNAPSHOT} (field ${S4_END_FIELD} past the first door, kept by touch-s5-biggs) and plays the generated segment ${segment.name} (runner/test/unit/playthrough-scenarios.js; a Tier 1 test checks the files). Passes when the game is in field mode in another field at the end. Metrics: out_t and remain_t (the route to model ${p.model}: outcome, triangles left)${sweep ? ', wmask (windows seen open on the gateway route, bit i for window i: a talk the taps started)' : ', talk (frames until a window opened in its talk phase, 0 none)'}, scenes (scene drives on the gateway route), path (triangles to gateway ${S5_GATEWAY} respecting locked accesses when it started, 0 none), locked (triangles blocked then), remain (triangles left at its end) and map_cur (the field ID at the end, raw). Outcomes: 1 reached, 2 stuck, 3 timeout, 4 left field mode, 5 no walkmesh, 6 no goal, 7 no path. Only those numbers leave.`,
    boot: { from: S5_BIGGS_SNAPSHOT },
    metrics: [...(sweep ? S5K_SWEEP_METRICS : S5J_M_METRICS)],
  };
}

/** [{ file, data }] for every generated file. */
export function playthroughFiles() {
  if (DIAGNOSTIC) {
    const segments = STRETCHES.map((f, i) => (i === 0 ? withoutMetrics(f()) : f()));
    return [
      ...segments.map((s) => ({ file: path.join(SEGMENT_DIR, `${s.name}.json`), data: s })),
      { file: path.join(SCENARIO_DIR, 'touch-playthrough.json'), data: diagnosticScenario(segments) },
    ];
  }
  const segments = STRETCHES.map((f) => f());
  const s2 = stretch2();
  return [
    ...segments.map((s) => ({ file: path.join(SEGMENT_DIR, `${s.name}.json`), data: s })),
    { file: path.join(SCENARIO_DIR, 'touch-playthrough.json'), data: playthroughScenario(segments) },
    { file: path.join(SEGMENT_DIR, `${s2.name}.json`), data: s2 },
    { file: path.join(SCENARIO_DIR, 'touch-s2-md1-2.json'), data: playthrough2Scenario(s2) },
    ...(() => {
      const s3 = stretch3();
      return [
        { file: path.join(SEGMENT_DIR, `${s3.name}.json`), data: s3 },
        { file: path.join(SCENARIO_DIR, 'touch-s3-md1-2-gw1.json'), data: playthrough3Scenario(s3) },
      ];
    })(),
    ...(() => {
      const s4 = stretch4();
      return [
        { file: path.join(SEGMENT_DIR, `${s4.name}.json`), data: s4 },
        { file: path.join(SCENARIO_DIR, 'touch-s4-f119-gw2.json'), data: playthrough4Scenario(s4) },
      ];
    })(),
    ...(() => {
      const seg = stretch5Biggs();
      return [
        { file: path.join(SEGMENT_DIR, `${seg.name}.json`), data: seg },
        { file: path.join(SCENARIO_DIR, 'touch-s5-biggs.json'), data: stretch5BiggsScenario(seg) },
      ];
    })(),
    ...S5L_PROBES.flatMap((p) => {
      const seg = stretch5Second(p);
      const sc = stretch5SecondScenario(seg, p);
      return [
        { file: path.join(SEGMENT_DIR, `${seg.name}.json`), data: seg },
        { file: path.join(SCENARIO_DIR, `${sc.name}.json`), data: sc },
      ];
    }),
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const { file, data } of playthroughFiles()) writeFileSync(file, serialise(data));
}
