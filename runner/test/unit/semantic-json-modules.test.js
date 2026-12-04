// Unit (#317): every semantic/*.js module that holds plain data has a
// generated semantic/<module>.json, for code in another language
// (docs/ARCHITECTURE_SURVEY.md §8). Each file must match its module exactly;
// regenerate them with node tools/semantic-json/export.js.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { MODULES, MODULES_WITHOUT_DATA, exportsOf, outFor, renderModule, stale } from '../../../tools/semantic-json/export.js';
import { MEMORY_CARD, cardSaveFiles } from '../../../semantic/save-screen.js';
import { ITEM_QUANTITY_MASK, MATERIA_ID_MASK, decodeItem, decodeMateria } from '../../../semantic/inventory.js';
import { decodeFf7Text } from '../../../semantic/game-text.js';
import { TALK_Z } from '../../../semantic/walkmesh.js';
import { TALK_Z_LIMIT } from '../../../semantic/nearby.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const EXPORTER = path.join(ROOT, 'tools/semantic-json/export.js');
const json = (name) => JSON.parse(readFileSync(outFor(name), 'utf8'));

test('every semantic JSON file is up to date (run node tools/semantic-json/export.js to fix)', () => {
  assert.deepEqual(stale(), []);
});

test('export.js --check exits 0 on the committed files', () => {
  // throws (non-zero exit) on drift
  execFileSync(process.execPath, [EXPORTER, '--check'], { cwd: ROOT, stdio: 'pipe' });
});

test('stale() names a file that drifted or is missing', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'semantic-json-'));
  try {
    for (const name of Object.keys(MODULES)) copyFileSync(outFor(name), outFor(name, dir));
    assert.deepEqual(stale(dir), []);
    const doc = JSON.parse(readFileSync(outFor('regions', dir), 'utf8'));
    doc.SCENE_REF.width += 1;
    writeFileSync(outFor('regions', dir), `${JSON.stringify(doc, null, 2)}\n`);
    rmSync(outFor('menus', dir));
    assert.deepEqual(stale(dir), ['menus', 'regions']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every semantic/*.js module is either exported or listed with a reason', () => {
  const files = readdirSync(path.join(ROOT, 'semantic')).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();
  const covered = [...Object.keys(MODULES), ...Object.keys(MODULES_WITHOUT_DATA)].sort();
  assert.deepEqual(covered, files);
  for (const name of Object.keys(MODULES)) assert.ok(!(name in MODULES_WITHOUT_DATA), name);
  for (const reason of Object.values(MODULES_WITHOUT_DATA)) assert.ok(typeof reason === 'string' && reason.length > 0);
});

test('modules listed without data really export no JSON-able value', async () => {
  for (const name of Object.keys(MODULES_WITHOUT_DATA)) {
    if (name === 'sync-web') continue; // a Node tool with a top-level CLI; not imported here
    const mod = await import(`../../../semantic/${name}.js`);
    assert.deepEqual(Object.keys(exportsOf(mod).kept), [], name);
  }
});

for (const [name, mod] of Object.entries(MODULES)) {
  test(`semantic/${name}.json round-trips every table of ${name}.js`, () => {
    const doc = json(name);
    const { kept, left } = exportsOf(mod);
    assert.ok(Object.keys(kept).length > 0, `${name} has data`);
    // only functions (and classes) are left out
    for (const n of left) assert.equal(typeof mod[n], 'function', `${name}.${n}`);
    assert.deepEqual(doc._leftOut, left);
    assert.equal(typeof doc._about, 'string');
    // exactly the kept exports, each equal to the JS value
    assert.deepEqual(Object.keys(doc).filter((k) => !k.startsWith('_')).sort(), Object.keys(kept).sort());
    for (const [k, v] of Object.entries(kept)) assert.deepEqual(doc[k], v, `${name}.${k}`);
    assert.equal(readFileSync(outFor(name), 'utf8'), renderModule(name));
  });
}

test('the files carry the tables a native port needs', () => {
  for (const [name, keys] of Object.entries({
    regions: ['CROP_REGIONS', 'SCENE_REGIONS', 'SCENE_REF', 'MODE_LABELS'],
    controls: ['FIELD_ACTIONS', 'DIALOGUE_ACTIONS', 'MENU_PANEL_ACTIONS', 'BATTLE_PANEL_ACTIONS', 'SAVE_SCREEN_ACTIONS'],
    planner: ['PLAN_PAD', 'DEFAULT_TIMING'],
    menus: ['MENUS'],
    'battle-lists': ['BATTLE_LISTS'],
    'save-screen': ['SAVE_SCREEN', 'SAVE_PAGES', 'MEMORY_CARD'],
    inventory: ['ITEM_KINDS', 'ITEM_QUANTITY_MASK', 'MATERIA_ID_MASK'],
  })) {
    const doc = json(name);
    for (const k of keys) assert.ok(k in doc, `${name}.json has ${k}`);
  }
});

test('the constants moved into exports keep their values (no behaviour change)', () => {
  assert.deepEqual({ ...MEMORY_CARD }, { bytes: 131072, frameBytes: 128, blocks: 15, dirInUseFirst: 0x51, dirNameAt: 0x0a, dirNameMax: 20, magic: [0x4d, 0x43] });
  assert.ok(Object.isFrozen(MEMORY_CARD));
  assert.equal(ITEM_QUANTITY_MASK, 0x7f);
  assert.equal(MATERIA_ID_MASK, 0xff);
  // a synthetic card (no game data): file 3 in use at block 1
  const card = new Uint8Array(MEMORY_CARD.bytes);
  card[0] = 0x4d; card[1] = 0x43;
  const at = MEMORY_CARD.frameBytes;
  card[at] = MEMORY_CARD.dirInUseFirst;
  [...'BASCUS-94163FF7-S03'].forEach((c, i) => { card[at + MEMORY_CARD.dirNameAt + i] = c.charCodeAt(0); });
  assert.deepEqual(cardSaveFiles(card).map((u, i) => (u ? i : -1)).filter((i) => i >= 0), [2]);
  assert.equal(decodeItem((0x7f << 9) | 5).quantity, 127);
  assert.deepEqual(decodeMateria(0x00010203), { id: 3, ap: 0x102 });
});

test('game-text.json alone decodes every plain and special byte as decodeFf7Text does', () => {
  const t = json('game-text');
  const fromJson = (b) => {
    if (b <= t.TEXT_ASCII.last) return String.fromCharCode(b + t.TEXT_ASCII.offset);
    if (b >= t.TEXT_HIGH_FIRST && b < t.TEXT_HIGH_FIRST + t.TEXT_HIGH.length) return t.TEXT_HIGH[b - t.TEXT_HIGH_FIRST];
    if (String(b) in t.TEXT_SPECIAL) return t.TEXT_SPECIAL[b];
    if (b >= t.TEXT_NAME_VARS.first && b <= t.TEXT_NAME_VARS.last) return `{name:${b - t.TEXT_NAME_VARS.first}}`;
    return undefined;
  };
  let checked = 0;
  for (let b = 0; b < t.TEXT_END; b++) {
    const want = fromJson(b);
    if (want === undefined) continue;
    // a synthetic two-byte string: the byte, then the end marker (no game data)
    assert.equal(decodeFf7Text(Uint8Array.of(b, t.TEXT_END)).text, want, `byte 0x${b.toString(16)}`);
    checked++;
  }
  assert.ok(checked > 200, `checked ${checked}`);
  // FE + a colour code decodes to nothing; one outside the range is an error
  assert.equal(decodeFf7Text(Uint8Array.of(t.TEXT_FUNC, t.TEXT_COLOURS.first, 0x21, t.TEXT_END)).text, 'A');
  assert.throws(() => decodeFf7Text(Uint8Array.of(t.TEXT_FUNC, t.TEXT_COLOURS.last + 1, t.TEXT_END)).text);
});

test('walkmesh.js and nearby.js agree on the talk height limit', () => {
  assert.equal(TALK_Z, TALK_Z_LIMIT);
  assert.equal(json('walkmesh').TALK_Z, json('nearby').TALK_Z_LIMIT);
});

test('a card without the MC header is not read', () => {
  const card = new Uint8Array(MEMORY_CARD.bytes);
  assert.equal(cardSaveFiles(card), null);
  card[0] = MEMORY_CARD.magic[0]; card[1] = MEMORY_CARD.magic[1];
  assert.deepEqual(cardSaveFiles(card), new Array(15).fill(false));
});
