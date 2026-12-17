// #377: the Limit screen Tier 2 scenarios are generated (the move to Limit is
// the menu planner's output), and they check what their descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { CHARACTER_RECORDS, MENU_OVERLAY_LIMIT } from '../../../semantic/addresses.js';
import {
  BAR_OFFSET, COMMAND_CANDIDATE, COMMAND_STEPS, LAYOUTS, LEARN_OFFSET, LEVEL_OFFSET, LIMIT_ROW, MEMORY, NEW_GAME_LEARN, NEW_GAME_LEVEL, SELECT_CIRCLES, STEPS,
  limitScenarios, recordAddress,
} from './limit-scenarios.js';
import { MEMORY as STATUS_MEMORY, OVERLAY_RANGE } from './status-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const [vertical, horizontal, entries, select, accept, entry0, entry1] = limitScenarios();
const pressesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);

describe('#377 limit screen scenarios', () => {
  test('committed files equal limit-scenarios.js (run node runner/test/unit/limit-scenarios.js to fix)', () => {
    for (const s of limitScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of limitScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('each opens the Limit screen by the planned move and waits for overlay 7', () => {
    assert.equal(LIMIT_ROW, 6);
    assert.equal(MENU_OVERLAY_LIMIT, 7);
    for (const s of limitScenarios()) {
      const rows = s.input.filter((x) => x.wait?.until?.mem === 'row0').map((x) => x.wait.until.equals);
      assert.deepEqual(rows, [0, 9, 8, 7, 6], s.name);
      const ovl = s.input.find((x) => x.wait?.until?.mem === 'menu_ovl');
      assert.equal(ovl.wait.until.equals, MENU_OVERLAY_LIMIT, s.name);
      assert.deepEqual(ovl.wait.press.buttons, ['circle'], s.name);
    }
  });

  test('46a and 46b press their four steps and search every layout in the overlay window, may miss', () => {
    for (const [s, p, dir] of [[vertical, 'v', 'vertical'], [horizontal, 'h', 'horizontal']]) {
      assert.deepEqual(pressesAfter(s, `${p}0`), STEPS[dir]);
      const tracks = s.assert.filter((a) => a.track);
      assert.equal(tracks.length, Object.keys(LAYOUTS).length);
      for (const a of tracks) {
        assert.equal(Number(a.track.from), OVERLAY_RANGE.from);
        assert.equal(a.track.bytes, OVERLAY_RANGE.bytes);
        assert.equal(a.track.mayMiss, true);
        assert.equal(a.track.marks.length, a.track.values.length);
        assert.equal(a.track.values.length, STEPS[dir].length + 1);
      }
    }
    assert.deepEqual(LAYOUTS.line, [0, 1, 2, 1, 0]);
  });

  test('the record entries are record + 0x0E, + 0x22 and + 0x0F; shared names keep #353 addresses', () => {
    assert.equal(recordAddress(0, LEVEL_OFFSET), CHARACTER_RECORDS + 0x0e);
    assert.equal(Number(MEMORY.lv_b.addr), CHARACTER_RECORDS + 0x84 + 0x0e);
    assert.equal(Number(MEMORY.ln_t.addr), CHARACTER_RECORDS + 2 * 0x84 + 0x22);
    assert.equal(MEMORY.ln_c.type, 'u16');
    assert.equal(LEARN_OFFSET, 0x22);
    assert.equal(Number(MEMORY.bar_c.addr), CHARACTER_RECORDS + BAR_OFFSET);
    for (const k of ['menu_ovl', 'pick', 'slot0', 'hp0', 'wmat0']) assert.deepEqual(MEMORY[k], STATUS_MEMORY[k], k);
  });

  test('46c checks the New Game hypothesis for records 0-2 and that opening the screen writes neither', () => {
    for (const k of ['c', 'b', 't']) {
      assert.ok(entries.assert.some((a) => a.expect?.mem === `lv_${k}` && a.expect.equals === NEW_GAME_LEVEL), k);
      assert.ok(entries.assert.some((a) => a.expect?.mem === `ln_${k}` && a.expect.equals === NEW_GAME_LEARN), k);
      for (const m of [`lv_${k}`, `ln_${k}`]) assert.ok(entries.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged' && a.change.since === 'before-open'), m);
    }
    assert.ok(entries.assert.some((a) => a.sameState === 'rerun'));
  });

  test('46d presses Circle twice after l0 and reports change signs of Cloud\'s level, learned bits and bar', () => {
    assert.deepEqual(pressesAfter(select, 'l0'), Array(SELECT_CIRCLES).fill('circle'));
    for (const [mem, metric] of [['lv_c', 'lv_s'], ['ln_c', 'ln_s'], ['bar_c', 'bar_s']]) {
      assert.ok(select.assert.some((a) => a.change?.mem === mem && a.change.since === 'l0' && a.metric === metric), mem);
    }
    assert.ok(select.metrics.includes('menu_ovl'));
    assert.ok(select.assert.some((a) => a.sameState === 'rerun'));
  });

  test('47a reads the candidate after each press: 0, then Right 1, Right 0 (wrap), Left 1 (wrap), Left 0', () => {
    assert.equal(Number(MEMORY.cmd.addr), COMMAND_CANDIDATE);
    assert.deepEqual(COMMAND_STEPS.map(([, v]) => v), [1, 0, 1, 0]);
    const waits = accept.input.filter((x) => x.wait?.until?.mem === 'cmd');
    assert.deepEqual(waits.map((x) => x.wait.until.equals), [0, 1, 0, 1, 0]);
    assert.deepEqual(waits.map((x) => x.metric), ['w0', 'w_r1', 'w_r0', 'w_l1', 'w_l0']);
    assert.deepEqual(accept.input.filter((x) => x.buttons && accept.input.indexOf(x) > accept.input.indexOf(waits[0])).map((x) => x.buttons[0]), COMMAND_STEPS.map(([b]) => b));
    assert.ok(accept.assert.some((a) => a.sameState === 'rerun' && a.metric === 'match'));
  });

  test('47b and 47c open entry 0 or 1 with Circle and search Down, Down, Up, Up', () => {
    for (const [s, p, pre] of [[entry0, 'e', ['circle']], [entry1, 'f', ['right', 'circle']]]) {
      const start = s.input.findIndex((x) => x.wait?.until?.mem === 'cmd');
      const mark = s.input.findIndex((x) => x.mark === `${p}0`);
      assert.deepEqual(s.input.slice(start, mark).filter((x) => x.buttons).map((x) => x.buttons[0]), pre, s.name);
      assert.deepEqual(pressesAfter(s, `${p}0`), STEPS.vertical, s.name);
      assert.equal(s.assert.filter((a) => a.track?.mayMiss).length, Object.keys(LAYOUTS).length, s.name);
    }
  });
});
