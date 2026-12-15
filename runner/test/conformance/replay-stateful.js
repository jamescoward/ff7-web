// Replay a stateful conformance case (#360, runner/test/conformance/stateful/)
// against today's JS: the plan executor stepped with given frame numbers and
// cursor reads, and pure functions called once per step (the naming plan,
// the tap gates). No memory and no backend: every input is in the case.
// Used by the generator (tools/conformance/stateful.js) to record expected
// outputs and by the unit test to check them.
// Original project code, GPL-2.0-or-later.

import * as planner from '../../../semantic/planner.js';
import * as controls from '../../../semantic/controls.js';
import * as equipScreen from '../../../semantic/equip-screen.js';
import * as materiaScreen from '../../../semantic/materia-screen.js';
import { asJson } from './replay.js';

/** The modules a "calls" case may call, by file name (without .js). */
export const STATEFUL_MODULES = Object.freeze({
  planner,
  controls,
  'equip-screen': equipScreen,
  'materia-screen': materiaScreen,
});

/** One call's outcome: { expect: <result as JSON> }, or { throws: <error name> }. */
function outcome(fn) {
  try {
    return { expect: asJson(fn()) };
  } catch (e) {
    return { throws: e?.name ?? 'Error' };
  }
}

/**
 * Run one case and return its outputs:
 * - "executor": { plan, steps }. `plan` is planCursorMove(planArgs); `steps`
 *   holds one { expect } per step, the result of step(frame, cursor) on one
 *   executor made from that plan.
 * - "calls": one { expect } or { throws } per step, from call(...args).
 */
export function replayStatefulCase(c) {
  if (c.kind === 'executor') {
    const plan = planner.planCursorMove(c.planArgs);
    const run = planner.createPlanExecutor(plan);
    return { plan: asJson(plan), steps: c.steps.map((s) => ({ expect: asJson(run.step(s.frame, s.cursor)) })) };
  }
  if (c.kind === 'calls') {
    const fn = STATEFUL_MODULES[c.module]?.[c.call];
    if (typeof fn !== 'function') throw new Error(`${c.id}: no function ${c.module}.${c.call}`);
    return c.steps.map((s) => outcome(() => fn(...s.args)));
  }
  throw new Error(`${c.id}: unknown kind ${c.kind}`);
}

/** Expected outputs of a fixture case, in replayStatefulCase's shape. */
export function expectedStateful(c) {
  const pick = (s) => ('throws' in s ? { throws: s.throws } : { expect: s.expect });
  if (c.kind === 'executor') return { plan: c.plan, steps: c.steps.map(pick) };
  return c.steps.map(pick);
}
