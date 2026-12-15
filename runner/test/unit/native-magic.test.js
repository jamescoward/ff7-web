// #352: the native Magic panel's Tier 2 scenarios are generated from
// semantic/magic-screen.js, the module the panel runs.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { magicSpellPlan, magicTargetPlan } from '../../../semantic/magic-screen.js';
import { CAST_B, CAST_C, PAGE_PRESSES, PAGE_VALUES, nativeMagicScenarios } from './native-magic-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';

const byName = (part) => nativeMagicScenarios().find((s) => s.name.includes(part));
const pressesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);

describe('#352 native Magic panel scenarios', () => {
  test('committed files equal native-magic-scenarios.js (run node runner/test/unit/native-magic-scenarios.js to fix)', () => {
    for (const s of nativeMagicScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of nativeMagicScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('42a: the page presses and both encodings have one value per mark', () => {
    const s = byName('42a');
    assert.deepEqual(pressesAfter(s, 'q0'), [...PAGE_PRESSES]);
    for (const v of Object.values(PAGE_VALUES)) assert.equal(v.length, PAGE_PRESSES.length + 1);
    assert.ok(s.assert.every((a) => a.track?.mayMiss === true));
  });

  for (const [part, cast] of [['42b', CAST_B], ['42c', CAST_C]]) {
    test(`${part}: the presses after the list opens are the panel's plans, then Circle, Circle`, () => {
      const s = byName(part);
      const spell = magicSpellPlan({ row: 0, offset: 0, column: 0 }, cast.index).steps.map((x) => x.button);
      const target = magicTargetPlan(0, cast.slot).steps.map((x) => x.button);
      const presses = s.input.filter((x) => x.buttons).map((x) => x.buttons[0]);
      // ... menu plan, open (wait-press), then: Circle (list), spell plan, Circle (pick), target plan, Circle (cast).
      assert.deepEqual(presses.slice(-(spell.length + target.length + 3)), ['circle', ...spell, 'circle', ...target, 'circle']);
      assert.deepEqual(pressesAfter(s, 'before-cast'), ['circle']);
      assert.ok(s.assert.some((a) => a.change?.mem === `hp${cast.slot}` && a.change.is === 'increased'));
      assert.ok(s.assert.some((a) => a.sameState));
    });
  }

  test('42c checks each spell press on the row, offset and column', () => {
    const s = byName('42c');
    const checks = s.input.filter((x) => x.wait?.until?.mem && ['s_row', 's_off', 's_col'].includes(x.wait.until.mem));
    assert.ok(checks.length >= 6);
  });

  test('42d presses only Circle once the Magic screen is open (nothing is cast)', () => {
    const s = byName('42d');
    assert.deepEqual(s.input.slice(s.input.findIndex((x) => x.metric === 'ovl_wait')).filter((x) => x.buttons).map((x) => x.buttons[0]), ['circle']);
  });
});
