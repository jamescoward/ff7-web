// Unit: the magicScreen() and magicSpells() readers (#352). Synthetic memory only.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE, EXE_USA_SHA1, MENU_OVERLAY_MAGIC, MENU_OVERLAY_MATERIA } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { magicSpellEntries } from '../../../semantic/magic-screen.js';

const GAME_STATE = 0x9c560;
const OVERLAY = 0x62dd4;
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);

function setup({ state = 5, overlay = MENU_OVERLAY_MAGIC, pick = 0, ids0 = [0, 1, 2], table = ADDRESS_TABLE } = {}) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(GAME_STATE, state, true);
  view.setUint32(OVERLAY, overlay, true);
  view.setInt8(byName('partyPick').address & 0x1fffff, pick);
  const m = byName('battleMagicId0');
  for (let n = 0; n < m.count; n++) bytes[(m.address & 0x1fffff) + n * m.stride] = n < ids0.length ? ids0[n] : 0xff;
  const backend = { readMem: (a, l) => bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l) };
  return createSemantic({ backend, exeSha1: EXE_USA_SHA1, table });
}

describe('magicScreen reader (#352)', () => {
  test('on the Magic screen: open, the picked member and the cursors', async () => {
    const r = await setup({ pick: 1 }).magicScreen();
    assert.equal(r.confirmed, true);
    assert.deepEqual(r.value, { open: true, member: 1, category: 0, spellRow: 0, spellOffset: 0, spellColumn: 0, target: 0 });
  });
  test('another overlay or outside the menu: closed', async () => {
    assert.equal((await setup({ overlay: MENU_OVERLAY_MATERIA }).magicScreen()).value.open, false);
    assert.equal((await setup({ overlay: 0 }).magicScreen()).value.open, false);
    assert.equal((await setup({ state: 1 }).magicScreen()).value.open, false);
  });
});

describe('magicSpells reader (#352)', () => {
  test('slot 0: the enabledMagic ids, 54 entries; the panel offers the non-empty ones', async () => {
    const r = await setup({ ids0: [0, 1, 2, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 9] }).magicSpells(0);
    assert.equal(r.confirmed, true);
    assert.equal(r.value.length, 54);
    assert.deepEqual(magicSpellEntries(r.value), [{ index: 0, id: 0 }, { index: 1, id: 1 }, { index: 2, id: 2 }, { index: 9, id: 9 }]);
  });
  test('an unconfirmed slot or a bad slot gives null', async () => {
    const s = setup();
    for (const slot of [1, 2]) {
      const st = byName(`battleMagicId${slot}`).status;
      const r = await s.magicSpells(slot);
      if (st === 'confirmed') assert.equal(r.confirmed, true);
      else assert.deepEqual(r, { value: null, confirmed: false });
    }
    assert.equal((await s.magicSpells(3)).value, null);
    assert.equal((await s.magicSpells(null)).value, null);
  });
});
