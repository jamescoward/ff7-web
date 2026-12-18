// #381: the Order panel follow-up scenarios are generated (the moves are the
// planners' output, the timing the panel's own), and they check what their
// descriptions say. Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { orderCursorPlan, orderSwapPlans } from '../../../semantic/order-screen.js';
import { PRESS_MS, STEP_MS } from '../../../web/js/native-order.js';
import { ORDER_ROW } from './order-scenarios.js';
import { PANEL_HOLD, PANEL_STEP, PANEL_TARGET, SWAP_FIRST, SWAP_SECOND, SWAP_SLOTS, WRAP_PRESSES, WRAP_VALUES, orderPanelScenarios } from './order-panel-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const [wrap, panel, swap] = orderPanelScenarios();
const pressesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons);
const indexOfMark = (s, mark) => s.input.findIndex((x) => x.mark === mark);

describe('#381 order panel scenarios', () => {
  test('committed files equal order-panel-scenarios.js (run node runner/test/unit/order-panel-scenarios.js to fix)', () => {
    for (const s of orderPanelScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics and a rerun check', () => {
    for (const s of orderPanelScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.ok(s.assert.some((a) => a.sameState === 'rerun'), s.name);
    }
  });

  test('the move to Order is five planned Downs, then o0', () => {
    for (const s of orderPanelScenarios()) {
      const rows = s.input.filter((x) => x.wait?.until?.mem === 'row0' && x.wait.timeout !== undefined && indexOfMark(s, 'o0') > s.input.indexOf(x)).map((x) => x.wait.until.equals);
      assert.deepEqual(rows, [0, 1, 2, 3, 4, ORDER_ROW], s.name);
    }
  });

  test('45f checks Down from slot 2 reads 0 on the next frame, and asserts it at the end', () => {
    assert.deepEqual(pressesAfter(wrap, 'o0').map((x) => x.buttons[0]), [...WRAP_PRESSES]);
    const reads = wrap.input.filter((x) => x.wait?.until?.mem === 't2row');
    assert.deepEqual(reads.map((x) => x.wait.until.equals), [0, 1, 2, 0]);
    assert.deepEqual(WRAP_VALUES, [0, 1, 2, 0]);
    for (const r of reads) assert.equal(r.wait.timeout, 1);
    // The last check comes after the third Down, i.e. Down from slot 2.
    const last = wrap.input.lastIndexOf(reads[3]);
    const before = wrap.input.slice(0, last).filter((x) => x.buttons).pop();
    assert.deepEqual(before.buttons, ['down']);
    assert.ok(wrap.assert.some((a) => a.expect?.mem === 't2row' && a.expect.equals === 0 && a.metric === 'wrap'));
  });

  test('45g plays the panel timing: planned move, step, Circle, step, Circle, then Cross and a main-column Down', () => {
    assert.equal(PANEL_HOLD, Math.round(PRESS_MS * 60 / 1000));
    assert.equal(PANEL_STEP, Math.round(STEP_MS * 60 / 1000));
    const plan = orderCursorPlan(0, PANEL_TARGET);
    const presses = pressesAfter(panel, 'o0');
    assert.deepEqual(presses.map((x) => x.buttons[0]), ['circle', ...plan.steps.map((s) => s.button), 'circle', 'circle', 'cross', 'down']);
    // The plan's presses use its own hold; the panel's Circles and Cross use PRESS_MS.
    const n = plan.steps.length;
    for (const p of presses.slice(1, 1 + n)) assert.equal(p.frames, plan.timing.hold);
    for (const p of presses.slice(1 + n, 4 + n)) assert.equal(p.frames, PANEL_HOLD);
    // STEP_MS of release before each Circle of the toggle.
    const p1 = indexOfMark(panel, 'p1');
    assert.equal(panel.input[p1 + 1].wait.frames, PANEL_STEP);
    assert.deepEqual(panel.input[p1 + 2].buttons, ['circle']);
    assert.equal(panel.input[p1 + 3].wait.frames, PANEL_STEP);
    // Each planned step is checked on orderCursor.
    const checks = panel.input.filter((x) => x.wait?.until?.mem === 't2row' && x.wait.timeout === plan.timing.settle);
    assert.deepEqual(checks.map((x) => x.wait.until.equals), plan.steps.map((s) => s.expect));
    assert.ok(panel.input.some((x) => x.wait?.until?.mem === 'row0' && x.wait.until.equals === ORDER_ROW + 1 && x.metric === 'main_wait'));
    assert.ok(panel.assert.some((a) => a.change?.mem === 'row_t' && a.change.is === 'changed' && a.change.since === 'p2'));
    assert.ok(panel.assert.some((a) => a.change?.mem === 't2row' && a.change.is === 'unchanged' && a.change.since === 'p3'));
    for (const m of ['row_c', 'row_b']) assert.ok(panel.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged'), m);
  });

  test('#387 45h plays the panel swap: planned move to the first, step, Circle, step, planned move to the second, step, Circle', () => {
    const { toFirst, toSecond } = orderSwapPlans(0, SWAP_FIRST, SWAP_SECOND);
    assert.ok(toFirst.steps.length > 0 && toSecond.steps.length > 0, 'both moves press something');
    assert.ok(toSecond.steps.every((s) => s.button === 'up'), 'the move after the pick goes Up (45c only moved Down)');
    const presses = pressesAfter(swap, 'o0');
    assert.deepEqual(presses.map((x) => x.buttons[0]), ['circle', ...toFirst.steps.map((s) => s.button), 'circle', ...toSecond.steps.map((s) => s.button), 'circle']);
    const n1 = toFirst.steps.length;
    const n2 = toSecond.steps.length;
    for (const p of [...presses.slice(1, 1 + n1), ...presses.slice(2 + n1, 2 + n1 + n2)]) assert.equal(p.frames, toFirst.timing.hold);
    for (const p of [presses[1 + n1], presses[2 + n1 + n2]]) assert.equal(p.frames, PANEL_HOLD);
    // STEP_MS before the pick, between the pick and the second move, and before the swapping Circle.
    const p1 = indexOfMark(swap, 'p1');
    assert.equal(swap.input[p1 + 1].wait.frames, PANEL_STEP);
    assert.deepEqual(swap.input[p1 + 2].buttons, ['circle']);
    assert.equal(swap.input[p1 + 3].wait.frames, PANEL_STEP);
    const p3 = indexOfMark(swap, 'p3');
    assert.equal(swap.input[p3 + 1].wait.frames, PANEL_STEP);
    assert.deepEqual(swap.input[p3 + 2].buttons, ['circle']);
    // Every planned step is checked on orderCursor.
    const checks = swap.input.filter((x) => x.wait?.until?.mem === 't2row' && x.wait.timeout === toFirst.timing.settle);
    assert.deepEqual(checks.map((x) => x.wait.until.equals), [...toFirst.steps, ...toSecond.steps].map((s) => s.expect));
    // The slots swap, and no row byte moves.
    assert.deepEqual([...SWAP_SLOTS], [2, 1, 0]);
    SWAP_SLOTS.forEach((v, i) => assert.ok(swap.assert.some((a) => a.expect?.mem === `slot${i}` && a.expect.equals === v), `slot${i}`));
    assert.ok(swap.assert.some((a) => a.compare?.mem === 'hp0' && a.compare.with === 'hp2' && a.compare.is === 'less'));
    for (const m of ['row_c', 'row_b', 'row_t', 'hp1']) assert.ok(swap.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged' && a.change.since === 'o0'), m);
  });

  test('no metric reports a row byte, an HP, MP, item or gear value raw', () => {
    const secret = ['row_c', 'row_b', 'row_t', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
    for (const s of orderPanelScenarios()) for (const m of secret) assert.ok(!s.metrics.includes(m), `${s.name} ${m}`);
  });
});
