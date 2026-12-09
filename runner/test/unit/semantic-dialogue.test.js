// Unit: the dialogue() reader (#108). Synthetic memory only.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE, DIALOG_STATE_ENTRIES, EXE_USA_SHA1, FIELD_ASK, decodeAsk, makeTable, validateTable } from '../../../semantic/addresses.js';
import { dialogueTapButton } from '../../../semantic/controls.js';
import { createSemantic } from '../../../semantic/layer.js';

const STATE = 0x832a0; // g_WindowData[0].state, 0x80083274 + 0x2C
const POINTER = 0x8328e; // + 0x1A pointerEnabled
const POINTER_Y = 0x8329a; // + 0x26 pointerY

/** The shipped table with the pointer entries marked confirmed, as #168 will. */
const POINTER_CONFIRMED = makeTable(EXE_USA_SHA1, ADDRESS_TABLE.entries.map((e) => {
  const { exe, ...rest } = e;
  return e.name === 'dialogPointer' || e.name === 'dialogPointerY' ? { ...rest, status: 'confirmed', scenario: 'synthetic' } : rest;
}));

function setup({ state, pointer = 0, pointerY = 0, table = ADDRESS_TABLE }) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(STATE, state, true);
  bytes[POINTER] = pointer;
  view.setInt16(POINTER_Y, pointerY, true);
  const reads = [];
  const backend = { readMem: (a, l) => { reads.push([a, l]); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
  return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1, table }), reads };
}

describe('dialogue reader', () => {
  test('the shipped table validates and has the three window entries', () => {
    validateTable(ADDRESS_TABLE);
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    assert.equal(byName.dialogState.address, 0x800832a0);
    assert.equal(byName.dialogPointer.address, 0x8008328e);
    assert.equal(byName.dialogPointerY.address, 0x8008329a);
  });

  test('closed window: not open, not waiting, no choice, and reads only the window states (0, and 1 since #224)', async () => {
    const { s, reads } = setup({ state: 0, pointer: 1, pointerY: 22 });
    const r = await s.dialogue();
    assert.deepEqual(r.value, { open: false, waiting: false, choice: null });
    assert.deepEqual(reads, [[0x800832a0, 2], [0x800832d0, 2]]);
  });

  test('typing (2) and closing (7) are open but not waiting', async () => {
    for (const state of [1, 2, 3, 7, 8, 9]) {
      const { s } = setup({ state, pointer: 1, pointerY: 22 });
      assert.deepEqual((await s.dialogue()).value, { open: true, waiting: false, choice: null }, `state ${state}`);
    }
  });

  test('text done (6) with no pointer is a plain message waiting for Circle', async () => {
    const { s } = setup({ state: 6, pointer: 0, pointerY: 0 });
    assert.deepEqual((await s.dialogue()).value, { open: true, waiting: true, choice: null });
  });

  test('the other Circle-only states count as waiting', async () => {
    for (const state of [4, 11, 13, 14]) {
      const { s } = setup({ state });
      assert.deepEqual((await s.dialogue()).value, { open: true, waiting: true, choice: null }, `state ${state}`);
    }
  });

  test('a choice waiting in state 6 (pointer entries confirmed): row from pointerY = row * 16 + 6', async () => {
    for (const [pointerY, row] of [[6, 0], [22, 1], [38, 2], [54, 3]]) {
      const { s } = setup({ state: 6, pointer: 1, pointerY, table: POINTER_CONFIRMED });
      assert.deepEqual((await s.dialogue()).value, { open: true, waiting: true, choice: { row, first: null, last: null } });
    }
  });

  test('with the shipped table the pointer entries are confirmed (#168), so a waiting choice reports its row', async () => {
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    assert.equal(byName.dialogPointer.status, 'confirmed');
    assert.equal(byName.dialogPointerY.status, 'confirmed');
    // Tier 2 (save-boot-37a/b-choice-kalm-8): pointerY 22 when the choice opens (row 1), 38 after Down (row 2).
    for (const [pointerY, row] of [[22, 1], [38, 2]]) {
      const { s } = setup({ state: 6, pointer: 1, pointerY });
      assert.deepEqual(await s.dialogue(), { value: { open: true, waiting: true, choice: { row, first: null, last: null } }, confirmed: true });
    }
    // A plain message (pointer 0) still reports no choice.
    const { s } = setup({ state: 6, pointer: 0, pointerY: 22 });
    assert.deepEqual((await s.dialogue()).value, { open: true, waiting: true, choice: null });
  });

  test('the pointer is ignored outside state 6 (it blinks while closing)', async () => {
    const { s, reads } = setup({ state: 7, pointer: 1, pointerY: 22, table: POINTER_CONFIRMED });
    assert.deepEqual((await s.dialogue()).value, { open: true, waiting: false, choice: null });
    assert.deepEqual(reads, [[0x800832a0, 2], [0x800832d0, 2]]);
  });

  test('confirmed: closed (0) and done (6) are confirmed values (#108); typing (2) is not', async () => {
    assert.equal((await setup({ state: 0 }).s.dialogue()).confirmed, true);
    assert.equal((await setup({ state: 6 }).s.dialogue()).confirmed, true);
    assert.equal((await setup({ state: 2 }).s.dialogue()).confirmed, false);
  });

  test('is inactive with the gate off', async () => {
    const s = createSemantic({ backend: { readMem() { throw new Error('must not read'); } }, exeSha1: null });
    assert.equal((await s.dialogue()).reason, 'inactive');
  });

  test('a failed read gives value null', async () => {
    const s = createSemantic({ backend: { readMem() { throw new Error('boom'); } }, exeSha1: EXE_USA_SHA1 });
    const r = await s.dialogue();
    assert.equal(r.value, null);
    assert.equal(r.reason, 'read failed');
  });
});

// #224: windows 1-3. Window 1's state is g_WindowData[1].state, one 0x30
// record after window 0's.
const STATE1 = STATE + 0x30;
const withStatus = (statuses) => makeTable(EXE_USA_SHA1, ADDRESS_TABLE.entries.map((e) => {
  const { exe, ...rest } = e;
  if (!(e.name in statuses)) return rest;
  if (statuses[e.name] === 'hypothesis') { const { scenario, confirmedValues, ...h } = rest; return { ...h, status: 'hypothesis' }; }
  return { ...rest, status: 'confirmed', scenario: 'synthetic', confirmedValues: { 0: 'synthetic', 6: 'synthetic' } };
}));
const WINDOW1_CONFIRMED = withStatus({ dialogState1: 'confirmed', dialogState2: 'hypothesis', dialogState3: 'hypothesis' });
const WINDOW1_HYPOTHESIS = withStatus({ dialogState1: 'hypothesis', dialogState2: 'hypothesis', dialogState3: 'hypothesis' });

function setupWindows({ state0 = 0, state1 = 0, state2 = 0, table }) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(STATE, state0, true);
  view.setInt16(STATE1, state1, true);
  view.setInt16(STATE1 + 0x30, state2, true);
  const reads = [];
  const backend = { readMem: (a, l) => { reads.push([a, l]); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
  return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1, table }), reads };
}

describe('dialogue reader, windows 1-3 (#224)', () => {
  test('the window state entries are one 0x30 record apart, in DIALOG_STATE_ENTRIES order', () => {
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    assert.deepEqual(DIALOG_STATE_ENTRIES, ['dialogState', 'dialogState1', 'dialogState2', 'dialogState3']);
    DIALOG_STATE_ENTRIES.forEach((n, i) => assert.equal(byName[n].address, 0x800832a0 + i * 0x30, n));
  });

  test('window 1 waiting with window 0 closed: waiting, and window 1 is read', async () => {
    const { s, reads } = setupWindows({ state1: 6, table: WINDOW1_CONFIRMED });
    assert.deepEqual(await s.dialogue(), { value: { open: true, waiting: true, choice: null }, confirmed: true });
    assert.deepEqual(reads, [[0x800832a0, 2], [0x800832d0, 2]]);
  });

  test('window 1 typing: open, not waiting, not confirmed (only 0 and 6 are)', async () => {
    const r = await setupWindows({ state1: 2, table: WINDOW1_CONFIRMED }).s.dialogue();
    assert.deepEqual(r.value, { open: true, waiting: false, choice: null });
    assert.equal(r.confirmed, false);
  });

  test('both closed: not open, confirmed', async () => {
    assert.deepEqual(await setupWindows({ table: WINDOW1_CONFIRMED }).s.dialogue(), { value: { open: false, waiting: false, choice: null }, confirmed: true });
  });

  test('window 0 typing while window 1 waits: waiting (a tap advances window 1)', async () => {
    assert.equal((await setupWindows({ state0: 2, state1: 6, table: WINDOW1_CONFIRMED }).s.dialogue()).value.waiting, true);
  });

  test('a hypothesis window entry is not read: window 1 waiting is invisible then', async () => {
    const { s, reads } = setupWindows({ state1: 6, table: WINDOW1_HYPOTHESIS });
    assert.deepEqual((await s.dialogue()).value, { open: false, waiting: false, choice: null });
    assert.deepEqual(reads, [[0x800832a0, 2]]);
  });

  test('window 2 stays unread while it is a hypothesis, even with window 1 confirmed', async () => {
    const { s, reads } = setupWindows({ state2: 6, table: WINDOW1_CONFIRMED });
    assert.equal((await s.dialogue()).value.open, false);
    assert.ok(!reads.some(([a]) => a === 0x80083300));
  });

  test('a waiting window 1 gives the dialogue tap its Circle', async () => {
    assert.equal(dialogueTapButton(await setupWindows({ state1: 6, table: WINDOW1_CONFIRMED }).s.dialogue()), 'circle');
  });
});

// #328: a choice's option range, from the ask opcode at the script position
// of window 0's entity. Synthetic memory: an invented script section holding
// one ask-shaped record; nothing from the game.
const WINDOW_ENTITY = 0x8326c; // g_WindowToEntity[4]
const SCRIPT_PC = 0x831fc; // u16 g_FieldScriptPC[48]
const SCRIPTS = 0x9c6dc; // g_FieldScripts (pointer)
const SCRIPT_BASE = 0x80120000;
const RANGE_NAMES = ['windowEntity', 'fieldScriptPc', 'fieldScripts'];
/** The shipped table with these script entries confirmed and the other RANGE_NAMES hypotheses. */
const confirmedTable = (names) => makeTable(EXE_USA_SHA1, ADDRESS_TABLE.entries.map((e) => {
  const { exe, ...rest } = e;
  if (names.includes(e.name)) return { ...rest, status: 'confirmed', scenario: 'synthetic' };
  if (RANGE_NAMES.includes(e.name)) { const { scenario, ...h } = rest; return { ...h, status: 'hypothesis' }; }
  return rest;
}));
const RANGE_CONFIRMED = confirmedTable(RANGE_NAMES);

function setupAsk({ entity = 5, pc = 0x1234, record = [0x48, 0x00, 0x00, 0x07, 1, 3], table = RANGE_CONFIRMED, pointerY = 22, state = 6, pointer = 1, base = SCRIPT_BASE } = {}) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(STATE, state, true);
  bytes[POINTER] = pointer;
  view.setInt16(POINTER_Y, pointerY, true);
  bytes[WINDOW_ENTITY] = entity;
  if (entity < 48) view.setUint16(SCRIPT_PC + 2 * entity, pc, true);
  view.setUint32(SCRIPTS, base, true);
  const at = (base + pc) & 0x1fffff;
  if (at + record.length <= bytes.length) bytes.set(record, at);
  const reads = [];
  const backend = { readMem: (a, l) => { reads.push([a, l]); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
  return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1, table }), reads };
}

describe('dialogue choice range (#328)', () => {
  test('the shipped table has the three script entries at the reference addresses', () => {
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    assert.equal(byName.windowEntity.address, 0x8008326c);
    assert.equal(byName.windowEntity.count, 4);
    assert.equal(byName.fieldScriptPc.address, 0x800831fc);
    assert.equal(byName.fieldScriptPc.type, 'u16');
    assert.equal(byName.fieldScriptPc.count, 48);
    assert.equal(byName.fieldScripts.address, 0x8009c6dc);
    assert.equal(byName.fieldScripts.type, 'u32');
    assert.deepEqual(FIELD_ASK, { opcode: 0x48, window: 2, first: 4, last: 5, size: 6 });
  });

  test('with the shipped table the script entries are confirmed (#328, save-boot-38a/b), so a waiting choice reports its range', async () => {
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    for (const n of RANGE_NAMES) assert.equal(byName[n].status, 'confirmed', n);
    // Tier 2 at both choices: first 1, last 2; pointerY 22 at the opening, 38 on the last option.
    for (const [pointerY, row] of [[22, 1], [38, 2]]) {
      const { s } = setupAsk({ table: ADDRESS_TABLE, record: [0x48, 0x00, 0x00, 0x07, 1, 2], pointerY });
      assert.deepEqual(await s.dialogue(), { value: { open: true, waiting: true, choice: { row, first: 1, last: 2 } }, confirmed: true });
    }
  });

  test('decodeAsk: an ask for the window gives { first, last }; anything else null', () => {
    assert.deepEqual(decodeAsk(Uint8Array.of(0x48, 0, 0, 7, 1, 3), 0), { first: 1, last: 3 });
    assert.deepEqual(decodeAsk(Uint8Array.of(0x48, 0, 2, 7, 2, 2), 2), { first: 2, last: 2 });
    assert.equal(decodeAsk(Uint8Array.of(0x40, 0, 0, 7, 1, 3), 0), null, 'not the ask opcode');
    assert.equal(decodeAsk(Uint8Array.of(0x48, 0, 2, 7, 1, 3), 0), null, 'an ask for another window');
    assert.equal(decodeAsk(Uint8Array.of(0x48, 0, 0, 7, 3, 1), 0), null, 'first after last');
    assert.equal(decodeAsk(Uint8Array.of(0x48, 0, 0, 7, 1), 0), null, 'too short');
    assert.equal(decodeAsk(null, 0), null);
  });

  test('with the script entries confirmed: { row, first, last } from the ask at the owner\'s script position', async () => {
    const { s, reads } = setupAsk();
    assert.deepEqual(await s.dialogue(), { value: { open: true, waiting: true, choice: { row: 1, first: 1, last: 3 } }, confirmed: true });
    // window 0's entity, then that entity's position, then the pointer, then the 6 opcode bytes.
    assert.deepEqual(reads.slice(-4), [[0x8008326c, 1], [0x800831fc + 2 * 5, 2], [0x8009c6dc, 4], [SCRIPT_BASE + 0x1234, 6]]);
    const two = await setupAsk({ record: [0x48, 0x00, 0x00, 0x03, 2, 3], pointerY: 54 }).s.dialogue();
    assert.deepEqual(two.value.choice, { row: 3, first: 2, last: 3 });
  });

  test('first and last are null when the bytes at the position are not an ask for window 0', async () => {
    for (const record of [[0x40, 0, 0, 7, 1, 3], [0x48, 0, 1, 7, 1, 3]]) {
      assert.deepEqual((await setupAsk({ record }).s.dialogue()).value.choice, { row: 1, first: null, last: null }, record.join(','));
    }
  });

  test('first and last are null when no entity owns the window, or the entity is out of range', async () => {
    assert.deepEqual((await setupAsk({ entity: 0xff }).s.dialogue()).value.choice, { row: 1, first: null, last: null });
    assert.deepEqual((await setupAsk({ entity: 48 }).s.dialogue()).value.choice, { row: 1, first: null, last: null });
  });

  test('first and last are null when the script position is outside main RAM', async () => {
    assert.deepEqual((await setupAsk({ base: 0, pc: 0x10 }).s.dialogue()).value.choice, { row: 1, first: null, last: null });
  });

  test('first and last are null while any script entry is a hypothesis, and nothing past the pointer is read', async () => {
    for (const name of RANGE_NAMES) {
      const table = confirmedTable(RANGE_NAMES.filter((n) => n !== name));
      const { s, reads } = setupAsk({ table });
      assert.deepEqual((await s.dialogue()).value.choice, { row: 1, first: null, last: null }, `${name} a hypothesis`);
      assert.ok(!reads.some(([a]) => a === 0x8008326c || a === 0x8009c6dc), `${name}: no script reads`);
    }
  });

  test('no choice (plain message, or not in state 6): no script reads', async () => {
    for (const opts of [{ pointer: 0 }, { state: 7 }]) {
      const { s, reads } = setupAsk(opts);
      assert.equal((await s.dialogue()).value.choice, null);
      assert.ok(!reads.some(([a]) => a === 0x8008326c), JSON.stringify(opts));
    }
  });
});
