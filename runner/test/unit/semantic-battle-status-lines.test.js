// Tier 1: battleStatusLines() and gaugeNumber() (#392), the battle status
// lines for the command panel, over synthetic partyStatus results.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { battleStatusLines, gaugeNumber, partyGauges } from '../../../semantic/party-gauges.js';

const ok = (value) => ({ value, confirmed: true });
const S0 = { hp: 271, maxHp: 314, mp: 41, maxMp: 54, limit: 100, atb: 0x8000 };
const S1 = { hp: 300, maxHp: 333, mp: 20, maxMp: 27, limit: 255, atb: 0xffff };
const S2 = { hp: 222, maxHp: 250, mp: 33, maxMp: 44, limit: 0, atb: 0 };

test('gaugeNumber: value/max, or null', () => {
  assert.equal(gaugeNumber(partyGauges(S0).hp), '271/314');
  assert.equal(gaugeNumber(partyGauges(S0).mp), '41/54');
  assert.equal(gaugeNumber(null), null);
  assert.equal(gaugeNumber({ fraction: 1 }), null);
});

test('the acting slot gets the header, the others compact lines in slot order', () => {
  const { header, lines } = battleStatusLines([ok(S0), ok(S1), ok(S2)], 1);
  assert.equal(header.slot, 1);
  assert.deepEqual(header.hp, { text: '300/333', fraction: 300 / 333 });
  assert.deepEqual(header.mp, { text: '20/27', fraction: 20 / 27 });
  assert.deepEqual(header.atb, { fraction: 1, full: true });
  assert.deepEqual(header.limit, { fraction: 1, full: true });
  assert.deepEqual(lines.map((l) => l.slot), [0, 2]);
  assert.deepEqual(lines[0].atb, { fraction: 0x8000 / 0xffff, full: false });
  assert.deepEqual(lines[1].limit, { fraction: 0, full: false });
});

test('no acting slot (between menus): no header, every slot a compact line', () => {
  for (const active of [null, undefined, 'x', 1.5]) {
    const r = battleStatusLines([ok(S0), ok(S1), ok(S2)], active);
    assert.equal(r.header, null);
    assert.deepEqual(r.lines.map((l) => l.slot), [0, 1, 2]);
  }
});

test('unconfirmed, empty and missing results give no line; null values give null parts', () => {
  const r = battleStatusLines([
    ok({ ...S0, mp: null, atb: null }),
    { value: null, confirmed: true, reason: 'empty slot' },
    { value: S2, confirmed: false },
  ], 0);
  assert.equal(r.header.slot, 0);
  assert.equal(r.header.mp, null);
  assert.equal(r.header.atb, null);
  assert.equal(r.header.hp.text, '271/314');
  assert.deepEqual(r.lines, []);
  // The acting slot has no line: no header, the others still listed.
  const r2 = battleStatusLines([null, ok(S1), ok({ hp: null, maxHp: null, mp: null, maxMp: null, limit: null, atb: null })], 0);
  assert.equal(r2.header, null);
  assert.deepEqual(r2.lines.map((l) => l.slot), [1]);
  assert.deepEqual(battleStatusLines(null, 0), { header: null, lines: [] });
});
