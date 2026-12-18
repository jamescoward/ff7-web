// #376: the Order screen's pure facts (semantic/order-screen.js) and the
// orderScreen() reader in semantic/layer.js.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  ORDER_FOCUS, ORDER_ROW, ORDER_ROW_BACK, ORDER_ROW_FRONT, ORDER_SCREEN_ACTIONS, ORDER_SLOTS,
  orderCursorPlan, orderFocusAfter, orderMemberLabel, orderMembers, orderRowLabel, orderSwapPlans, orderSwapped, orderToggled,
} from '../../../semantic/order-screen.js';
import { ADDRESS_TABLE, EXE_USA_SHA1 } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { MENUS } from '../../../semantic/menus.js';

const entry = (name) => ADDRESS_TABLE.entries.find((e) => e.name === name);

describe('semantic/order-screen.js', () => {
  test('constants: the Order row, three slots, the row values, Circle to enter and Circle, Circle to toggle', () => {
    assert.equal(ORDER_ROW, MENUS.main.labels.indexOf('Order'));
    assert.equal(ORDER_ROW, 5);
    assert.equal(ORDER_SLOTS, 3);
    assert.deepEqual([ORDER_ROW_FRONT, ORDER_ROW_BACK], [0xff, 0xfe]);
    assert.equal(ORDER_SCREEN_ACTIONS.enter.button, 'circle');
    assert.deepEqual([...ORDER_SCREEN_ACTIONS.toggle], ['circle', 'circle']);
  });

  test('orderFocusAfter: Circle enters, directions keep the party focus, Cross leaves, anything else is unknown', () => {
    const { main, party, unknown } = ORDER_FOCUS;
    assert.equal(orderFocusAfter(main, 'circle'), party);
    for (const b of ['up', 'down', 'cross', 'triangle', 'r1']) assert.equal(orderFocusAfter(main, b), main, b);
    for (const b of ['up', 'down', 'left', 'right']) assert.equal(orderFocusAfter(party, b), party, b);
    assert.equal(orderFocusAfter(party, 'cross'), main);
    for (const b of ['circle', 'triangle', 'square', 'start', 'l1']) assert.equal(orderFocusAfter(party, b), unknown, b);
    for (const b of ['circle', 'cross', 'down']) assert.equal(orderFocusAfter(unknown, b), unknown, b);
  });

  test('orderCursorPlan never crosses an end', () => {
    assert.deepEqual(orderCursorPlan(0, 2).steps.map((s) => [s.button, s.expect]), [['down', 1], ['down', 2]]);
    assert.deepEqual(orderCursorPlan(2, 0).steps.map((s) => [s.button, s.expect]), [['up', 1], ['up', 0]]);
    assert.equal(orderCursorPlan(1, 1).steps.length, 0);
    assert.throws(() => orderCursorPlan(0, 3), RangeError);
  });

  test('#387: the swap is Circle on the first member, then Circle on the second (45c)', () => {
    assert.deepEqual([...ORDER_SCREEN_ACTIONS.swap], ['circle', 'circle']);
    assert.ok(Object.isFrozen(ORDER_SCREEN_ACTIONS.swap));
  });

  test('#387: orderSwapPlans moves to the first member, then from it to the second; a == b or out of range throws', () => {
    const p = orderSwapPlans(2, 0, 1);
    assert.deepEqual(p.toFirst.steps.map((s) => [s.button, s.expect]), [['up', 1], ['up', 0]]);
    assert.equal(p.toFirst.from, 2);
    assert.deepEqual(p.toSecond.steps.map((s) => [s.button, s.expect]), [['down', 1]]);
    assert.equal(p.toSecond.from, 0);
    assert.equal(orderSwapPlans(0, 0, 2).toFirst.steps.length, 0);
    assert.deepEqual(orderSwapPlans(0, 2, 0).toSecond.steps.map((s) => s.expect), [1, 0]);
    assert.throws(() => orderSwapPlans(0, 1, 1), RangeError);
    assert.throws(() => orderSwapPlans(0, 0, 3), RangeError);
    assert.throws(() => orderSwapPlans(-1, 0, 1), RangeError);
  });

  test('#387: orderSwapped: the two slots hold each other\'s member and the third is unchanged', () => {
    assert.equal(orderSwapped([0, 1, 2], [1, 0, 2], 0, 1), true);
    assert.equal(orderSwapped([0, 1, 2], [1, 0, 2], 1, 0), true);
    assert.equal(orderSwapped([0, 1, 2], [2, 1, 0], 0, 2), true);
    assert.equal(orderSwapped([0, 1, 2], [0, 1, 2], 0, 1), false, 'no change');
    assert.equal(orderSwapped([0, 1, 2], [1, 0, 3], 0, 1), false, 'third slot changed');
    assert.equal(orderSwapped([0, 1, 2], [1, 1, 2], 0, 1), false, 'half a swap');
    assert.equal(orderSwapped([0, 1, 2], [2, 1, 0], 0, 1), false, 'other slots swapped');
    assert.equal(orderSwapped([0, null, 2], [null, 0, 2], 0, 1), false, 'an empty slot');
    assert.equal(orderSwapped([0, 0, 2], [0, 0, 2], 0, 1), false, 'the same member');
    assert.equal(orderSwapped([0, 1, 2], [1, 0, 2], 0, 0), false);
    assert.equal(orderSwapped([0, 1, 2], [1, 0, 2], 0, 3), false);
    assert.equal(orderSwapped(null, [1, 0, 2], 0, 1), false);
    assert.equal(orderSwapped([0, 1, 2], undefined, 0, 1), false);
  });

  test('orderRowLabel, orderToggled', () => {
    assert.equal(orderRowLabel(0xff), 'Front');
    assert.equal(orderRowLabel(0xfe), 'Back');
    for (const v of [0, 0xfd, null, undefined, '0xff']) assert.equal(orderRowLabel(v), null, String(v));
    assert.equal(orderToggled(0xff, 0xfe), true);
    assert.equal(orderToggled(0xfe, 0xff), true);
    assert.equal(orderToggled(0xff, 0xff), false);
    assert.equal(orderToggled(null, 0xfe), false);
    assert.equal(orderToggled(0xff, 3), false);
  });

  test('orderMembers: filled slots only, the row from the member\'s record', () => {
    const rows = [0xff, 0xfe, 0xff, 0, 0, 0, 0, 0, 0];
    assert.deepEqual(orderMembers([0, 1, 2], rows), [{ slot: 0, id: 0, row: 'Front' }, { slot: 1, id: 1, row: 'Back' }, { slot: 2, id: 2, row: 'Front' }]);
    assert.deepEqual(orderMembers([2, null, 0], rows), [{ slot: 0, id: 2, row: 'Front' }, { slot: 2, id: 0, row: 'Front' }]);
    assert.deepEqual(orderMembers([0, 1], null), [{ slot: 0, id: 0, row: null }, { slot: 1, id: 1, row: null }]);
    assert.deepEqual(orderMembers(null, rows), []);
    assert.equal(orderMemberLabel({ slot: 0, id: 1, row: 'Back' }), 'Character #1: Back');
    assert.equal(orderMemberLabel({ slot: 0, id: 1, row: null }, 'Barret'), 'Barret: —');
  });

  test('the address table: orderCursor is table 2\'s row, confirmed by 45e; characterRow names records 0 and 1', () => {
    const c = entry('orderCursor');
    assert.equal(c.address, 0x8009a0c8 + 2 * 0x12 + 0x0b);
    assert.equal(c.status, 'confirmed');
    assert.match(c.scenario, /save-boot-45e-order-cursor-sequence/);
    assert.match(entry('characterRow').source, /records 0 and 1 only/);
  });
});

const GAME_STATE = 0x9c560;
const OVERLAY = 0x62dd4;
function setup({ state = 5, overlay = 0, menuRow = ORDER_ROW, cursor = 1, rows = [0xff, 0xfe, 0xff] } = {}) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(GAME_STATE, state, true);
  view.setUint32(OVERLAY, overlay, true);
  view.setInt8(entry('menuCursor').address & 0x1fffff, menuRow);
  view.setInt8(entry('orderCursor').address & 0x1fffff, cursor);
  const row = entry('characterRow');
  for (let i = 0; i < row.count; i++) bytes[(row.address & 0x1fffff) + i * row.stride] = rows[i] ?? 0xff;
  const backend = { readMem: (a, l) => bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l) };
  return createSemantic({ backend, exeSha1: EXE_USA_SHA1 });
}

describe('orderScreen() reader (#376)', () => {
  test('on the Order row: the cursor and every record\'s row', async () => {
    const r = await setup().orderScreen();
    assert.equal(r.confirmed, true);
    assert.equal(r.value.onOrderRow, true);
    assert.equal(r.value.cursor, 1);
    assert.equal(r.value.rows.length, entry('characterRow').count);
    assert.deepEqual(r.value.rows.slice(0, 3), [0xff, 0xfe, 0xff]);
  });

  test('off the Order row, with an overlay, or outside the menu: onOrderRow false', async () => {
    for (const opts of [{ menuRow: 4 }, { overlay: 5 }, { state: 1 }]) {
      const r = await setup(opts).orderScreen();
      assert.equal(r.value.onOrderRow, false, JSON.stringify(opts));
    }
  });

  test('a cursor out of 0-2 reads null', async () => {
    for (const cursor of [3, -1]) assert.equal((await setup({ cursor }).orderScreen()).value.cursor, null, String(cursor));
  });
});
