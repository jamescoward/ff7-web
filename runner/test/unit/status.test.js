// #353: the Status-screen Tier 2 scenarios are generated (the move to Status
// is the menu planner's output), and the save they load holds what the
// scenario descriptions say.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_OVERLAY_EQUIP, MENU_OVERLAY_STATUS } from '../../../semantic/addresses.js';
import { MEMBER_CANDIDATE, OVERLAY_ANY, OVERLAY_RANGE, OVERLAY_STATUS, PARTY, PICK_SLOT, PROBES, SAVE, STATUS_ROW, SWITCH_VALUES, statusScenarios } from './status-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { descriptionProblems } from '../../savegen/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAVES = path.resolve(HERE, '../../../harness/saves');
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);

describe('#353 status scenarios', () => {
  test('committed files equal status-scenarios.js (run node runner/test/unit/status-scenarios.js to fix)', () => {
    for (const s of statusScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('every scenario loads as a tier 2 scenario with at most 8 metrics', () => {
    for (const s of statusScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
  });

  test('the move to Status is four planned Downs, then Circle until any overlay id is asked for (43a-43e)', () => {
    assert.equal(STATUS_ROW, 4);
    for (const s of statusScenarios().filter((x) => !x.name.startsWith('save-boot-43f'))) {
      const rows = s.input.filter((x) => x.wait?.until?.mem === 'row0').map((x) => x.wait.until.equals);
      assert.deepEqual(rows, [0, 1, 2, 3, 4], s.name);
      const ovl = s.input.find((x) => x.wait?.until?.mem === 'menu_ovl');
      assert.deepEqual(ovl.wait.until.in, [...OVERLAY_ANY]);
      assert.deepEqual(ovl.wait.press.buttons, ['circle']);
    }
  });

  test('the overlay id expected lies after Equip (enum order) and inside the opening wait range', () => {
    assert.equal(OVERLAY_STATUS, MENU_OVERLAY_EQUIP + 1);
    assert.ok(OVERLAY_ANY[0] <= OVERLAY_STATUS && OVERLAY_STATUS <= OVERLAY_ANY[1]);
    assert.equal(OVERLAY_ANY[0], 1, 'the wait must not stop on 0 (back on the main menu)');
  });

  test('43a checks the overlay id, the savemap sample and a rerun; the probes keep the same sample', () => {
    const [open, ...probes] = statusScenarios();
    assert.ok(open.assert.some((a) => a.expect?.mem === 'menu_ovl' && a.expect.equals === OVERLAY_STATUS));
    assert.ok(open.assert.some((a) => a.sameState === 'rerun'));
    const sample = (s) => s.assert.filter((a) => a.change?.is === 'unchanged').map((a) => a.change.mem);
    assert.ok(sample(open).length >= 10);
    for (const p of probes) assert.deepEqual(sample(p), sample(open), p.name);
  });

  test('each probe presses its buttons between marks and tracks 0, 1, 2, 1 in the overlay window', () => {
    const [, shoulder, updown] = statusScenarios();
    for (const [s, presses] of [[shoulder, PROBES.shoulder], [updown, PROBES.updown]]) {
      const markAt = s.input.findIndex((x) => x.mark && /0$/.test(x.mark) && x.mark !== 'before-open');
      const after = s.input.slice(markAt).filter((x) => x.buttons).map((x) => x.buttons[0]);
      assert.deepEqual(after, presses, s.name);
      const t = s.assert.find((a) => a.track).track;
      assert.deepEqual(t.values, [...SWITCH_VALUES]);
      assert.equal(t.marks.length, presses.length + 1);
      assert.equal(Number(t.from), OVERLAY_RANGE.from);
      assert.equal(t.bytes, OVERLAY_RANGE.bytes);
      assert.equal(t.mayMiss, true);
    }
  });

  test('43d checks one R1 reads 1 with a rerun; 43e reports L1 from slot 0 raw', () => {
    const [, , , r1, l1] = statusScenarios();
    const after = (s) => s.input.slice(s.input.findIndex((x) => x.mark === 'm0')).filter((x) => x.buttons).map((x) => x.buttons[0]);
    assert.deepEqual(after(r1), ['r1']);
    assert.ok(r1.assert.some((a) => a.expect?.mem === 'stat' && a.expect.equals === 1));
    assert.ok(r1.assert.some((a) => a.sameState === 'rerun'));
    assert.deepEqual(after(l1), ['l1']);
    assert.ok(l1.assert.some((a) => a.expect?.mem === 'stat' && a.expect.in));
    assert.ok(l1.metrics.includes('stat'));
  });

  test('43f picks party slot 2 with Down on partyPick, then one Circle opens Status on that member', () => {
    const f = statusScenarios()[5];
    assert.equal(PICK_SLOT, 2);
    const rows = f.input.filter((x) => x.wait?.until?.mem === 'row0').map((x) => x.wait.until.equals);
    assert.deepEqual(rows, [0, 1, 2, 3, 4]);
    const from = f.input.findIndex((x) => x.mark === 'before-open');
    assert.deepEqual(f.input.slice(from).filter((x) => x.buttons).map((x) => x.buttons[0]), ['circle', 'circle']);
    const pick = f.input.find((x) => x.wait?.until?.mem === 'pick');
    assert.equal(pick.wait.until.equals, PICK_SLOT);
    assert.deepEqual(pick.wait.press.buttons, ['down']);
    assert.ok(f.assert.some((a) => a.expect?.mem === 'stat' && a.expect.equals === PICK_SLOT));
  });

  test('menuOverlay 5 (Status) is confirmed by 43a; the candidate is in the overlay window', () => {
    assert.equal(MENU_OVERLAY_STATUS, OVERLAY_STATUS);
    const e = byName('menuOverlay');
    assert.equal(e.values[OVERLAY_STATUS], 'status');
    assert.equal(e.confirmedValues[OVERLAY_STATUS], 'harness/scenarios/save-boot-43a-status-screen-open.json');
    assert.ok(MEMBER_CANDIDATE >= OVERLAY_RANGE.from && MEMBER_CANDIDATE < OVERLAY_RANGE.from + OVERLAY_RANGE.bytes);
    assert.equal(Number(statusScenarios()[0].memory.stat.addr), MEMBER_CANDIDATE);
  });

  test('no HP, MP, inventory or equipment value leaves the run: they are read only by change checks', () => {
    for (const s of statusScenarios()) {
      for (const m of ['hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0', 'slot0', 'slot1', 'slot2']) assert.ok(!s.metrics.includes(m), `${s.name} ${m}`);
    }
  });

  test('the save holds a party of three with different HP', () => {
    const save = JSON.parse(readFileSync(path.join(SAVES, `${SAVE}.json`), 'utf8'));
    assert.deepEqual(descriptionProblems(save), []);
    assert.deepEqual(save.party, [...PARTY]);
    const maxima = save.characters.map((c) => c.maxHp);
    assert.equal(new Set(maxima).size, 3);
  });

  test('memory names point at the address-table entries', () => {
    const [s] = statusScenarios();
    assert.equal(Number(s.memory.menu_ovl.addr), byName('menuOverlay').address);
    assert.equal(Number(s.memory.pick.addr), byName('partyPick').address);
    assert.equal(Number(s.memory.hp1.addr), byName('partyHp1').address);
    assert.equal(Number(s.memory.slot2.addr), byName('partySlot2').address);
    assert.equal(Number(s.memory.inv0.addr), byName('inventorySlot').address);
    assert.equal(Number(s.memory.wmat0.addr), byName('characterWeaponMateria').address);
  });
});
