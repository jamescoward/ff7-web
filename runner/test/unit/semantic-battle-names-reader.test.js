// Unit: the battleCommands() and partyName() readers (#391). Synthetic memory
// and author-made name bytes only; no game text.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  ADDRESS_TABLE, BATTLE_COMMAND_CELLS, BATTLE_COMMAND_IDS, CHARACTER_NAME_BYTES, CHARACTER_RECORD_SIZE, EXE_USA_SHA1,
} from '../../../semantic/addresses.js';
import { decodeFf7Text } from '../../../semantic/game-text.js';
import { createSemantic } from '../../../semantic/layer.js';

const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);
const off = (a) => a & 0x1fffff;
const enc = (s) => [...s].map((c) => c.charCodeAt(0) - 0x20).concat([0xff]);
const NAMES = ['battleCommandId0', 'battleCommandId1', 'battleCommandId2', 'characterName'];

/** The address table with the #391 entries marked confirmed, as Tier 2 would. */
const confirmedTable = () => ({
  ...ADDRESS_TABLE,
  entries: ADDRESS_TABLE.entries.map((e) => (NAMES.includes(e.name) ? { ...e, status: 'confirmed' } : e)),
});

/** The address table with the #391 entries set back to hypothesis (#391 part 2: the shipped ones are confirmed). */
const hypothesisTable = () => ({
  ...ADDRESS_TABLE,
  entries: ADDRESS_TABLE.entries.map((e) => (NAMES.includes(e.name) ? { ...e, status: 'hypothesis' } : e)),
});

function setup({ party = [0, 1, 2], cells = {}, names = {}, table = confirmedTable() } = {}) {
  const bytes = new Uint8Array(0x200000);
  party.forEach((id, i) => { bytes[off(byName(`partySlot${i}`).address)] = id; });
  for (let slot = 0; slot < 3; slot++) {
    const e = byName(`battleCommandId${slot}`);
    const ids = cells[slot] ?? [];
    for (let n = 0; n < e.count; n++) bytes[off(e.address) + n * e.stride] = n < ids.length ? ids[n] : 0xff;
  }
  const nm = byName('characterName');
  for (const [record, b] of Object.entries(names)) bytes.set(b, off(nm.address) + Number(record) * nm.stride);
  const backend = { readMem: (a, l) => bytes.subarray(off(a), off(a) + l) };
  return createSemantic({ backend, exeSha1: EXE_USA_SHA1, table });
}

describe('#391 address entries', () => {
  test('battleCommandId<slot>: g_ActiveCharacters[slot] + 0x4C, 16 cells of 6 bytes', () => {
    for (const slot of [0, 1, 2]) {
      const e = byName(`battleCommandId${slot}`);
      assert.equal(e.address, 0x8009d84c + slot * 0x440 + 0x4c);
      assert.equal(e.stride, 6);
      assert.equal(e.count, BATTLE_COMMAND_CELLS);
      assert.equal(e.type, 'u8');
    }
    assert.deepEqual(BATTLE_COMMAND_IDS, { attack: 1, magic: 2, summon: 3, item: 4 });
  });
  test('characterName: savemap record + 0x10, one per record, 12 bytes', () => {
    const e = byName('characterName');
    assert.equal(e.address, 0x8009c6e4 + 0x54 + 0x10);
    assert.equal(e.stride, CHARACTER_RECORD_SIZE);
    assert.equal(e.count, 9);
    assert.equal(CHARACTER_NAME_BYTES, 12);
    // The name ends before the weapon byte (record + 0x1C).
    assert.equal(0x10 + CHARACTER_NAME_BYTES, byName('characterWeapon').address - (0x8009c6e4 + 0x54));
  });
});

describe('battleCommands reader (#391)', () => {
  test('the shipped table reads all three slots and names (entries confirmed in Tier 2)', async () => {
    for (const n of NAMES) assert.equal(byName(n).status, 'confirmed', n);
    const s = setup({ table: ADDRESS_TABLE, cells: { 1: [1, 2, 0xff, 4] }, names: { 1: enc('Nib') } });
    assert.deepEqual((await s.battleCommands(1)).value.slice(0, 4), [1, 2, null, 4]);
    assert.equal(decodeFf7Text((await s.partyName(1)).value).text, 'Nib');
  });
  test('16 cells per slot, 0xFF as null', async () => {
    const s = setup({ cells: { 0: [1, 0xff, 0xff, 4], 2: [1, 2, 0xff, 4, 7] } });
    const r0 = await s.battleCommands(0);
    assert.equal(r0.confirmed, true);
    assert.equal(r0.value.length, 16);
    assert.deepEqual(r0.value.slice(0, 4), [1, null, null, 4]);
    assert.ok(r0.value.slice(4).every((v) => v === null));
    assert.deepEqual((await s.battleCommands(2)).value.slice(0, 5), [1, 2, null, 4, 7]);
  });
  test('an unconfirmed entry, or a slot out of range, gives null', async () => {
    const s = setup({ table: hypothesisTable(), cells: { 0: [1] } });
    for (const slot of [0, 1, 2]) assert.deepEqual(await s.battleCommands(slot), { value: null, confirmed: false });
    const c = setup();
    assert.equal((await c.battleCommands(3)).value, null);
    assert.equal((await c.battleCommands(-1)).value, null);
  });
});

describe('partyName reader (#391)', () => {
  test('the 12 bytes of the record in each party slot, decodable on the device', async () => {
    const s = setup({ party: [2, 0, 0xff], names: { 0: enc('Nib'), 2: enc('Quillon') } });
    const r = await s.partyName(0);
    assert.equal(r.confirmed, true);
    assert.equal(r.value.length, CHARACTER_NAME_BYTES);
    assert.equal(decodeFf7Text(r.value).text, 'Quillon');
    assert.equal(decodeFf7Text((await s.partyName(1)).value).text, 'Nib');
    assert.deepEqual(await s.partyName(2), { value: null, confirmed: true, reason: 'empty slot' });
  });
  test('a character with no record, an unconfirmed entry, or a bad slot: null', async () => {
    assert.deepEqual(await setup({ party: [9, 0, 1] }).partyName(0), { value: null, confirmed: true, reason: 'no record' });
    const plain = setup({ table: hypothesisTable(), names: { 0: enc('Nib') } });
    assert.deepEqual(await plain.partyName(0), { value: null, confirmed: false });
    assert.equal((await setup().partyName(3)).value, null);
  });
});
