// The stateful conformance fixtures (#360): cases for the parts of semantic/
// that keep state between calls or depend on the frame a caller asks on.
//   plan-executor  planner.js planCursorMove + createPlanExecutor().step()
//   naming-plan    controls.js namingPressAt
//   tap-gates      equipTapAllowed, equipV2TapAllowed, materiaTapAllowed
// Each scenario is written out at three poll rates (a step every 1, 4 and 15
// frames, as in runner/test/unit/semantic-poll-rate.test.js). Every input is
// synthetic: the cursor reads come from the small made-up "game" model below,
// and the gate states are values picked here. Nothing comes from the game.
// The expected outputs are what today's JS returns
// (runner/test/conformance/replay-stateful.js).
//
// Written by tools/conformance/generate.js, to
// runner/test/conformance/stateful/<group>.json; the format is described in
// runner/test/conformance/README.md.
// Original project code, GPL-2.0-or-later.

import { PLAN_PAD, createPlanExecutor, planCursorMove } from '../../semantic/planner.js';
import { EQUIP_SETTLE_FRAMES } from '../../semantic/equip-screen.js';
import { MATERIA_SETTLE_FRAMES } from '../../semantic/materia-screen.js';
import { replayStatefulCase } from '../../runner/test/conformance/replay-stateful.js';

/** The poll rates every stepped scenario is written at: a step every N frames. */
export const POLL_RATES = Object.freeze([1, 4, 15]);

const BUTTON_OF = new Map(Object.entries(PLAN_PAD).map(([button, mask]) => [mask, button]));
const DIR = { up: -1, down: 1, left: -1, right: 1 };

// --- plan executor ---

/**
 * Step an executor every `every` frames from frame `start` against a made-up
 * game, and return the fixture steps [{ frame, cursor }].
 *
 * The game: the mask a step returns is held from the next frame on. On the
 * first frame a new non-zero mask is held, a press starts; `lag` frames
 * after that frame began (lag 1: on that same frame) the row becomes
 * move(row, button). A button held longer does not repeat. Options:
 *   row0      the row at the start (default: the plan's `from`)
 *   move      (row, button) => row; default one row that way, no wrap
 *   readable  ({ frame, zeros }) => false when the read fails on that step.
 *             `zeros` counts the steps in a row, just before this one, that
 *             returned mask 0 (0 while a button is held; 1 on the first
 *             step after a release)
 *   drift     { zeros, to }: once `zeros` steps in a row have returned mask
 *             0, the row jumps to `to` by itself
 *   after     steps to go on for after the executor stops (default 2)
 */
function drive(planArgs, every, { start = 1, lag = 1, row0, move, readable, drift, after = 2, end = 2000 } = {}) {
  const plan = planCursorMove(planArgs);
  const run = createPlanExecutor(plan);
  const step1 = move ?? ((row, button) => Math.min(plan.rows - 1, Math.max(0, row + DIR[button])));
  let row = row0 ?? plan.from;
  let held = 0; // the mask held on this frame
  let next = 0; // the mask the last step returned
  let pending = null;
  let zeros = 0;
  let left = null;
  const steps = [];
  for (let f = start; f <= start + end; f++) {
    const before = held;
    held = next;
    if (held !== 0 && held !== before) pending = { at: f + lag - 1, button: BUTTON_OF.get(held) };
    if (pending && f >= pending.at) {
      row = step1(row, pending.button);
      pending = null;
    }
    if ((f - start) % every !== 0) continue;
    if (drift && zeros === drift.zeros) row = drift.to;
    const cursor = !readable || readable({ frame: f, zeros }) ? row : null;
    const r = run.step(f, cursor);
    steps.push({ frame: f, cursor });
    next = r.mask;
    zeros = r.mask === 0 ? zeros + 1 : 0;
    if (r.state !== 'running') {
      left = left === null ? after : left - 1;
      if (left === 0) return steps;
    }
  }
  throw new Error(`the executor was still running after ${end} frames`);
}

const wrapMove = (rows) => (row, button) => (row + DIR[button] + rows) % rows;
const fromTable = (table) => (row, button) => table[`${row}${button}`] ?? row;

/** Executor scenarios: [id, planArgs, game options, what it shows]. */
const EXECUTOR_SCENARIOS = [
  ['done', { from: 0, to: 3, rows: 8 }, {}, 'three presses, the cursor moves on the frame each press starts'],
  ['done-late', { from: 0, to: 2, rows: 8 }, { lag: 20 }, 'the cursor moves 20 frames after each press starts, while the executor settles'],
  ['done-wraps', { from: 1, to: 6, rows: 8, wraps: true }, { move: wrapMove(8) }, 'a wrapping list: the shorter way round (Up three times, through row 0 to row 7)'],
  ['done-horizontal', { from: 3, to: 0, rows: 4, axis: 'horizontal' }, {}, 'Left three times'],
  ['done-gap-0', { from: 0, to: 3, rows: 4, timing: { hold: 2, settle: 10, gap: 0 } }, {}, 'gap 0: the next press starts on the step that sees the cursor arrive'],
  ['done-own-timing', { from: 2, to: 0, rows: 3, timing: { hold: 6, settle: 12, gap: 20 } }, { start: 5000 }, 'another timing, and a frame clock that starts at 5000'],
  ['done-empty', { from: 2, to: 2, rows: 4 }, {}, 'already there: no steps, done on the first read'],
  ['done-start-unread', { from: 0, to: 1, rows: 4 }, { readable: ({ frame }) => frame >= 21 }, 'unread for the first 20 frames (fewer than settle), then it reads and runs'],
  ['done-gap-unread', { from: 0, to: 2, rows: 4, timing: { hold: 2, settle: 5, gap: 10 } }, { readable: ({ zeros }) => zeros < 2 }, 'unread all through each gap (longer than settle): not counted'],
  ['done-skips', { from: 0, to: 5, rows: 6, skips: true }, { move: fromTable({ '0down': 2, '2down': 3, '3down': 5 }) }, 'skips: the game jumps rows 1 and 4; the presses they covered are dropped'],
  ['failed-start', { from: 0, to: 3, rows: 8 }, { row0: 5 }, 'the cursor does not read `from` at the first step'],
  ['failed-unread-start', { from: 0, to: 3, rows: 8 }, { readable: () => false }, 'the cursor never reads'],
  ['failed-unread-settle', { from: 0, to: 3, rows: 8 }, { readable: ({ frame }) => frame < 6 }, 'the cursor stops reading from frame 6, while the executor settles'],
  ['failed-unread-at-bound', { from: 0, to: 3, rows: 8 }, { move: (row) => row, readable: ({ frame }) => frame < 26 }, 'the cursor stays put, then stops reading from frame 26: the settle bound passes on an unread step'],
  ['failed-stuck', { from: 0, to: 3, rows: 8 }, { move: (row) => row }, 'the cursor never moves'],
  ['failed-stuck-flicker', { from: 0, to: 3, rows: 8 }, { move: (row) => row, readable: ({ frame }) => frame % 9 !== 0 }, 'the cursor never moves and fails to read on every 9th frame: each read restarts the unread count'],
  ['failed-moved-settle', { from: 0, to: 3, rows: 8 }, { move: (row, button) => row + 2 * DIR[button] }, 'a press moves the cursor two rows (no skips)'],
  ['failed-moved-gap', { from: 0, to: 3, rows: 8 }, { drift: { zeros: 2, to: 5 } }, 'the cursor jumps to row 5 by itself in the gap after the first press'],
  ['failed-skips-past', { from: 0, to: 2, rows: 6, skips: true }, { move: fromTable({ '0down': 4 }) }, 'skips: a press lands past `to`'],
  ['failed-skips-back', { from: 2, to: 4, rows: 6, skips: true }, { move: fromTable({ '2down': 1 }) }, 'skips: a press moves the cursor the wrong way'],
];

function executorCases() {
  const cases = [];
  for (const [id, planArgs, game, note] of EXECUTOR_SCENARIOS) {
    for (const every of POLL_RATES) {
      cases.push({ id: `exec-${id}-every-${every}`, kind: 'executor', note, every, planArgs, steps: drive(planArgs, every, game) });
    }
  }
  // Frame numbers are inputs too: written by hand, not at a poll rate.
  const seq = (list) => list.map(([frame, cursor]) => ({ frame, cursor }));
  cases.push(
    { id: 'exec-failed-frame-backwards', kind: 'executor', note: 'a frame number lower than the one before', every: null, planArgs: { from: 0, to: 3, rows: 8 }, steps: seq([[10, 0], [11, 0], [12, 0], [11, 0], [13, 1], [14, 1]]) },
    { id: 'exec-done-frame-repeated', kind: 'executor', note: 'the same frame number twice is allowed', every: null, planArgs: { from: 0, to: 1, rows: 8 }, steps: seq([[10, 0], [10, 0], [12, 1], [14, 1], [14, 1], [15, 1], [15, 1]]) },
    { id: 'exec-done-uneven-steps', kind: 'executor', note: 'steps at uneven intervals', every: null, planArgs: { from: 1, to: 0, rows: 2, timing: { hold: 3, settle: 8, gap: 4 } }, steps: seq([[0, null], [3, 1], [4, 0], [9, 0], [10, 0], [40, 0]]) },
  );
  return cases;
}

// --- naming plan ---

/** A made-up action: three groups, one of two buttons. Button names only. */
const SYNTHETIC_ACTION = { sequence: [['start'], ['circle'], ['up', 'cross']], hold: 2, every: 7 };

function namingCases() {
  const cases = [];
  // Default action (NAMING_ACTIONS.useDefault): its two groups repeat every 60 frames.
  const span = { 1: 130, 4: 240, 15: 600 };
  for (const every of POLL_RATES) {
    const frames = [];
    for (let f = 0; f <= span[every]; f += every) frames.push(f);
    cases.push({ id: `naming-default-every-${every}`, kind: 'calls', module: 'controls', call: 'namingPressAt', note: 'the default action (NAMING_ACTIONS.useDefault); args: [f]', every, steps: frames.map((f) => ({ frame: f, args: [f] })) });
  }
  for (const every of POLL_RATES) {
    const frames = [];
    for (let f = 0; f <= (every === 1 ? 50 : 30 * every); f += every) frames.push(f);
    cases.push({ id: `naming-action-every-${every}`, kind: 'calls', module: 'controls', call: 'namingPressAt', note: 'a made-up action of three groups; args: [f, action]', every, steps: frames.map((f) => ({ frame: f, args: [f, SYNTHETIC_ACTION] })) });
  }
  cases.push({ id: 'naming-bad-frame', kind: 'calls', module: 'controls', call: 'namingPressAt', note: 'a frame below 0 is rejected', every: null, steps: [{ frame: null, args: [-1] }, { frame: null, args: [-30, SYNTHETIC_ACTION] }] });
  return cases;
}

// --- tap gates ---

/** The frame the made-up screen opens on, and the first frame a caller asks on. */
const GATE_OPENS = 100;
const GATE_FIRST = 91;

const WEAPONS = [{ slot: 4, number: 7, quantity: 1 }, { slot: 9, number: 12, quantity: 2 }];
const MEMBER = { weapon: 3, armor: 5, accessory: null };
const ROWS = [{ index: 0 }, { index: 1 }, { index: 2 }];
const MATERIA = [{ slot: 2, id: 40, ap: 0 }, { slot: 17, id: 51, ap: 1200 }];

const equipState = (over = {}) => ({ open: true, framesOpen: EQUIP_SETTLE_FRAMES, pristine: true, memberSlot: 0, weapons: WEAPONS, ...over });
const equipV2State = (over = {}) => ({ open: true, framesOpen: EQUIP_SETTLE_FRAMES, memberSlot: 1, member: MEMBER, cursors: { slot: 0, listRow: 0, listOffset: 0 }, rows: ROWS, slotPage: true, ...over });
const materiaState = (over = {}) => ({ open: true, framesOpen: MATERIA_SETTLE_FRAMES, memberSlot: 0, cursors: { row: 0, column: 0 }, weaponMateria: [null, null], materia: MATERIA, ...over });
const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

/** A gate asked every `every` frames while the screen opens and settles: framesOpen counts frames since it opened. */
function gateOverFrames(id, module, call, settle, stateAt, rest) {
  return POLL_RATES.map((every) => {
    const steps = [];
    const last = GATE_OPENS + settle + 2 * every;
    for (let f = GATE_FIRST; f <= last; f += every) {
      const open = f >= GATE_OPENS;
      steps.push({ frame: f, args: [stateAt(open ? { framesOpen: f - GATE_OPENS } : { open: false, framesOpen: null }), ...rest] });
    }
    return { id: `${id}-every-${every}`, kind: 'calls', module, call, note: `the screen opens on frame ${GATE_OPENS}; framesOpen is the frames since then; allowed from framesOpen ${settle}`, every, steps };
  });
}

/** One call per step, no frame: the checks and the order they are made in. */
const gateRules = (id, module, call, note, list) => ({ id, kind: 'calls', module, call, note, every: null, steps: list.map((args) => ({ frame: null, args })) });

function gateCases() {
  return [
    ...gateOverFrames('equip-tap', 'equip-screen', 'equipTapAllowed', EQUIP_SETTLE_FRAMES, equipState, [0]),
    gateRules('equip-tap-rules', 'equip-screen', 'equipTapAllowed', 'args: [state, row]; every reason, then the order of the checks', [
      [equipState(), 0],
      [null, 0],
      [equipState({ open: false }), 0],
      [equipState({ weapons: null }), 0],
      [equipState({ weapons: [] }), 0],
      [equipState(), 2],
      [equipState(), 1],
      [equipState({ memberSlot: null }), 0],
      [without(equipState(), 'memberSlot'), 0],
      [equipState({ memberSlot: 2 }), 0],
      [equipState({ pristine: false }), 0],
      [equipState({ framesOpen: EQUIP_SETTLE_FRAMES - 1 }), 0],
      [equipState({ framesOpen: null }), 0],
      // Order: each state fails one more check than the one after it.
      [{ open: false, framesOpen: 0, pristine: false, memberSlot: null, weapons: [] }, 1],
      [{ open: true, framesOpen: 0, pristine: false, memberSlot: null, weapons: [] }, 1],
      [{ open: true, framesOpen: 0, pristine: false, memberSlot: null, weapons: WEAPONS }, 1],
      [{ open: true, framesOpen: 0, pristine: false, memberSlot: null, weapons: WEAPONS }, 0],
      [{ open: true, framesOpen: 0, pristine: false, memberSlot: 0, weapons: WEAPONS }, 0],
      [{ open: true, framesOpen: 0, pristine: true, memberSlot: 0, weapons: WEAPONS }, 0],
    ]),
    ...gateOverFrames('equip-v2-tap', 'equip-screen', 'equipV2TapAllowed', EQUIP_SETTLE_FRAMES, equipV2State, [1, 2]),
    gateRules('equip-v2-tap-rules', 'equip-screen', 'equipV2TapAllowed', 'args: [state, slot, index]; every reason, then the order of the checks', [
      [equipV2State(), 0, 0],
      [equipV2State({ cursors: { slot: 2, listRow: 0, listOffset: 0 } }), 1, 1],
      [equipV2State(), 2, 2],
      [null, 0, 0],
      [equipV2State({ open: false }), 0, 0],
      [equipV2State({ memberSlot: null }), 0, 0],
      [without(equipV2State(), 'memberSlot'), 0, 0],
      [equipV2State({ member: null }), 0, 0],
      [equipV2State(), 3, 0],
      [equipV2State(), -1, 0],
      [equipV2State(), null, 0],
      [equipV2State(), 0, 3],
      [equipV2State(), 0, null],
      [equipV2State({ rows: [] }), 0, 0],
      [equipV2State({ rows: null }), 0, 0],
      [equipV2State({ slotPage: false }), 0, 0],
      [without(equipV2State(), 'slotPage'), 0, 0],
      [equipV2State({ cursors: null }), 0, 0],
      [equipV2State({ cursors: { slot: null, listRow: 0, listOffset: 0 } }), 0, 0],
      [equipV2State({ cursors: { slot: 0, listRow: 1, listOffset: 0 } }), 0, 0],
      [equipV2State({ cursors: { slot: 0, listRow: 0, listOffset: 2 } }), 0, 0],
      [equipV2State({ cursors: { slot: 0, listRow: null, listOffset: null } }), 0, 0],
      [equipV2State({ framesOpen: EQUIP_SETTLE_FRAMES - 1 }), 0, 0],
      [equipV2State({ framesOpen: null }), 0, 0],
      // Order: each call fails one more check than the one after it.
      [{ open: false, framesOpen: 0, memberSlot: null, member: null, cursors: null, rows: [], slotPage: false }, 3, 9],
      [{ open: true, framesOpen: 0, memberSlot: null, member: null, cursors: null, rows: [], slotPage: false }, 3, 9],
      [{ open: true, framesOpen: 0, memberSlot: 1, member: MEMBER, cursors: null, rows: [], slotPage: false }, 3, 9],
      [{ open: true, framesOpen: 0, memberSlot: 1, member: MEMBER, cursors: null, rows: [], slotPage: false }, 2, 9],
      [{ open: true, framesOpen: 0, memberSlot: 1, member: MEMBER, cursors: null, rows: ROWS, slotPage: false }, 2, 1],
      [{ open: true, framesOpen: 0, memberSlot: 1, member: MEMBER, cursors: null, rows: ROWS, slotPage: true }, 2, 1],
      [{ open: true, framesOpen: 0, memberSlot: 1, member: MEMBER, cursors: { slot: 1, listRow: 0, listOffset: 0 }, rows: ROWS, slotPage: true }, 2, 1],
    ]),
    ...gateOverFrames('materia-tap', 'materia-screen', 'materiaTapAllowed', MATERIA_SETTLE_FRAMES, materiaState, [1, 17]),
    gateRules('materia-tap-rules', 'materia-screen', 'materiaTapAllowed', 'args: [state, column, slot]; every reason, then the order of the checks', [
      [materiaState(), 0, 2],
      [materiaState({ cursors: { row: 0, column: 1 } }), 1, 17],
      [materiaState({ weaponMateria: [{ id: 40, ap: 0 }, null, null] }), 1, 2],
      [null, 0, 2],
      [materiaState({ open: false }), 0, 2],
      [materiaState({ memberSlot: null }), 0, 2],
      [without(materiaState(), 'memberSlot'), 0, 2],
      [materiaState(), 2, 2],
      [materiaState(), -1, 2],
      [materiaState(), null, 2],
      [materiaState(), 0, 200],
      [materiaState(), 0, -1],
      [materiaState(), 0, null],
      [materiaState(), 0, 3],
      [materiaState({ materia: [] }), 0, 2],
      [materiaState({ materia: null }), 0, 2],
      [materiaState({ weaponMateria: null }), 0, 2],
      [materiaState({ weaponMateria: [null] }), 1, 2],
      [materiaState({ weaponMateria: [] }), 0, 2],
      [materiaState({ weaponMateria: [{ id: 40, ap: 0 }, null] }), 0, 2],
      [materiaState({ cursors: null }), 0, 2],
      [materiaState({ cursors: { row: 1, column: 0 } }), 0, 2],
      [materiaState({ cursors: { row: 0, column: null } }), 0, 2],
      [materiaState({ cursors: { row: null, column: null } }), 0, 2],
      [materiaState({ framesOpen: MATERIA_SETTLE_FRAMES - 1 }), 0, 2],
      [materiaState({ framesOpen: null }), 0, 2],
      // Order: each call fails one more check than the one after it.
      [{ open: false, framesOpen: 0, memberSlot: null, cursors: null, weaponMateria: null, materia: null }, 2, 200],
      [{ open: true, framesOpen: 0, memberSlot: null, cursors: null, weaponMateria: null, materia: null }, 2, 200],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: null, materia: null }, 2, 200],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: null, materia: null }, 1, 200],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: null, materia: null }, 1, 17],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: null, materia: MATERIA }, 1, 17],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: [null, { id: 9, ap: 3 }], materia: MATERIA }, 1, 17],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: null, weaponMateria: [null, null], materia: MATERIA }, 1, 17],
      [{ open: true, framesOpen: 0, memberSlot: 0, cursors: { row: 0, column: 0 }, weaponMateria: [null, null], materia: MATERIA }, 1, 17],
    ]),
  ];
}

/** The cases, by group (one fixture file each), without expected outputs. */
export function statefulGroups() {
  return { 'plan-executor': executorCases(), 'naming-plan': namingCases(), 'tap-gates': gateCases() };
}

/**
 * A fixture file's text: plain JSON, indented like JSON.stringify(doc, null, 2)
 * down to each case's fields, with each field value, and each step, on one
 * line (a stepped case has up to a few hundred steps).
 */
export function fileText(doc) {
  const { cases, ...head } = doc;
  const lines = ['{'];
  for (const [k, v] of Object.entries(head)) lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  lines.push('  "cases": [');
  cases.forEach((c, i) => {
    const { steps, ...rest } = c;
    lines.push('    {');
    for (const [k, v] of Object.entries(rest)) lines.push(`      ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
    lines.push('      "steps": [');
    steps.forEach((s, j) => lines.push(`        ${JSON.stringify(s)}${j < steps.length - 1 ? ',' : ''}`));
    lines.push('      ]');
    lines.push(`    }${i < cases.length - 1 ? ',' : ''}`);
  });
  lines.push('  ]', '}');
  const text = `${lines.join('\n')}\n`;
  JSON.parse(text);
  return text;
}

/** Build every stateful fixture file's text, by file name (within runner/test/conformance/stateful/). */
export function buildStateful() {
  const files = {};
  for (const [group, cases] of Object.entries(statefulGroups())) {
    const out = cases.map((c) => {
      const got = replayStatefulCase(c);
      if (c.kind === 'executor') {
        const { steps, ...rest } = c;
        return { ...rest, plan: got.plan, steps: steps.map((s, i) => ({ ...s, ...got.steps[i] })) };
      }
      return { ...c, steps: c.steps.map((s, i) => ({ ...s, ...got[i] })) };
    });
    files[`${group}.json`] = fileText({ format: 1, group, generatedBy: 'tools/conformance/generate.js', cases: out });
  }
  return files;
}
