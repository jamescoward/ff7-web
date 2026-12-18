// #384: the Tier 2 scenarios that read back a generated save's limit level
// and learned limits are generated, valid, and check what the save writes.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { CHARACTER_RECORDS, CHARACTER_RECORD_SIZE, MENU_OVERLAY_LIMIT, ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { descriptionProblems } from '../../savegen/index.js';
import { SAVE, SAVE_PATH, expected, limitSaveScenarios } from './limit-save-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const [readback, onScreen] = limitSaveScenarios();
const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));

describe('#384 limit save scenarios', () => {
  test('committed files equal limit-save-scenarios.js (run node runner/test/unit/limit-save-scenarios.js to fix)', () => {
    for (const s of limitSaveScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics, and boots the limits save', () => {
    for (const s of limitSaveScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.equal(s.boot.save, SAVE);
    }
  });

  test('the save is a valid description that writes non-New-Game values for records 0 and 1 and leaves record 2 alone', () => {
    assert.deepEqual(descriptionProblems(save), []);
    const recs = save.limits.map((l) => l.record).sort();
    assert.deepEqual(recs, [0, 1]);
    for (const l of save.limits) assert.ok(l.level !== 1 && l.learned !== 1, `record ${l.record} must differ from the New Game values`);
    const e = expected();
    assert.deepEqual(e.map((x) => [x.rec, x.written]), [[0, true], [1, true], [2, false]]);
    assert.deepEqual([e[2].level, e[2].learned], [1, 1]);
  });

  test('the watched addresses are the confirmed characterLimitLevel and characterLimitLearned entries', () => {
    const level = ADDRESS_TABLE.entries.find((a) => a.name === 'characterLimitLevel');
    const learned = ADDRESS_TABLE.entries.find((a) => a.name === 'characterLimitLearned');
    assert.equal(level.address, CHARACTER_RECORDS + 0x0e);
    assert.equal(learned.address, CHARACTER_RECORDS + 0x22);
    for (const s of limitSaveScenarios()) {
      for (const [k, rec] of [['c', 0], ['b', 1], ['t', 2]]) {
        assert.equal(Number(s.memory[`lv_${k}`].addr), level.address + rec * CHARACTER_RECORD_SIZE);
        assert.equal(s.memory[`lv_${k}`].type, level.type);
        assert.equal(Number(s.memory[`ln_${k}`].addr), learned.address + rec * CHARACTER_RECORD_SIZE);
        assert.equal(s.memory[`ln_${k}`].type, learned.type);
      }
    }
  });

  test('both expect the save\'s values (and the baseline for record 2), and a rerun to match', () => {
    for (const s of [readback, onScreen]) {
      for (const e of expected()) {
        assert.ok(s.assert.some((a) => a.expect?.mem === `lv_${e.k}` && a.expect.equals === e.level), `${s.name} lv_${e.k}`);
        assert.ok(s.assert.some((a) => a.expect?.mem === `ln_${e.k}` && a.expect.equals === e.learned), `${s.name} ln_${e.k}`);
      }
      assert.ok(s.assert.some((a) => a.sameState === 'rerun'), s.name);
    }
  });

  test('48a stays in the field; 48b opens the Limit screen and checks the values are unchanged since before-open', () => {
    assert.ok(readback.assert.some((a) => a.expect?.mem === 'game_state' && a.expect.equals === 1));
    assert.ok(!readback.input.some((x) => x.buttons));
    const ovl = onScreen.input.find((x) => x.wait?.until?.mem === 'menu_ovl');
    assert.equal(ovl.wait.until.equals, MENU_OVERLAY_LIMIT);
    for (const m of ['lv_c', 'ln_c', 'lv_b', 'ln_b', 'lv_t', 'ln_t']) {
      assert.ok(onScreen.assert.some((a) => a.change?.mem === m && a.change.is === 'unchanged' && a.change.since === 'before-open'), m);
    }
  });
});
