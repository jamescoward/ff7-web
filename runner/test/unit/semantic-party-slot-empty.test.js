// Unit: the empty party slot value (#334). PARTY_SLOT_EMPTY is exported once
// from semantic/layer.js, appears in semantic/layer.json, and party(),
// partyStatus() and equipment() treat it as an empty slot on synthetic
// memory. No core, no game data.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { makeTable } from '../../../semantic/addresses.js';
import { CHARACTER_RECORD_COUNT, createSemantic, PARTY_SLOT_EMPTY } from '../../../semantic/layer.js';

const RAM_SIZE = 0x200000;
const HASH = 'c'.repeat(40);
const SLOTS = 0x80001030;

function backend(party) {
  const bytes = new Uint8Array(RAM_SIZE);
  party.forEach((id, i) => { bytes[(SLOTS + i) & 0x1fffffff] = id; });
  return { readMem: (addr, len) => bytes.slice(addr & 0x1fffffff, (addr & 0x1fffffff) + len) };
}

const table = () => makeTable(HASH, [0, 1, 2].map((i) => ({
  name: `partySlot${i}`,
  address: SLOTS + i,
  type: 'u8',
  meaning: 'synthetic',
  source: 'unit test',
  status: 'confirmed',
  scenario: 'harness/scenarios/synthetic.json',
})));

const layerOn = (party) => createSemantic({ backend: backend(party), exeSha1: HASH, table: table() });

describe('PARTY_SLOT_EMPTY (#334)', () => {
  test('is 0xFF, and layer.json carries it', () => {
    assert.equal(PARTY_SLOT_EMPTY, 0xff);
    const json = JSON.parse(readFileSync(new URL('../../../semantic/layer.json', import.meta.url), 'utf8'));
    assert.equal(json.PARTY_SLOT_EMPTY, PARTY_SLOT_EMPTY);
    assert.equal(json.CHARACTER_RECORD_COUNT, CHARACTER_RECORD_COUNT);
    assert.equal(json.CHARACTER_RECORDS, undefined, 'the count was renamed so it no longer shares a name with addresses.js');
  });

  test('party() reads an empty slot as null', async () => {
    assert.deepEqual(await layerOn([0, PARTY_SLOT_EMPTY, 2]).party(), { value: [0, null, 2], confirmed: true });
  });

  test('partyStatus() and equipment() report an empty slot', async () => {
    const layer = layerOn([0, 1, PARTY_SLOT_EMPTY]);
    const empty = { value: null, confirmed: true, reason: 'empty slot' };
    assert.deepEqual(await layer.partyStatus(2), empty);
    assert.deepEqual(await layer.equipment(2), empty);
  });

  test('a value just below it is a character ID, not an empty slot', async () => {
    const layer = layerOn([PARTY_SLOT_EMPTY - 1, 0, 0]);
    assert.deepEqual(await layer.party(), { value: [0xfe, 0, 0], confirmed: true });
    assert.equal((await layer.equipment(0)).reason, 'no record');
  });
});
