// #287 part 1: the menu window's corner colours. The save generator writes
// them, the scenario that reads them back is generated from the address
// table, and windowColors() decodes them. Synthetic memory only.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, EXE_USA_SHA1, MENU_COLOR_BYTES, MENU_COLOR_CORNERS, SAVEMAP } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { decodeWindowColors } from '../../../semantic/window-colors.js';
import { BYTES, COLORS, SAVE, windowColorScenarios } from './window-colors-scenarios.js';
import { SCENARIO_DIR, serialise } from './planner-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { buildSavemap, descriptionProblems } from '../../savegen/index.js';
import { MENU_COLORS, SAVEMAP_SIZE } from '../../savegen/layout.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAVES = path.resolve(HERE, '../../../harness/saves');
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);
const readSave = () => JSON.parse(readFileSync(path.join(SAVES, `${SAVE}.json`), 'utf8'));

describe('#287 window colours: save generator', () => {
  test('the save is valid and holds the scenario\'s four corners', () => {
    const save = readSave();
    assert.deepEqual(descriptionProblems(save), []);
    assert.deepEqual(save.windowColors, COLORS.map((c) => ({ ...c })));
    assert.deepEqual(save.party, [0, 255, 255]);
  });

  test('the generator writes R, G, B per corner at savemap 0x0048..0x0053 and nothing next to them', () => {
    const baseline = new Uint8Array(SAVEMAP_SIZE).fill(0x5a);
    const { savemap } = buildSavemap(baseline, readSave());
    assert.equal(MENU_COLORS, 0x48);
    assert.deepEqual(Array.from(savemap.subarray(0x48, 0x54)), BYTES);
    assert.equal(savemap[0x47], 0x5a);
    assert.equal(savemap[0x54], 0x5a);
  });

  test('without windowColors the baseline bytes stay', () => {
    const save = readSave();
    delete save.windowColors;
    const baseline = new Uint8Array(SAVEMAP_SIZE).fill(0x5a);
    assert.deepEqual(Array.from(buildSavemap(baseline, save).savemap.subarray(0x48, 0x54)), Array(12).fill(0x5a));
  });

  test('the schema refuses three corners, a value over 255 and an unknown key', () => {
    const bad = (windowColors) => descriptionProblems({ ...readSave(), windowColors });
    assert.notDeepEqual(bad(COLORS.slice(0, 3)), []);
    assert.notDeepEqual(bad([...COLORS.slice(0, 3), { r: 256, g: 0, b: 0 }]), []);
    assert.notDeepEqual(bad([...COLORS.slice(0, 3), { r: 1, g: 2, b: 3, a: 4 }]), []);
    assert.notDeepEqual(bad([...COLORS.slice(0, 3), { r: 1, g: 2 }]), []);
  });
});

describe('#287 window colours: address entries and scenario', () => {
  test('menuColors is g_MenuColors and savemapMenuColors the header copy at savemap + 0x48, 12 bytes each', () => {
    const mc = byName('menuColors');
    const sv = byName('savemapMenuColors');
    assert.equal(mc.address, 0x80049208);
    assert.equal(sv.address, SAVEMAP + MENU_COLORS);
    for (const e of [mc, sv]) {
      assert.equal(e.type, 'u8');
      assert.equal(e.stride, 1);
      assert.equal(e.count, MENU_COLOR_BYTES);
    }
    assert.equal(MENU_COLOR_BYTES, 3 * MENU_COLOR_CORNERS.length);
  });

  test('the 12 author-chosen bytes all differ, so an order or offset error cannot pass', () => {
    assert.equal(BYTES.length, MENU_COLOR_BYTES);
    assert.equal(new Set(BYTES).size, BYTES.length);
  });

  test('committed file equals window-colors-scenarios.js (run node runner/test/unit/window-colors-scenarios.js to fix)', () => {
    for (const s of windowColorScenarios()) {
      const file = path.join(SCENARIO_DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), serialise(s), file);
    }
  });

  test('the scenario loads as tier 2, reads every byte of both entries and checks each against the save', () => {
    for (const s of windowColorScenarios()) {
      loadScenario(JSON.parse(readFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.equal(s.boot.save, SAVE);
      for (const [prefix, name] of [['mc', 'menuColors'], ['sv', 'savemapMenuColors']]) {
        for (let i = 0; i < MENU_COLOR_BYTES; i++) {
          assert.equal(Number(s.memory[`${prefix}${i}`].addr), byName(name).address + i);
          assert.ok(s.assert.some((a) => a.expect?.mem === `${prefix}${i}` && a.expect.equals === BYTES[i]), `${prefix}${i}`);
        }
      }
    }
  });
});

describe('#287 window colours: decodeWindowColors() and windowColors()', () => {
  test('decodes 12 bytes into four corners in g_MenuColors order', () => {
    assert.deepEqual(decodeWindowColors(BYTES), COLORS.map((c) => ({ ...c })));
    assert.deepEqual(decodeWindowColors(new Uint8Array(BYTES)), COLORS.map((c) => ({ ...c })));
    assert.ok(Object.isFrozen(decodeWindowColors(BYTES)[0]));
  });

  test('anything but 12 bytes in 0-255 gives null', () => {
    assert.equal(decodeWindowColors(null), null);
    assert.equal(decodeWindowColors(BYTES.slice(0, 11)), null);
    assert.equal(decodeWindowColors([...BYTES.slice(0, 11), 256]), null);
    assert.equal(decodeWindowColors([...BYTES.slice(0, 11), 1.5]), null);
  });

  function setup(table) {
    const bytes = new Uint8Array(0x200000);
    bytes.set(BYTES, 0x49208);
    const reads = [];
    const backend = { readMem: (a, l) => { reads.push([a, l]); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
    return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1, table }), reads };
  }
  const withStatus = (status) => ({ ...ADDRESS_TABLE, entries: ADDRESS_TABLE.entries.map((e) => (e.name === 'menuColors' ? { ...e, status } : e)) });

  test('a confirmed entry gives the four corners from one 12-byte read of g_MenuColors', async () => {
    const { s, reads } = setup(withStatus('confirmed'));
    assert.deepEqual(await s.windowColors(), { value: COLORS.map((c) => ({ ...c })), confirmed: true });
    assert.deepEqual(reads, [[0x80049208, 12]]);
  });

  test('an unconfirmed entry gives null, so callers keep their defaults', async () => {
    const { s } = setup(withStatus('hypothesis'));
    assert.deepEqual(await s.windowColors(), { value: null, confirmed: false });
  });

  test('the wrong executable reads nothing', async () => {
    const bytes = new Uint8Array(0x200000);
    const reads = [];
    const s = createSemantic({ backend: { readMem: (a, l) => { reads.push(a); return bytes.subarray(0, l); } }, exeSha1: '0'.repeat(40), table: withStatus('confirmed') });
    const r = await s.windowColors();
    assert.equal(r.value, null);
    assert.deepEqual(reads, []);
  });
});
