// #348: the Magic-screen Tier 2 scenarios are generated (the move to Magic is
// the menu planner's output), and the save they load holds what the scenario
// descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_OVERLAY_ITEM, MENU_OVERLAY_MAGIC, MENU_OVERLAY_MATERIA } from '../../../semantic/addresses.js';
import { MAGIC_ROW, OVERLAY_MAGIC, SAVE, SAVE_HP, magicScenarios } from './magic-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { descriptionProblems } from '../../savegen/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAVES = path.resolve(HERE, '../../../harness/saves');
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);

describe('#348 magic scenarios', () => {
  test('committed files equal magic-scenarios.js (run node runner/test/unit/magic-scenarios.js to fix)', () => {
    for (const s of magicScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of magicScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('the move to Magic is one planned Down, then Circle until the overlay loads, then Circle until HP moves', () => {
    assert.equal(MAGIC_ROW, 1);
    const [open, cast] = magicScenarios();
    assert.deepEqual(open.input.filter((s) => s.buttons).map((s) => s.buttons[0]), ['down']);
    assert.deepEqual(open.input.filter((s) => s.wait?.until?.mem === 'row0').map((s) => s.wait.until.equals), [0, 1]);
    const ovl = cast.input.find((s) => s.wait?.until?.mem === 'menu_ovl');
    assert.equal(ovl.wait.until.equals, OVERLAY_MAGIC);
    assert.deepEqual(ovl.wait.press.buttons, ['circle']);
    const hp = cast.input.find((s) => s.wait?.until?.mem === 'hp0');
    assert.equal(hp.wait.until.differs, SAVE_HP);
    assert.deepEqual(hp.wait.press.buttons, ['circle']);
  });

  test('the overlay the scenarios wait for lies between Item and Materia (enum order)', () => {
    assert.equal(OVERLAY_MAGIC, MENU_OVERLAY_ITEM + 1);
    assert.equal(OVERLAY_MAGIC, MENU_OVERLAY_MATERIA - 1);
  });

  test('no HP or MP value leaves the run: they are read only by change checks and waits', () => {
    for (const s of magicScenarios()) {
      assert.ok(!s.metrics.includes('hp0') && !s.metrics.includes('mp0'), s.name);
    }
  });

  test('the save holds the party, HP below maximum, MP and the weapon materia the scenarios assume', () => {
    const save = JSON.parse(readFileSync(path.join(SAVES, `${SAVE}.json`), 'utf8'));
    assert.deepEqual(descriptionProblems(save), []);
    assert.deepEqual(save.party, [0, 255, 255]);
    const cloud = save.characters.find((c) => c.record === 0);
    assert.equal(cloud.hp, SAVE_HP);
    assert.ok(cloud.hp < cloud.maxHp && cloud.mp > 0);
    const weapon = save.equipment.find((e) => e.record === 0);
    assert.ok(weapon.materia.some((m) => m.slot === 0 && m.id === 53));
  });

  test('menuOverlay 2 (Magic) is confirmed by 39a, the value the scenarios wait for', () => {
    assert.equal(MENU_OVERLAY_MAGIC, OVERLAY_MAGIC);
    const e = byName('menuOverlay');
    assert.equal(e.values[OVERLAY_MAGIC], 'magic');
    assert.equal(e.confirmedValues[OVERLAY_MAGIC], 'harness/scenarios/save-boot-39a-magic-screen-open.json');
  });

  test('memory names point at the address-table entries', () => {
    const [s] = magicScenarios();
    assert.equal(Number(s.memory.menu_ovl.addr), byName('menuOverlay').address);
    assert.equal(Number(s.memory.hp0.addr), byName('partyHp0').address);
    assert.equal(Number(s.memory.mp0.addr), byName('partyMp0').address);
  });
});
