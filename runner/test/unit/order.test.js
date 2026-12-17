// #376: the Order screen's Tier 2 scenarios are generated (the move to Order
// is the menu planner's output), and they check what their descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import {
  CURSOR_VALUES, MEMORY, ORDER_ROW, PARTY_MENU_TABLES, SWAPPED, TABLE2_ROW, orderScenarios,
} from './order-scenarios.js';
import { MEMORY as ORDER_LIMIT_MEMORY } from './order-limit-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const [cursor, toggle, swap, picked, sequence] = orderScenarios();
const pressesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);
const byName = (name) => ADDRESS_TABLE.entries.find((e) => e.name === name);

describe('#376 order scenarios', () => {
  test('committed files equal order-scenarios.js (run node runner/test/unit/order-scenarios.js to fix)', () => {
    for (const s of orderScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of orderScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('the move to Order is five planned Downs, then o0', () => {
    for (const s of orderScenarios()) {
      const rows = s.input.filter((x) => x.wait?.until?.mem === 'row0').map((x) => x.wait.until.equals);
      assert.deepEqual(rows, [0, 1, 2, 3, 4, ORDER_ROW], s.name);
      assert.ok(s.input.some((x) => x.mark === 'o0'), s.name);
    }
  });

  test('memory names: #355 names keep their addresses; t2row is table 2\'s row; the confirmed ones match semantic/', () => {
    for (const [k, v] of Object.entries(ORDER_LIMIT_MEMORY)) assert.deepEqual(MEMORY[k], v, k);
    assert.equal(TABLE2_ROW, PARTY_MENU_TABLES + 2 * 0x12 + 0x0b);
    assert.equal(Number(MEMORY.t2row.addr), 0x8009a0f7);
    assert.equal(Number(MEMORY.pick.addr), byName('partyPick').address);
    assert.equal(Number(MEMORY.row0.addr), byName('menuCursor').address);
    assert.equal(Number(MEMORY.row_b.addr), byName('characterRow').address + 0x84);
  });

  test('45a: Circle, Down, Down, Up with a track search for 0, 1, 2, 1 that may miss', () => {
    assert.deepEqual(pressesAfter(cursor, 'o0'), ['circle', 'down', 'down', 'up']);
    const t = cursor.assert.find((a) => a.track);
    assert.deepEqual(t.track.values, [...CURSOR_VALUES]);
    assert.deepEqual(t.track.marks, ['o1', 'o2', 'o3', 'o4']);
    assert.equal(t.track.mayMiss, true);
    for (const m of ['row_c', 'row_b', 'row_t']) assert.ok(cursor.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged'), m);
    assert.ok(cursor.assert.some((a) => a.sameState === 'rerun'));
  });

  test('45b: toggles Barret (Circle, Down, Circle, Circle) and checks only his row changed', () => {
    assert.deepEqual(pressesAfter(toggle, 'o0'), ['circle', 'down', 'circle', 'circle']);
    assert.ok(toggle.assert.some((a) => a.change?.mem === 'row_b' && a.change.is === 'changed' && a.change.since === 'o2' && a.metric === 'b_sign'));
    for (const m of ['row_c', 'row_t']) assert.ok(toggle.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged' && a.change.since === 'o0'), m);
    assert.ok(toggle.assert.some((a) => a.change?.mem === 'slot0' && a.change.is === 'unchanged'));
  });

  test('45c: swaps Cloud and Barret (Circle, Circle, Down, Circle) and checks the slots', () => {
    assert.deepEqual(pressesAfter(swap, 'o0'), ['circle', 'circle', 'down', 'circle']);
    SWAPPED.forEach((id, i) => assert.ok(swap.assert.some((a) => a.expect?.mem === `slot${i}` && a.expect.equals === id), `slot${i}`));
    assert.ok(!swap.assert.some((a) => a.change?.mem?.startsWith('slot')), 'the slots are not checked unchanged');
    // Attempt 1: per-slot HP and MP move with the members, so they are not checked unchanged.
    for (const m of ['hp0', 'hp1', 'mp0']) assert.ok(!swap.assert.some((a) => a.change?.mem === m), m);
    assert.ok(swap.assert.some((a) => a.compare?.mem === 'hp0' && a.compare.with === 'hp1' && a.compare.is === 'less' && a.metric === 'hp_sign'));
    for (const m of ['hp2', 'inv0', 'weapon0', 'wmat0']) assert.ok(swap.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged'), m);
  });

  test('45e reads t2row after each of the first four presses (0, 1, 2, 1), then Down, Down for the wrap', () => {
    assert.deepEqual(pressesAfter(sequence, 'o0'), ['circle', 'down', 'down', 'up', 'down', 'down']);
    const reads = sequence.input.filter((x) => x.wait?.until?.mem === 't2row');
    assert.deepEqual(reads.map((x) => x.wait.until.equals), [...CURSOR_VALUES]);
    for (const r of reads) assert.equal(r.wait.timeout, 1);
    assert.ok(sequence.metrics.includes('t2row'));
    assert.ok(sequence.assert.some((a) => a.sameState === 'rerun'));
  });

  test('45d stops before the second Circle and commits nothing', () => {
    assert.deepEqual(pressesAfter(picked, 'o0'), ['circle', 'circle', 'down']);
    for (const m of ['row_c', 'row_b', 'row_t', 'slot0', 'slot1']) assert.ok(picked.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged'), m);
  });

  test('no metric reports a row byte, an HP, MP, item or gear value raw', () => {
    const secret = ['row_c', 'row_b', 'row_t', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
    for (const s of orderScenarios()) for (const m of secret) assert.ok(!s.metrics.includes(m), `${s.name} ${m}`);
  });
});
