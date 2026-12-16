// #352: the Magic screen's spell grid plans (semantic/magic-screen.js).
// Original project code, GPL-2.0-or-later.
import test from 'node:test';
import assert from 'node:assert/strict';

import { MAGIC_GRID, MAGIC_SPELL_NONE, magicSpellCursor, magicSpellEntries, magicSpellIndex, magicSpellLabel, magicSpellPlan, magicSpellStep, magicTargetPlan } from '../../../semantic/magic-screen.js';
import { MAGIC_SPELL_COLUMNS, MAGIC_SPELL_PAGE_ROWS } from '../../../semantic/addresses.js';
import { createPlanExecutor } from '../../../semantic/planner.js';

const at = (row, offset, column) => ({ row, offset, column });

test('the grid agrees with the confirmed page size and columns (#351)', () => {
  assert.equal(MAGIC_GRID.columns, MAGIC_SPELL_COLUMNS);
  assert.equal(MAGIC_GRID.pageRows, MAGIC_SPELL_PAGE_ROWS);
  assert.equal(MAGIC_GRID.entries, MAGIC_GRID.columns * MAGIC_GRID.rows);
});

test('magicSpellIndex: (offset + row) × 3 + column, null off the grid', () => {
  assert.equal(magicSpellIndex(at(0, 0, 0)), 0);
  assert.equal(magicSpellIndex(at(0, 0, 2)), 2);
  assert.equal(magicSpellIndex(at(6, 3, 1)), 28);
  assert.equal(magicSpellIndex(at(7, 0, 0)), null);
  assert.equal(magicSpellIndex(at(0, 0, 3)), null);
  assert.equal(magicSpellIndex(at(-1, 0, 0)), null);
  assert.equal(magicSpellIndex(at(6, 12, 0)), null);
  assert.equal(magicSpellIndex(at(0, null, 0)), null);
  assert.equal(magicSpellIndex(null), null);
});

test('magicSpellStep: rows to the page end, then scroll; never past an edge', () => {
  assert.deepEqual(magicSpellStep(at(5, 0, 0), 'down'), at(6, 0, 0));
  assert.deepEqual(magicSpellStep(at(6, 0, 0), 'down'), at(6, 1, 0));
  assert.deepEqual(magicSpellStep(at(0, 2, 1), 'up'), at(0, 1, 1));
  assert.deepEqual(magicSpellStep(at(3, 0, 1), 'right'), at(3, 0, 2));
  assert.throws(() => magicSpellStep(at(0, 0, 0), 'up'), RangeError);
  assert.throws(() => magicSpellStep(at(0, 0, 2), 'right'), RangeError);
  assert.throws(() => magicSpellStep(at(6, 11, 0), 'down'), RangeError);
  assert.throws(() => magicSpellStep(at(0, 0, 0), 'circle'), RangeError);
});

test('magicSpellPlan: the #351 41a moves (Right, Right; nine Downs) come out as planned', () => {
  const p = magicSpellPlan(at(0, 0, 0), 2);
  assert.deepEqual(p.steps.map((s) => s.button), ['right', 'right']);
  assert.deepEqual(p.steps.map((s) => s.column), [1, 2]);
  const down = magicSpellPlan(at(0, 0, 0), 27);
  assert.equal(down.steps.length, 9);
  assert.ok(down.steps.every((s) => s.button === 'down'));
  assert.deepEqual(down.steps.map((s) => [s.row, s.offset]), [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [6, 1], [6, 2], [6, 3]]);
  assert.equal(down.steps.at(-1).expect, 27);
});

test('magicSpellPlan: vertical first, then horizontal; no presses when already there', () => {
  const p = magicSpellPlan(at(6, 2, 2), 1);
  assert.deepEqual(p.steps.map((s) => s.button), ['up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'left']);
  assert.deepEqual(p.steps.at(-1), { button: 'left', mask: p.steps.at(-1).mask, expect: 1, row: 0, offset: 0, column: 1 });
  assert.equal(magicSpellPlan(at(0, 0, 0), 0).steps.length, 0);
  assert.equal(p.from, 26);
  assert.equal(p.to, 1);
  assert.equal(p.wraps, false);
  assert.deepEqual(p.start, at(6, 2, 2));
});

test('magicSpellPlan: bad input throws RangeError', () => {
  assert.throws(() => magicSpellPlan(at(7, 0, 0), 1), RangeError);
  assert.throws(() => magicSpellPlan(null, 1), RangeError);
  assert.throws(() => magicSpellPlan(at(0, 0, 0), MAGIC_GRID.entries), RangeError);
  assert.throws(() => magicSpellPlan(at(0, 0, 0), -1), RangeError);
  assert.throws(() => magicSpellPlan(at(0, 0, 0), 1.5), RangeError);
});

test('magicSpellCursor: the index, -1 for a wrong row/offset/column pair, null unread', () => {
  const p = magicSpellPlan(at(5, 0, 0), 22); // down, down (scroll), right
  assert.equal(magicSpellCursor(p, at(5, 0, 0)), 15);
  assert.equal(magicSpellCursor(p, at(6, 0, 0)), 18);
  assert.equal(magicSpellCursor(p, at(6, 1, 0)), 21);
  assert.equal(magicSpellCursor(p, at(5, 2, 0)), -1); // index 21 with the wrong row/offset pair
  assert.equal(magicSpellCursor(p, at(6, 1, 1)), 22);
  assert.equal(magicSpellCursor(p, at(0, 0, 1)), 1); // not on the plan: the executor decides
  assert.equal(magicSpellCursor(p, at(null, 0, 0)), null);
});

/**
 * A game stand-in: a press (the mask turning on) moves the cursor one frame
 * later to the next position of `path` (the plan's own, or a faulty one).
 */
function simulate(plan, path) {
  const ex = createPlanExecutor(plan);
  let cur = plan.start;
  let prev = 0;
  let pending = null;
  let k = 0;
  let out;
  for (let frame = 0; frame < 2000; frame++) {
    if (pending) { cur = pending; pending = null; }
    out = ex.step(frame, magicSpellCursor(plan, cur));
    if (out.state !== 'running') return out;
    if (out.mask && !prev) pending = path[k++];
    prev = out.mask;
  }
  return out;
}
const pathOf = (plan) => plan.steps.map((s) => ({ row: s.row, offset: s.offset, column: s.column }));

test('a spell plan runs to done when the game follows it, and fails on a wrong pair', () => {
  const plan = magicSpellPlan(at(5, 0, 0), 22); // down, down (scroll), right
  assert.equal(simulate(plan, pathOf(plan)).state, 'done');
  const faulty = pathOf(plan);
  faulty[1] = at(5, 2, 0); // index 21 again, but with the wrong row/offset pair
  const out = simulate(plan, faulty);
  assert.equal(out.state, 'failed');
  assert.equal(out.mask, 0);
});

test('magicTargetPlan: party slots 0-2, no wrap', () => {
  const p = magicTargetPlan(0, 1);
  assert.deepEqual(p.steps.map((s) => [s.button, s.expect]), [['down', 1]]);
  assert.equal(p.wraps, false);
  assert.deepEqual(magicTargetPlan(2, 0).steps.map((s) => s.button), ['up', 'up']);
  assert.throws(() => magicTargetPlan(0, 3), RangeError);
});

test('magicSpellEntries: non-empty ids in list order; labels are ids', () => {
  const ids = Array(54).fill(MAGIC_SPELL_NONE);
  ids[0] = 0; ids[1] = 1; ids[2] = 2; ids[9] = 9;
  const e = magicSpellEntries(ids);
  assert.deepEqual(e, [{ index: 0, id: 0 }, { index: 1, id: 1 }, { index: 2, id: 2 }, { index: 9, id: 9 }]);
  assert.deepEqual(magicSpellEntries(null), []);
  assert.deepEqual(magicSpellEntries([null, 3, 0xff, -1]), [{ index: 1, id: 3 }]);
  assert.equal(magicSpellLabel({ index: 9, id: 9 }, null), 'Spell #9');
  assert.equal(magicSpellLabel({ index: 9, id: 9 }, { item: ['x'] }), 'Spell #9');
  assert.equal(magicSpellLabel({ index: 1, id: 1 }, { magic: ['a', 'b'] }), 'b');
});

test('magicPageAfter: the page model #352 42e checks; anything else is unknown', async () => {
  const { magicPageAfter, MAGIC_OPEN_PAGE } = await import('../../../semantic/magic-screen.js');
  assert.equal(MAGIC_OPEN_PAGE, 'category');
  assert.equal(magicPageAfter('category', 'circle', { category: 0 }), 'list');
  assert.equal(magicPageAfter('category', 'circle', { category: 1 }), null);
  assert.equal(magicPageAfter('category', 'circle'), null);
  assert.equal(magicPageAfter('list', 'circle', { filled: true }), 'target');
  assert.equal(magicPageAfter('list', 'circle', { filled: false }), null);
  assert.equal(magicPageAfter('target', 'circle'), 'target');
  assert.equal(magicPageAfter('target', 'cross'), 'list');
  assert.equal(magicPageAfter('list', 'cross'), 'category');
  assert.equal(magicPageAfter('category', 'cross'), null);
  assert.equal(magicPageAfter('list', 'down'), 'list');
  assert.equal(magicPageAfter(null, 'down'), null);
  assert.equal(magicPageAfter('list', 'start'), null);
});

test('magicSpellOffered: only ids cast from the menu in Tier 2 (#352 42b, 42c)', async () => {
  const { magicSpellOffered, MAGIC_MENU_CAST_IDS } = await import('../../../semantic/magic-screen.js');
  assert.deepEqual([...MAGIC_MENU_CAST_IDS], [0, 1]);
  assert.equal(magicSpellOffered({ index: 0, id: 0 }), true);
  assert.equal(magicSpellOffered({ index: 1, id: 1 }), true);
  assert.equal(magicSpellOffered({ index: 2, id: 2 }), false);
  assert.equal(magicSpellOffered(null), false);
});
