// #355: the Order and Limit Tier 2 scenarios are generated (the moves to
// Order and Limit are the menu planner's output), and they check what their
// descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { ADDRESS_TABLE, CHARACTER_RECORDS, MENU_OVERLAY_LIMIT } from '../../../semantic/addresses.js';
import {
  LIMIT_ROW, MEMORY, ORDER_GAP, ORDER_ROW, ORDER_TOGGLE, ORDER_TOGGLE_TWICE, OVERLAY_LIMIT_CLAIM, OVERLAY_ORDER_CLAIM,
  ROW_BACK, ROW_FRONT, orderLimitScenarios, rowAddress,
} from './order-limit-scenarios.js';
import { MEMORY as STATUS_MEMORY, OVERLAY_ANY } from './status-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const [limit, toggle, twice] = orderLimitScenarios();
const circlesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);

describe('#355 order and limit scenarios', () => {
  test('committed files equal order-limit-scenarios.js (run node runner/test/unit/order-limit-scenarios.js to fix)', () => {
    for (const s of orderLimitScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of orderLimitScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('rows and overlay claims follow the main-menu order', () => {
    assert.equal(ORDER_ROW, 5);
    assert.equal(LIMIT_ROW, 6);
    assert.equal(OVERLAY_ORDER_CLAIM, 6);
    assert.equal(OVERLAY_LIMIT_CLAIM, 7);
    assert.ok(OVERLAY_ANY[0] <= OVERLAY_LIMIT_CLAIM && OVERLAY_LIMIT_CLAIM <= OVERLAY_ANY[1]);
  });

  test('the planned moves: Limit by four Ups through the wrap, Order by five Downs', () => {
    const rows = (s) => s.input.filter((x) => x.wait?.until?.mem === 'row0').map((x) => x.wait.until.equals);
    assert.deepEqual(rows(limit), [0, 9, 8, 7, 6]);
    assert.deepEqual(rows(toggle), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(rows(twice), [0, 1, 2, 3, 4, 5]);
  });

  test('the order bytes are record + 0x20 in the savemap, shared memory names keep #353 addresses', () => {
    assert.equal(rowAddress(0), CHARACTER_RECORDS + 0x20);
    assert.equal(Number(MEMORY.row_c.addr), rowAddress(0));
    assert.equal(Number(MEMORY.row_b.addr), rowAddress(1));
    assert.equal(Number(MEMORY.row_t.addr), rowAddress(2));
    assert.deepEqual([ROW_FRONT, ROW_BACK], [0xff, 0xfe]);
    for (const k of ['menu_ovl', 'pick', 'slot0', 'hp0', 'wmat0']) assert.deepEqual(MEMORY[k], STATUS_MEMORY[k], k);
  });

  test('44a waits for any overlay id with Circle and checks the claim, the savemap sample and a rerun', () => {
    const ovl = limit.input.find((x) => x.wait?.until?.mem === 'menu_ovl');
    assert.deepEqual(ovl.wait.until.in, [...OVERLAY_ANY]);
    assert.deepEqual(ovl.wait.press.buttons, ['circle']);
    assert.ok(limit.assert.some((a) => a.expect?.mem === 'menu_ovl' && a.expect.equals === OVERLAY_LIMIT_CLAIM));
    assert.ok(limit.assert.filter((a) => a.change?.is === 'unchanged').length >= 10);
    assert.ok(limit.assert.some((a) => a.sameState === 'rerun'));
  });

  test('44b presses Circle three times after o0 and checks a change of Cloud\'s row only', () => {
    assert.deepEqual(circlesAfter(toggle, 'o0'), Array(ORDER_TOGGLE).fill('circle'));
    const waits = toggle.input.slice(toggle.input.findIndex((x) => x.mark === 'o0')).filter((x) => x.wait?.frames === ORDER_GAP);
    assert.equal(waits.length, ORDER_TOGGLE);
    assert.ok(toggle.assert.some((a) => a.change?.mem === 'row_c' && a.change.is === 'changed' && a.change.since === 'o0' && a.metric === 'c_sign'));
    assert.ok(toggle.assert.some((a) => a.expect?.mem === 'row_c' && a.expect.in?.[0] === ROW_BACK && a.expect.in[1] === ROW_FRONT));
    for (const m of ['row_b', 'row_t']) assert.ok(toggle.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged'), m);
    assert.ok(toggle.assert.some((a) => a.sameState === 'rerun'));
  });

  test('44c presses Circle five times and checks the row toggled back', () => {
    assert.deepEqual(circlesAfter(twice, 'o0'), Array(ORDER_TOGGLE_TWICE).fill('circle'));
    assert.ok(twice.input.some((x) => x.mark === `o${ORDER_TOGGLE}`));
    assert.ok(twice.assert.some((a) => a.change?.mem === 'row_c' && a.change.is === 'changed' && a.change.since === `o${ORDER_TOGGLE}`));
    assert.ok(twice.assert.some((a) => a.change?.mem === 'row_c' && a.change.is === 'unchanged' && a.change.since === 'o0'));
  });

  test('semantic/ holds what attempt 1 confirmed: overlay 7 (44a) and characterRow (44b)', () => {
    assert.equal(MENU_OVERLAY_LIMIT, OVERLAY_LIMIT_CLAIM);
    const ovl = ADDRESS_TABLE.entries.find((e) => e.name === 'menuOverlay');
    assert.equal(ovl.values[7], 'limit');
    assert.match(ovl.confirmedValues[7], /save-boot-44a-limit-screen-open/);
    assert.equal(ovl.confirmedValues[OVERLAY_ORDER_CLAIM], undefined, 'Order asks for no overlay');
    const row = ADDRESS_TABLE.entries.find((e) => e.name === 'characterRow');
    assert.equal(row.address, rowAddress(0));
    assert.equal(row.status, 'confirmed');
    assert.match(row.scenario, /save-boot-44b-order-row-toggle/);
  });

  test('no metric reports the row bytes raw', () => {
    for (const s of orderLimitScenarios()) for (const m of ['row_c', 'row_b', 'row_t']) assert.ok(!s.metrics.includes(m), `${s.name} ${m}`);
  });
});
