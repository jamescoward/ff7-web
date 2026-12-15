// #351: the Magic-screen cursor search scenarios are generated (the move to
// Magic is the menu planner's output), and the save they load holds what the
// scenario descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MENU_OVERLAY_MAGIC } from '../../../semantic/addresses.js';
import { planCursorMove } from '../../../semantic/planner.js';
import {
  CANDIDATES, SAVE_HP1, SPELL_DOWNS, SPELL_PAGE, TARGET_SLOT,
  COLUMN_VALUES, INDEX_VALUES, MAGIC_ROW, OVERLAY_MAGIC, OVERLAY_RANGE, PAGE_SIZES, PARTY, ROW_VALUES, SAVE, SCROLL_DOWNS, SPELL_STEPS, UP_DOWN,
  magicCursorScenarios, offsetAfter,
} from './magic-cursor-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { TRACK_WINDOWS } from '../../format2.js';
import { descriptionProblems } from '../../savegen/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAVES = path.resolve(HERE, '../../../harness/saves');
const pressesAfter = (s, mark) => s.input.slice(s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);
const pressesBefore = (s, mark) => s.input.slice(0, s.input.findIndex((x) => x.mark === mark)).filter((x) => x.buttons).map((x) => x.buttons[0]);

describe('#351 magic cursor scenarios', () => {
  test('committed files equal magic-cursor-scenarios.js (run node runner/test/unit/magic-cursor-scenarios.js to fix)', () => {
    for (const s of magicCursorScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of magicCursorScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('the overlay waited for is the confirmed Magic id, and the searches lie in the overlay window', () => {
    assert.equal(OVERLAY_MAGIC, MENU_OVERLAY_MAGIC);
    assert.equal(MAGIC_ROW, 1);
    const w = TRACK_WINDOWS.find((x) => x.name === 'overlay');
    assert.equal(OVERLAY_RANGE.from - 0x80000000, w.from);
    assert.equal(OVERLAY_RANGE.bytes, w.bytes);
    for (const s of magicCursorScenarios()) {
      for (const a of s.assert.filter((x) => x.track)) {
        assert.equal(Number(a.track.from), OVERLAY_RANGE.from, s.name);
        assert.equal(a.track.bytes, OVERLAY_RANGE.bytes, s.name);
        assert.ok(new Set(a.track.values).size >= 2, `${s.name} ${a.metric} is not constant`);
      }
    }
  });

  test('40a and 40e step Down, Down, Up, Up; 40e stops before casting (no Circle after its first mark)', () => {
    const [category, , , , target] = magicCursorScenarios();
    assert.deepEqual(pressesAfter(category, 'k0'), [...UP_DOWN.presses]);
    assert.deepEqual(pressesAfter(target, 't0'), [...UP_DOWN.presses]);
    // Circle presses before the marks: 40a none of its own (the overlay wait
    // presses inside a wait), 40e two (open the list, pick the first spell).
    assert.equal(pressesBefore(category, 'k0').filter((b) => b === 'circle').length, 0);
    assert.equal(pressesBefore(target, 't0').filter((b) => b === 'circle').length, 2);
  });

  test('40b marks follow Right, Right, Left, Left, Down, Up; the three hypotheses agree with a 3-column grid', () => {
    const [, spell] = magicCursorScenarios();
    assert.deepEqual(pressesAfter(spell, 's0'), [...SPELL_STEPS]);
    let col = 0;
    let row = 0;
    const seen = [[col, row]];
    for (const b of SPELL_STEPS) {
      if (b === 'right') col++;
      if (b === 'left') col--;
      if (b === 'down') row++;
      if (b === 'up') row--;
      seen.push([col, row]);
    }
    assert.deepEqual(seen.map(([c]) => c), [...COLUMN_VALUES]);
    assert.deepEqual(seen.map(([, r]) => r), [...ROW_VALUES]);
    assert.deepEqual(seen.map(([c, r]) => r * 3 + c), [...INDEX_VALUES]);
  });

  test('40c and 40d offsets move for every page size tried', () => {
    for (const P of PAGE_SIZES) {
      const vals = SCROLL_DOWNS.map((d) => offsetAfter(d, P));
      assert.ok(new Set(vals).size >= 2, `page ${P}`);
      assert.equal(vals[0], 0);
    }
    const [, , c, d] = magicCursorScenarios();
    for (const scroll of [c, d]) assert.equal(pressesAfter(scroll, 'd0').filter((b) => b === 'down').length, SCROLL_DOWNS.at(-1));
    assert.deepEqual([...c.assert, ...d.assert].map((a) => a.metric), PAGE_SIZES.map((P) => `o${P}_n`));
  });

  test('the save holds the party below maximum HP and the weapon materia the scenarios assume', () => {
    const save = JSON.parse(readFileSync(path.join(SAVES, `${SAVE}.json`), 'utf8'));
    assert.deepEqual(descriptionProblems(save), []);
    assert.deepEqual(save.party, [...PARTY]);
    for (const r of PARTY) {
      const c = save.characters.find((x) => x.record === r);
      assert.ok(c && c.hp < c.maxHp, `record ${r} below maximum HP`);
    }
    const cloud = save.equipment.find((e) => e.record === 0);
    assert.deepEqual(cloud.materia.map((m) => m.id), [53, 49]);
  });

  test('the candidates sit as three consecutive MenuTables (0x12 bytes; rowOffset +0x02, column +0x0A, row +0x0B)', () => {
    const catTable = CANDIDATES.category - 0x0b;
    const tgtTable = CANDIDATES.target - 0x0b;
    const spellTable = CANDIDATES.spellRow - 0x0b;
    assert.equal(tgtTable - catTable, 0x12);
    assert.equal(spellTable - tgtTable, 0x12);
    assert.equal(CANDIDATES.spellColumn, spellTable + 0x0a);
    assert.equal(CANDIDATES.spellOffset, spellTable + 0x02);
  });

  test('41a: the Downs cover the page (rows 1-6) and then scroll (offset 1-3)', () => {
    const [, , , , , cursors] = magicCursorScenarios();
    assert.equal(SPELL_PAGE, PAGE_SIZES[2]);
    const waits = cursors.input.filter((x) => x.wait?.until && ['s_row', 's_off'].includes(x.wait.until.mem) && x.wait.timeout > 1).map((x) => [x.wait.until.mem, x.wait.until.equals]);
    const expected = [];
    for (let k = 1; k <= SPELL_DOWNS; k++) expected.push(k < SPELL_PAGE ? ['s_row', k] : ['s_off', k - (SPELL_PAGE - 1)]);
    assert.deepEqual(waits, expected);
    // Nothing is cast in 41a: one Circle (opens the list) after the overlay wait.
    assert.equal(cursors.input.filter((x) => x.buttons?.[0] === 'circle').length, 1);
  });

  test('41b: the target move is the planner output, then one Circle casts on the target slot', () => {
    const [, , , , , , cast] = magicCursorScenarios();
    const plan = planCursorMove({ from: 0, to: TARGET_SLOT, rows: PARTY.length });
    const tgtWaits = cast.input.filter((x) => x.wait?.until?.mem === 'tgt' && x.wait.timeout > 1).map((x) => x.wait.until.equals);
    assert.deepEqual(tgtWaits, plan.steps.map((st) => st.expect));
    const after = cast.input.slice(cast.input.findIndex((x) => x.mark === 'before-cast'));
    assert.deepEqual(after.filter((x) => x.buttons).map((x) => x.buttons[0]), ['circle']);
    const save = JSON.parse(readFileSync(path.join(SAVES, `${SAVE}.json`), 'utf8'));
    assert.equal(save.characters.find((c) => c.record === save.party[TARGET_SLOT]).hp, SAVE_HP1);
  });

  test('no HP or MP value leaves the run: they are read only by change checks and waits', () => {
    for (const s of magicCursorScenarios()) {
      for (const m of ['hp0', 'hp1', 'hp2', 'mp0']) assert.ok(!s.metrics.includes(m), `${s.name} ${m}`);
    }
  });
});
