// Tier 1 unit test for ports/3ds/host/gen-addresses.mjs (#321): the 3DS host
// app's address header must carry exactly what semantic/addresses.json says.
//   node --test ports/3ds/host/test/
// Original project code, GPL-2.0-or-later.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ADDRESSES_JSON, DEFAULT_ENTRIES, generateHeader } from '../gen-addresses.mjs';

const json = JSON.parse(readFileSync(ADDRESSES_JSON, 'utf8'));
const entry = (name) => json.ADDRESS_TABLE.entries.find((e) => e.name === name);
const hex = (n) => '0x' + n.toString(16).toUpperCase().padStart(8, '0') + 'u';

test('every default entry is in the table with its address, size, sign and status', () => {
  const h = generateHeader(json);
  DEFAULT_ENTRIES.forEach((name, i) => {
    const e = entry(name);
    assert.ok(e, name);
    const row = `{ "${name}", ${hex(e.address)}, ${json.TYPES[e.type]}, ${e.type.startsWith('s') ? 1 : 0}, ${e.status === 'confirmed' ? 1 : 0},`;
    assert.ok(h.includes(row), `${name} row: ${row}`);
    assert.match(h, new RegExp(`#define SEM_[A-Z_]+_INDEX ${i}\\n`));
  });
  assert.ok(h.includes(`#define SEM_ENTRY_COUNT ${DEFAULT_ENTRIES.length}`));
  assert.ok(h.includes(`#define SEM_EXE_SHA1 "${json.ADDRESS_TABLE.exe}"`));
});

test('the index macros main.c uses exist', () => {
  const h = generateHeader(json);
  for (const m of ['SEM_GAME_STATE_INDEX', 'SEM_PREV_GAME_STATE_INDEX', 'SEM_MOVIE_FRAME_INDEX']) assert.ok(h.includes(`#define ${m} `), m);
});

test('gameState value labels match semantic/', () => {
  const h = generateHeader(json, ['gameState']);
  for (const [v, label] of Object.entries(entry('gameState').values)) assert.ok(h.includes(`{ ${v}, "${label}" },`), label);
});

test('a missing entry or a bad type is an error, not a silent default', () => {
  assert.throws(() => generateHeader(json, ['noSuchEntry']), /no entry named noSuchEntry/);
  const bad = structuredClone(json);
  bad.ADDRESS_TABLE.entries.find((e) => e.name === 'gameState').type = 'f64';
  assert.throws(() => generateHeader(bad, ['gameState']), /unknown type/);
});

test('strings are C-escaped', () => {
  const odd = structuredClone(json);
  odd.ADDRESS_TABLE.entries.find((e) => e.name === 'gameState').values = { 1: 'a"b\\c' };
  assert.ok(generateHeader(odd, ['gameState']).includes('{ 1, "a\\"b\\\\c" },'));
});
