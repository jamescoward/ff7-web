// Unit (no browser): #403, the panel faults from the owner's device test.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { createDragRun } from '../js/drag-run.js';
import { createFieldDrag, RUN_DISTANCE } from '../js/field-drag.js';
import { PAD } from '../js/pad.js';
import { battleListLabel } from '../js/semantic/battle-lists.js';
import { battleCommandEmpty } from '../js/semantic/battle-panel.js';
import { BATTLE_PANEL_ACTIONS, dragMayRun } from '../js/semantic/controls.js';

const mode = (m, confirmed = true) => ({ value: { mode: m }, confirmed });

describe('drag-to-run guard', () => {
  test('dragMayRun: only a confirmed menu or battle stops running', () => {
    for (const m of ['menu', 'battle']) {
      assert.equal(dragMayRun(mode(m)), false, m);
      assert.equal(dragMayRun(mode(m, false)), true, `${m} unconfirmed`);
    }
    for (const m of ['field', 'world', 'movie', 'minigame', 'unknown']) assert.equal(dragMayRun(mode(m)), true, m);
    assert.equal(dragMayRun(null), true);
    assert.equal(dragMayRun({ value: null, confirmed: true }), true);
  });

  test('a long drag keeps its direction without Cross, also when stopped mid-drag', () => {
    const drag = createFieldDrag();
    assert.equal(drag.move(0, RUN_DISTANCE), PAD.down | PAD.cross);
    assert.equal(drag.setRun(false), PAD.down);
    assert.equal(drag.move(0, RUN_DISTANCE + 5), PAD.down);
    drag.release();
    assert.equal(drag.move(RUN_DISTANCE, 0), PAD.right);
    drag.setRun(true);
    assert.equal(drag.move(RUN_DISTANCE + 1, 0), PAD.right | PAD.cross);
  });

  test('polls only with drag-to-walk shown and the gate open; a failed read changes nothing', async () => {
    const runs = [];
    const controls = { mode: 'field', setRun: (on) => runs.push(on) };
    const timers = { setInterval: () => ({}), clearInterval() {} };
    let sample = mode('menu');
    let reads = 0;
    const guard = createDragRun({ controls, timers });
    guard.setSource({ async mode() { reads++; if (sample instanceof Error) throw sample; return sample; } });
    await guard.tick();
    assert.equal(reads, 0, 'gate closed');
    guard.setGate({ active: true });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(runs, [false]);
    sample = new Error('read failed');
    await guard.tick();
    assert.deepEqual(runs, [false]);
    sample = mode('field');
    await guard.tick();
    assert.deepEqual(runs, [false, true]);
    controls.mode = 'gamepad';
    const n = reads;
    await guard.tick();
    assert.equal(reads, n, 'the classic pad is shown');
    guard.setGate({ active: false });
    assert.equal(guard.running, false);
    assert.equal(runs.at(-1), true, 'the gate closing restores running');
  });
});

test('battleCommandEmpty: only confirmed empty cells, and never the whole menu', () => {
  assert.deepEqual(battleCommandEmpty([1, 2, null, 4, null]), [false, false, true, false]);
  assert.deepEqual(battleCommandEmpty(null), [false, false, false, false]);
  assert.deepEqual(battleCommandEmpty(Array(16).fill(null)), [false, false, false, false]);
});

test('battleListLabel: item names from tables, IDs without; spells stay IDs', () => {
  const e = { index: 0, count: 23, item: { index: 0, kind: 'item', number: 0 } };
  assert.equal(battleListLabel('item', e), 'item #0 ×23');
  assert.equal(battleListLabel('item', e, { item: ['Snack'] }), 'Snack ×23');
  assert.equal(battleListLabel('item', { ...e, item: { index: 3, kind: 'item', number: 3 } }, { item: ['Snack'] }), 'item #3 ×23');
  assert.equal(battleListLabel('magic', { index: 0, id: 2 }, { item: ['Snack'] }), 'Spell #2');
});

test('Cross goes back from targeting and lists, as save-boot-50a presses it', () => {
  assert.equal(BATTLE_PANEL_ACTIONS.back.button, 'cross');
  assert.deepEqual({ ...BATTLE_PANEL_ACTIONS.listBack }, { id: 'listBack', label: 'Back ✕', button: 'cross', when: 'list' });
  const s = JSON.parse(readFileSync(new URL('../../harness/scenarios/save-boot-50a-battle-cross-back.json', import.meta.url)));
  assert.equal(s.input.filter((i) => i.buttons?.includes('cross')).length, 3);
});
