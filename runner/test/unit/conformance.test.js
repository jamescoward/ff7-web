// Unit (#318): replay every language-neutral conformance fixture
// (runner/test/conformance/*.json) against today's JS, check the files are
// what the generator writes, and check a planted wrong value is caught.
// Synthetic memory only; no core, no game data.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { build } from '../../../tools/conformance/generate.js';
import { replayCase } from '../conformance/replay.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../conformance');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const load = (f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));

/** Expected outputs of a case, in replayCase's shape. */
const expected = (c) => (c.kind === 'pure' ? c.expect : c.steps.map((s) => s.expect));

describe('conformance fixtures (#318)', () => {
  test('the fixture files exist and are what tools/conformance/generate.js writes (--check)', async () => {
    const files = await build();
    assert.deepEqual(FILES, Object.keys(files).sort());
    for (const f of FILES) assert.equal(readFileSync(path.join(DIR, f), 'utf8'), files[f], `${f} is stale: run node tools/conformance/generate.js`);
  });

  test('every file follows the documented format', () => {
    const ids = new Set();
    for (const f of FILES) {
      const d = load(f);
      assert.equal(d.format, 1, f);
      assert.equal(d.exe, ADDRESS_TABLE.exe, f);
      assert.ok(d.cases.length > 0, f);
      for (const c of d.cases) {
        assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
        ids.add(c.id);
        assert.ok(Array.isArray(c.args), c.id);
        if (c.kind === 'pure') {
          assert.ok('expect' in c, c.id);
          continue;
        }
        assert.equal(c.kind, 'layer', c.id);
        assert.ok(c.steps.length > 0, c.id);
        for (const s of c.steps) {
          assert.ok(s.frame === null || (Number.isInteger(s.frame) && s.frame >= 0), c.id);
          assert.ok('expect' in s, c.id);
          for (const [addr, bytes] of s.mem) {
            assert.match(addr, /^0x[0-9a-f]{8}$/, c.id);
            assert.match(bytes, /^([0-9a-f]{2})+$/, c.id);
          }
        }
      }
    }
  });

  test('the fixtures cover the decoders the issue names', () => {
    const calls = new Set(FILES.flatMap((f) => load(f).cases.map((c) => c.call)));
    for (const call of ['mode', 'naming', 'party', 'partyHp', 'partyStatus', 'partyGauges', 'inventory', 'materia', 'equipment',
      'decodeItem', 'decodeMateria', 'battleInput', 'battleList', 'battleListEntries', 'menuCursor', 'itemScreen', 'saveScreen',
      'equipCursors', 'materiaCursors', 'magicCursors', 'windowColors', 'decodeWindowColors']) {
      assert.ok(calls.has(call), `no case for ${call}`);
    }
  });

  for (const f of FILES) {
    test(`${f}: every case replays to its expected output`, async () => {
      for (const c of load(f).cases) assert.deepEqual(await replayCase(c), expected(c), c.id);
    });
  }

  test('a planted wrong expected value is caught', async () => {
    const c = structuredClone(load('mode.json').cases.find((x) => x.id === 'mode-movie-advancing'));
    const good = expected(c);
    assert.deepEqual(await replayCase(c), good);
    c.steps[2].expect.value.mode = 'field';
    assert.notDeepEqual(await replayCase(c), expected(c));
    const p = structuredClone(load('inventory.json').cases.find((x) => x.id === 'decode-item-weapon'));
    p.expect.quantity += 1;
    assert.notDeepEqual(await replayCase(p), p.expect);
  });

  test('a planted wrong memory byte changes the output', async () => {
    const c = structuredClone(load('party.json').cases.find((x) => x.id === 'party-hp'));
    const good = expected(c);
    c.steps[0].mem[0] = [c.steps[0].mem[0][0], '3b01']; // partyHp0 315, not 314
    assert.notDeepEqual(await replayCase(c), good);
  });
});
