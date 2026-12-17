// Unit: the Status screen for a native panel (#354): the statusMember entry,
// the statusScreen() reader (synthetic memory only) and semantic/status-screen.js.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE, EXE_USA_SHA1, MENU_OVERLAY_MAGIC, MENU_OVERLAY_STATUS } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { STATUS_SCREEN_ACTIONS, statusMemberTitle, statusPanelLines } from '../../../semantic/status-screen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const GAME_STATE = 0x9c560;
const OVERLAY = 0x62dd4;
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);

function setup({ state = 5, overlay = MENU_OVERLAY_STATUS, member = 0, table = ADDRESS_TABLE } = {}) {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  view.setInt16(GAME_STATE, state, true);
  view.setUint32(OVERLAY, overlay, true);
  view.setInt8(0x801d1e1c & 0x1fffff, member);
  const backend = { readMem: (a, l) => bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l) };
  return createSemantic({ backend, exeSha1: EXE_USA_SHA1, table });
}

describe('statusMember entry (#353, #354)', () => {
  test('0x801D1E1C, s8, confirmed by an existing Tier 2 scenario', () => {
    const e = byName('statusMember');
    assert.equal(e.address, 0x801d1e1c);
    assert.equal(e.type, 's8');
    assert.equal(e.status, 'confirmed');
    assert.equal(e.scenario, 'harness/scenarios/save-boot-43d-status-r1-next.json');
    assert.ok(existsSync(path.join(ROOT, e.scenario)), e.scenario);
  });
});

describe('statusScreen reader (#354)', () => {
  test('on the Status screen: open, with the member read back', async () => {
    for (const member of [0, 1, 2]) {
      const r = await setup({ member }).statusScreen();
      assert.deepEqual(r, { value: { open: true, member }, confirmed: true });
    }
  });
  test('an out-of-range member byte reads null; the screen is still open', async () => {
    for (const member of [3, -1, 0x7f]) assert.deepEqual((await setup({ member }).statusScreen()).value, { open: true, member: null });
  });
  test('another overlay, no overlay, or outside the menu: closed, member not read', async () => {
    assert.deepEqual((await setup({ overlay: MENU_OVERLAY_MAGIC, member: 1 }).statusScreen()).value, { open: false, member: null });
    assert.deepEqual((await setup({ overlay: 0, member: 1 }).statusScreen()).value, { open: false, member: null });
    assert.deepEqual((await setup({ state: 1, member: 1 }).statusScreen()).value, { open: false, member: null });
  });
  test('with statusMember not confirmed, the member is null', async () => {
    const table = { ...ADDRESS_TABLE, entries: ADDRESS_TABLE.entries.map((e) => (e.name === 'statusMember' ? { ...e, status: 'hypothesis' } : e)) };
    assert.deepEqual((await setup({ member: 2, table }).statusScreen()).value, { open: true, member: null });
  });
});

describe('semantic/status-screen.js (#354)', () => {
  test('only R1 and L1 are sent', () => {
    assert.deepEqual(Object.values(STATUS_SCREEN_ACTIONS).map((a) => a.button).sort(), ['l1', 'r1']);
  });
  test('lines from confirmed values, ids without names', () => {
    const lines = statusPanelLines(
      { hp: 300, maxHp: 450, mp: 20, maxMp: 54, limit: 100, atb: null },
      { record: 0, weapon: 1, armor: 2, accessory: null, weaponMateria: [{ id: 53, ap: 40000 }, null], armorMateria: [null] },
    );
    assert.deepEqual(lines.map((l) => [l.label, l.text]), [
      ['HP', '300/450'], ['MP', '20/54'], ['Limit', '100/255'],
      ['Weapon', '#1'], ['Armor', '#2'], ['Accessory', 'none'],
      ['Weapon materia', '#53, —'], ['Armor materia', '—'],
    ]);
  });
  test('names from the player\'s own tables when given', () => {
    const names = { weapon: ['W0', 'Sword'], materia: Object.assign([], { 53: 'Heal' }) };
    const lines = statusPanelLines(null, { weapon: 1, armor: 0, accessory: 3, weaponMateria: [{ id: 53, ap: 1 }], armorMateria: [] }, names);
    assert.deepEqual(lines.map((l) => l.text), ['Sword', '#0', '#3', 'Heal']);
  });
  test('unconfirmed or failed values are left out, not guessed', () => {
    assert.deepEqual(statusPanelLines(null, null), []);
    const lines = statusPanelLines({ hp: 10, maxHp: null, mp: null, maxMp: 5, limit: null, atb: null }, { weapon: null, armor: 4, accessory: undefined });
    assert.deepEqual(lines.map((l) => [l.key, l.text]), [['hp', '10'], ['armor', '#4']]);
  });
  test('title', () => {
    assert.equal(statusMemberTitle(1, 2), 'Status: slot 2 (character #2)');
    assert.equal(statusMemberTitle(0, null), 'Status: slot 1');
    assert.equal(statusMemberTitle(null, 1), 'Status');
  });
});
