// Unit: the magicCursors() reader and its address entries (#351). Synthetic memory only.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE, EXE_USA_SHA1, MAGIC_SPELL_COLUMNS, MAGIC_SPELL_PAGE_ROWS, MENU_OVERLAY_MAGIC, MENU_OVERLAY_MATERIA } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { CANDIDATES, SPELL_PAGE } from './magic-cursor-scenarios.js';

const GAME_STATE = 0x9c560;
const OVERLAY = 0x62dd4;
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);
const NAMES = { category: 'magicCategoryCursor', spellColumn: 'magicSpellColumn', spellRow: 'magicSpellRow', spellOffset: 'magicSpellOffset', target: 'magicTargetCursor' };

function setup({ state = 5, overlay = MENU_OVERLAY_MAGIC, category = 0, spellColumn = 0, spellRow = 0, spellOffset = 0, target = 0 } = {}) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(GAME_STATE, state, true);
  view.setUint32(OVERLAY, overlay, true);
  view.setInt8(CANDIDATES.category & 0x1fffff, category);
  view.setInt8(CANDIDATES.spellColumn & 0x1fffff, spellColumn);
  view.setInt8(CANDIDATES.spellRow & 0x1fffff, spellRow);
  view.setInt16(CANDIDATES.spellOffset & 0x1fffff, spellOffset, true);
  view.setInt8(CANDIDATES.target & 0x1fffff, target);
  const reads = [];
  const backend = { readMem: (a, l) => { reads.push([a, l]); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
  return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1, table: ADDRESS_TABLE }), reads };
}

describe('Magic screen cursor entries (#351)', () => {
  test('the entries are the track candidates the scenarios check, confirmed by 41a/41b', () => {
    for (const [k, name] of Object.entries(NAMES)) {
      const e = byName(name);
      assert.equal(e.address, CANDIDATES[k], name);
      assert.equal(e.status, 'confirmed', name);
      assert.match(e.scenario, /save-boot-41[ab]-magic-(cursors|cast-target)\.json$/, name);
    }
    assert.equal(byName('magicSpellOffset').type, 's16');
    assert.equal(MAGIC_SPELL_PAGE_ROWS, SPELL_PAGE);
    assert.equal(MAGIC_SPELL_COLUMNS, 3);
  });
});

describe('magicCursors reader (#351)', () => {
  test('on the Magic screen: every cursor', async () => {
    const v = { category: 2, spellColumn: 1, spellRow: 6, spellOffset: 3, target: 1 };
    assert.deepEqual(await setup(v).s.magicCursors(), { value: v, confirmed: true });
    assert.deepEqual(await setup().s.magicCursors(), { value: { category: 0, spellColumn: 0, spellRow: 0, spellOffset: 0, target: 0 }, confirmed: true });
  });

  test('out-of-range values read null', async () => {
    const r = await setup({ category: 3, spellColumn: 3, spellRow: 7, spellOffset: -1, target: -1 }).s.magicCursors();
    assert.deepEqual(r.value, { category: null, spellColumn: null, spellRow: null, spellOffset: null, target: null });
  });

  test('another overlay: nulls, and the overlay variables are not read', async () => {
    const { s, reads } = setup({ overlay: MENU_OVERLAY_MATERIA, category: 1 });
    const r = await s.magicCursors();
    assert.deepEqual(r.value, { category: null, spellColumn: null, spellRow: null, spellOffset: null, target: null });
    assert.equal(r.reason, 'not the Magic screen');
    assert.deepEqual(reads, [[0x8009c560, 2], [0x80062dd4, 4]]);
  });

  test('not in the menu: nulls, and only gameState is read', async () => {
    const { s, reads } = setup({ state: 1 });
    const r = await s.magicCursors();
    assert.equal(r.reason, 'not in menu');
    assert.deepEqual(reads, [[0x8009c560, 2]]);
  });

  test('a failed read reports confirmed false', async () => {
    const backend = { readMem: () => { throw new Error('gone'); } };
    const r = await createSemantic({ backend, exeSha1: EXE_USA_SHA1, table: ADDRESS_TABLE }).magicCursors();
    assert.equal(r.confirmed, false);
  });
});
