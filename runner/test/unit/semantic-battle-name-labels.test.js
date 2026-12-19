// Unit: the battle label helpers of #391 part 2, battleCommandLabels()
// (semantic/battle-panel.js) and characterNameLabel() (semantic/game-text.js).
// Author-made names and bytes only; no game text.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { battleCommandLabels, battlePanelRows } from '../../../semantic/battle-panel.js';
import { characterNameLabel, TEXT_END } from '../../../semantic/game-text.js';

const GENERIC = battlePanelRows().map((r) => r.label);
// Author-made command names at IDs 1, 2 and 4.
const TABLES = { command: Object.assign(Array(32).fill(''), { 1: 'Poke', 2: 'Spark', 4: 'Snack' }) };
const enc = (s) => Uint8Array.from([...[...s].map((c) => c.charCodeAt(0) - 0x20), TEXT_END]);
const pad12 = (b) => { const out = new Uint8Array(12).fill(TEXT_END); out.set(b.subarray(0, 12)); return out; };

describe('battleCommandLabels (#391 part 2)', () => {
  test('row r takes the name of the command in cell r', () => {
    const ids = [1, 2, null, 4, ...Array(12).fill(null)];
    assert.deepEqual(battleCommandLabels(ids, TABLES), ['Poke', 'Spark', GENERIC[2], 'Snack']);
  });
  test('no tables, or no ids: every row keeps "Command N"', () => {
    assert.deepEqual(battleCommandLabels([1, 2, 3, 4], null), GENERIC);
    assert.deepEqual(battleCommandLabels([1, 2, 3, 4], {}), GENERIC);
    assert.deepEqual(battleCommandLabels(null, TABLES), GENERIC);
    assert.deepEqual(battleCommandLabels(undefined, TABLES), GENERIC);
    assert.deepEqual(GENERIC, ['Command 1', 'Command 2', 'Command 3', 'Command 4']);
  });
  test('per row: an empty cell, an empty name or an ID past the table falls back', () => {
    assert.deepEqual(battleCommandLabels([3, 40, 1, null], TABLES), [GENERIC[0], GENERIC[1], 'Poke', GENERIC[3]]);
    assert.deepEqual(battleCommandLabels([1], TABLES), ['Poke', ...GENERIC.slice(1)]);
  });
  test('cells past column 0 are not shown (four rows)', () => {
    assert.equal(battleCommandLabels([1, 2, 4, 1, 2, 4], TABLES).length, 4);
  });
});

describe('characterNameLabel (#391 part 2)', () => {
  test('a confirmed, decodable name is the label', () => {
    assert.equal(characterNameLabel({ value: pad12(enc('Quillon')), confirmed: true }, 'Slot 1'), 'Quillon');
    assert.equal(characterNameLabel({ value: enc('Nib'), confirmed: true }, 'Slot 2'), 'Nib');
  });
  test('anything else is the fallback', () => {
    const fb = 'Slot 3';
    assert.equal(characterNameLabel(null, fb), fb);
    assert.equal(characterNameLabel({ value: null, confirmed: true, reason: 'empty slot' }, fb), fb);
    assert.equal(characterNameLabel({ value: enc('Nib'), confirmed: false }, fb), fb);
    assert.equal(characterNameLabel({ value: [0x2e, 0xff], confirmed: true }, fb), fb, 'not a Uint8Array');
    assert.equal(characterNameLabel({ value: Uint8Array.of(0x2e, 0x2f), confirmed: true }, fb), fb, 'no end byte');
    assert.equal(characterNameLabel({ value: Uint8Array.of(0x2e, 0xe0, TEXT_END), confirmed: true }, fb), fb, 'unknown byte');
    assert.equal(characterNameLabel({ value: Uint8Array.of(TEXT_END), confirmed: true }, fb), fb, 'empty');
    assert.equal(characterNameLabel({ value: Uint8Array.of(0, 0, TEXT_END), confirmed: true }, fb), fb, 'blank');
    assert.equal(characterNameLabel({ value: Uint8Array.of(0xea, TEXT_END), confirmed: true }, fb), fb, 'name variable');
  });
});
