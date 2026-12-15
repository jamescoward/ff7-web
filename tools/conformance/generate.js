#!/usr/bin/env node
// Write the language-neutral conformance fixtures for semantic/'s decoders
// (#318) to runner/test/conformance/<group>.json. Each case's memory is
// synthetic: values chosen here and placed at the shipped address table's
// addresses (nothing from a RAM dump, save state, snapshot or Tier 2 result).
// The expected outputs are what today's JS returns (runner/test/conformance/replay.js).
// It also writes the stateful fixtures (#360: the plan executor, the naming
// plan and the tap gates) to runner/test/conformance/stateful/<group>.json;
// their cases are in tools/conformance/stateful.js.
//
//   node tools/conformance/generate.js           write every fixture file
//   node tools/conformance/generate.js --check   exit 1 if any file is missing or differs
//
// The format is described in runner/test/conformance/README.md.
// Original project code, GPL-2.0-or-later.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ADDRESS_TABLE, TYPES, FIELD_GATEWAYS, BATTLE_WIDGET_NONE, BATTLE_WIDGET_TARGET, BATTLE_WIDGET_COMMAND,
  BATTLE_WIDGET_ITEM, BATTLE_WIDGET_MAGIC, MENU_OVERLAY_ITEM, MENU_OVERLAY_EQUIP, MENU_OVERLAY_MATERIA, MENU_OVERLAY_MAGIC, MENU_OVERLAY_SAVE,
} from '../../semantic/addresses.js';
import { GATEWAY_UNUSED } from '../../semantic/nearby.js';
import { SAVE_SCREEN } from '../../semantic/save-screen.js';
import { replayCase } from '../../runner/test/conformance/replay.js';
import { buildStateful } from './stateful.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const OUT_DIR = path.resolve(HERE, '../../runner/test/conformance');
/** The subdirectory of OUT_DIR the stateful fixtures (#360) go in. */
export const STATEFUL_DIR = 'stateful';

const ENTRIES = new Map(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
const SETTERS = { u8: 'setUint8', s8: 'setInt8', u16: 'setUint16', s16: 'setInt16', u32: 'setUint32', s32: 'setInt32' };
const hex8 = (n) => `0x${n.toString(16).padStart(8, '0')}`;
const hexBytes = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');

/** One write: the entry `name` (element `index`) holds `value`, little-endian. */
export function put(name, value, index = 0) {
  const e = ENTRIES.get(name);
  if (!e || e.address === null) throw new Error(`no address for ${name}`);
  const size = TYPES[e.type];
  const b = new Uint8Array(size);
  new DataView(b.buffer)[SETTERS[e.type]](0, value, true);
  return [hex8(e.address + index * (e.stride ?? 0)), hexBytes(b)];
}

/** A raw write of bytes at an address (for data an entry points to). */
const raw = (addr, bytes) => [hex8(addr), hexBytes(Uint8Array.from(bytes))];

/** `len` bytes of 0xFF from entry `name`'s element `index` (empty slots, before the case's own values). */
const fill = (name, len, index = 0) => [put(name, 0, index)[0], 'ff'.repeat(len)];

/** A one-step layer case. */
const one = (id, call, mem, args = []) => ({ id, kind: 'layer', call, args, steps: [{ frame: null, mem }] });
const pure = (id, module, call, args) => ({ id, kind: 'pure', module, call, args });

const inMenu = (overlay) => [put('gameState', 5), put('menuOverlay', overlay)];
const inBattle = (widget) => [put('gameState', 2), put('battleMenuWidget', widget)];

/** The cases, by group (one fixture file each). */
export function groups() {
  const mode = [
    ...[[1, 1], [2, 1], [3, 1], [5, 1], [6, 1], [0, 0], [4, 1], [7, 1], [-1, 1], [1, 3], [1, 4]].map(([s, p]) =>
      one(`mode-state-${s}-prev-${p}`, 'mode', [put('gameState', s), put('prevGameState', p)])),
    {
      id: 'mode-movie-advancing', kind: 'layer', call: 'mode', args: [],
      steps: [100, 104, 108].map((v, i) => ({ frame: 1000 + 15 * i, mem: [...(i ? [] : [put('gameState', 1), put('prevGameState', 0)]), put('movieFrame', v)] })),
    },
    {
      id: 'mode-movie-still', kind: 'layer', call: 'mode', args: [],
      steps: [100, 100, 100].map((v, i) => ({ frame: 1000 + 15 * i, mem: i ? [] : [put('gameState', 1), put('prevGameState', 0), put('movieFrame', v)] })),
    },
    {
      id: 'mode-movie-in-battle-is-battle', kind: 'layer', call: 'mode', args: [],
      steps: [100, 104, 108].map((v, i) => ({ frame: 1000 + 15 * i, mem: [...(i ? [] : [put('gameState', 2), put('prevGameState', 1)]), put('movieFrame', v)] })),
    },
    {
      id: 'mode-movie-out-of-span', kind: 'layer', call: 'mode', args: [],
      steps: [100, 104].map((v, i) => ({ frame: 1000 + 61 * i, mem: [...(i ? [] : [put('gameState', 1), put('prevGameState', 0)]), put('movieFrame', v)] })),
    },
    one('naming-open', 'naming', [put('gameState', 5), put('fieldEventCmd', 6)]),
    one('naming-other-cmd', 'naming', [put('gameState', 5), put('fieldEventCmd', 2)]),
    one('naming-in-field', 'naming', [put('gameState', 1), put('fieldEventCmd', 6)]),
  ];

  const field = [
    one('field-id', 'fieldId', [put('fieldId', 117)]),
    one('player-position-model-2', 'playerPosition', [put('playerModel', 2), put('fieldX', -1234, 2), put('fieldY', 5678, 2)]),
    one('player-position-model-out-of-range', 'playerPosition', [put('playerModel', 40)]),
    one('menu-cursor', 'menuCursor', [put('menuCursor', 3)]),
    one('menu-cursor-negative', 'menuCursor', [put('menuCursor', -1)]),
    one('dialogue-closed', 'dialogue', []),
    one('dialogue-typing', 'dialogue', [put('dialogState', 2)]),
    one('dialogue-waiting', 'dialogue', [put('dialogState', 6)]),
    one('dialogue-choice-row-1', 'dialogue', [put('dialogState', 6), put('dialogPointer', 1), put('dialogPointerY', 22)]),
    one('dialogue-choice-row-2', 'dialogue', [put('dialogState', 6), put('dialogPointer', 1), put('dialogPointerY', 38)]),
    one('dialogue-window-1-waiting', 'dialogue', [put('dialogState1', 6)]),
    one('dialogue-window-2-hypothesis-ignored', 'dialogue', [put('dialogState2', 6)]),
    one('nearby-not-in-field', 'nearby', [put('gameState', 2)]),
    one('nearby-loading', 'nearby', [put('gameState', 1), put('fieldLoading', 1)]),
    one('nearby-npc-and-exit', 'nearby', (() => {
      const triggers = 0x80100000;
      const gw = new Uint8Array(FIELD_GATEWAYS.count * FIELD_GATEWAYS.size);
      const v = new DataView(gw.buffer);
      // Gateway 0: a line from (30, -10) to (30, 10), to field 42; gateways 1-11 unused (to = GATEWAY_UNUSED).
      [30, -10, 0, 30, 10, 0].forEach((n, k) => v.setInt16(2 * k, n, true));
      for (let i = 0; i < FIELD_GATEWAYS.count; i++) v.setUint16(i * FIELD_GATEWAYS.size + FIELD_GATEWAYS.to, i ? GATEWAY_UNUSED : 42, true);
      return [
        put('gameState', 1), put('fieldLoading', 2), put('playerModel', 0), put('fieldModelCount', 2),
        put('fieldX', 0, 0), put('fieldY', 0, 0), put('fieldZ', 0, 0), put('fieldDir', 64, 0), put('fieldSolidRange', 24, 0),
        put('fieldX', 40 * 4096, 1), put('fieldY', 10 * 4096, 1), put('fieldZ', 0, 1), put('fieldTalkRange', 48, 1),
        put('fieldTriggers', triggers), raw(triggers + FIELD_GATEWAYS.offset, gw),
      ];
    })()),
  ];

  const party = [
    one('party-three', 'party', [put('partySlot0', 0), put('partySlot1', 1), put('partySlot2', 2)]),
    one('party-empty-slots', 'party', [put('partySlot0', 0), put('partySlot1', 0xff), put('partySlot2', 0xff)]),
    one('party-hp', 'partyHp', [put('partyHp0', 314), put('partyHp1', 0), put('partyHp2', 9999)]),
    ...[0, 1, 2].map((s) => one(`party-status-field-slot-${s}`, 'partyStatus', [
      put('gameState', 1), put(`partySlot${s}`, s + 1),
      put(`partyHp${s}`, 200 + s), put(`partyMaxHp${s}`, 300), put(`partyMp${s}`, 20 + s), put(`partyMaxMp${s}`, 50),
      put('characterLimit', 100 + s, s + 1),
    ], [s])),
    one('party-status-battle', 'partyStatus', [
      put('gameState', 2), put('partySlot1', 3), put('partyHp1', 1), put('partyMaxHp1', 400), put('partyMp1', 0), put('partyMaxMp1', 0),
      put('partyLimit1', 255), put('partyAtb1', 0x8000),
    ], [1]),
    one('party-status-guest-no-record', 'partyStatus', [put('gameState', 1), put('partySlot0', 9), put('partyHp0', 10), put('partyMaxHp0', 10)], [0]),
    one('party-status-empty', 'partyStatus', [put('partySlot2', 0xff)], [2]),
    one('party-status-out-of-range', 'partyStatus', [], [3]),
    pure('gauges-field', 'party-gauges', 'partyGauges', [{ hp: 200, maxHp: 300, mp: 20, maxMp: 50, limit: 100, atb: null }]),
    pure('gauges-battle-full', 'party-gauges', 'partyGauges', [{ hp: 1, maxHp: 400, mp: 0, maxMp: 0, limit: 255, atb: 65535 }]),
    pure('gauges-over-max', 'party-gauges', 'partyGauges', [{ hp: 500, maxHp: 400, mp: null, maxMp: 50, limit: 300, atb: 70000 }]),
    pure('gauges-null', 'party-gauges', 'partyGauges', [null]),
  ];

  const item = (index, qty) => (qty << 9) | index;
  const mat = (id, ap) => ((ap << 8) | id) >>> 0;
  const inventory = [
    one('inventory-empty', 'inventory', [fill('inventorySlot', 320 * 2)]),
    one('inventory-kinds', 'inventory', [
      fill('inventorySlot', 320 * 2),
      put('inventorySlot', item(0, 3), 0), put('inventorySlot', item(1, 99), 1), put('inventorySlot', 0xffff, 2),
      put('inventorySlot', item(128, 1), 3), put('inventorySlot', item(256, 2), 4), put('inventorySlot', item(288, 1), 5),
      put('inventorySlot', item(319, 5), 319),
    ]),
    one('materia-inventory', 'materia', [
      fill('materiaSlot', 200 * 4),
      put('materiaSlot', mat(0, 0), 0), put('materiaSlot', mat(0x31, 1500), 1), put('materiaSlot', mat(0x4a, 0xffffff), 199),
    ]),
    one('equipment-slot-0', 'equipment', [
      put('partySlot0', 0), put('characterWeapon', 1, 0), put('characterArmor', 2, 0), put('characterAccessory', 0xff, 0),
      fill('characterWeaponMateria', 8 * 4, 0), fill('characterArmorMateria', 8 * 4, 0),
      put('characterWeaponMateria', mat(0x31, 20), 0),
    ], [0]),
    one('equipment-accessory', 'equipment', [put('partySlot1', 4), put('characterWeapon', 7, 4), put('characterArmor', 3, 4), put('characterAccessory', 12, 4)], [1]),
    one('equipment-empty-slot', 'equipment', [put('partySlot2', 0xff)], [2]),
    one('equipment-no-record', 'equipment', [put('partySlot0', 10)], [0]),
    pure('decode-item-none', 'inventory', 'decodeItem', [0xffff]),
    pure('decode-item-weapon', 'inventory', 'decodeItem', [item(130, 7)]),
    pure('decode-materia-none', 'inventory', 'decodeMateria', [0xffffffff]),
    pure('decode-materia-ap', 'inventory', 'decodeMateria', [mat(0x10, 12345)]),
  ];

  const battle = [
    one('battle-input-not-in-battle', 'battleInput', [put('gameState', 1)]),
    one('battle-input-no-menu', 'battleInput', inBattle(BATTLE_WIDGET_NONE)),
    one('battle-input-command', 'battleInput', [...inBattle(BATTLE_WIDGET_COMMAND), put('battleActor', 1), put('battleCommandRow1', 2)]),
    one('battle-input-target', 'battleInput', [...inBattle(BATTLE_WIDGET_TARGET), put('battleActor', 0), put('battleCommandRow0', 0), put('battleTarget', 4)]),
    one('battle-input-actor-out-of-range', 'battleInput', [...inBattle(BATTLE_WIDGET_COMMAND), put('battleActor', 3)]),
    one('battle-input-list-open', 'battleInput', [...inBattle(BATTLE_WIDGET_MAGIC), put('battleActor', 0)]),
    one('battle-list-none', 'battleList', inBattle(BATTLE_WIDGET_COMMAND)),
    one('battle-list-magic', 'battleList', [...inBattle(BATTLE_WIDGET_MAGIC), put('battleActor', 0), put('battleMagicRow0', 1), put('battleMagicOffset0', 2), put('battleMagicColumn0', 2)]),
    one('battle-list-item', 'battleList', [...inBattle(BATTLE_WIDGET_ITEM), put('battleActor', 0), put('battleItemRow0', 2), put('battleItemScroll0', 5)]),
    one('battle-list-hypothesis-actor', 'battleList', [...inBattle(BATTLE_WIDGET_ITEM), put('battleActor', 1), put('battleItemRow1', 2)]),
    one('battle-list-entries-magic', 'battleListEntries', [
      ...Array.from({ length: 54 }, (_, i) => put('battleMagicId0', 0xff, i)), put('battleMagicId0', 0, 0), put('battleMagicId0', 9, 2),
    ], ['magic', 0]),
    one('battle-list-entries-magic-hypothesis', 'battleListEntries', [], ['magic', 1]),
    one('battle-list-entries-item', 'battleListEntries', [
      fill('inventorySlot', 320 * 2),
      put('inventorySlot', item(0, 3), 0), put('inventorySlot', item(5, 2), 1),
      put('battleItemCount', 3, 0), put('battleItemCount', 2, 1),
    ], ['item', 0]),
    one('battle-list-entries-unknown', 'battleListEntries', [], ['summon', 0]),
    pure('battle-list-index-magic', 'battle-lists', 'battleListIndex', ['magic', { row: 1, offset: 2, column: 2 }]),
    pure('battle-list-index-item', 'battle-lists', 'battleListIndex', ['item', { row: 2, offset: 5, column: 0 }]),
  ];

  const menus = [
    one('item-screen-not-in-menu', 'itemScreen', [put('gameState', 1)]),
    one('item-screen-other-overlay', 'itemScreen', inMenu(MENU_OVERLAY_EQUIP)),
    one('item-screen-list', 'itemScreen', [...inMenu(MENU_OVERLAY_ITEM), put('itemMenuScreen', 1), put('itemListRow', 4), put('itemListOffset', 12)]),
    one('item-screen-target', 'itemScreen', [...inMenu(MENU_OVERLAY_ITEM), put('itemMenuScreen', 2), put('itemTargetSlot', 1), put('itemListOffset', 3)]),
    one('item-screen-other-page', 'itemScreen', [...inMenu(MENU_OVERLAY_ITEM), put('itemMenuScreen', 0)]),
    one('equip-screen-open', 'equipScreen', inMenu(MENU_OVERLAY_EQUIP)),
    one('equip-screen-closed', 'equipScreen', inMenu(MENU_OVERLAY_ITEM)),
    one('equip-cursors', 'equipCursors', [...inMenu(MENU_OVERLAY_EQUIP), put('equipSlotCursor', 2), put('equipListRow', 7), put('equipListOffset', 9)]),
    one('equip-cursors-out-of-range', 'equipCursors', [...inMenu(MENU_OVERLAY_EQUIP), put('equipSlotCursor', 3), put('equipListRow', -1), put('equipListOffset', -2)]),
    one('materia-cursors', 'materiaCursors', [...inMenu(MENU_OVERLAY_MATERIA), put('materiaSlotRow', 1), put('materiaSlotColumn', 5), put('materiaListRow', 9), put('materiaListOffset', 40)]),
    one('materia-cursors-out-of-range', 'materiaCursors', [...inMenu(MENU_OVERLAY_MATERIA), put('materiaSlotRow', 2), put('materiaSlotColumn', 8), put('materiaListRow', 10)]),
    one('materia-cursors-not-materia', 'materiaCursors', inMenu(MENU_OVERLAY_SAVE)),
    one('magic-cursors', 'magicCursors', [...inMenu(MENU_OVERLAY_MAGIC), put('magicCategoryCursor', 2), put('magicSpellColumn', 1), put('magicSpellRow', 6), put('magicSpellOffset', 3), put('magicTargetCursor', 1)]),
    one('magic-cursors-out-of-range', 'magicCursors', [...inMenu(MENU_OVERLAY_MAGIC), put('magicCategoryCursor', 3), put('magicSpellColumn', 3), put('magicSpellRow', 7), put('magicSpellOffset', -1), put('magicTargetCursor', -1)]),
    one('magic-cursors-not-magic', 'magicCursors', inMenu(MENU_OVERLAY_MATERIA)),
    one('party-pick', 'partyPick', [put('gameState', 5), put('partyPick', 2)]),
    one('party-pick-out-of-range', 'partyPick', [put('gameState', 5), put('partyPick', -1)]),
    one('party-pick-not-in-menu', 'partyPick', [put('gameState', 1), put('partyPick', 1)]),
    one('save-screen-card', 'saveScreen', [put('gameState', 3), put('menuOverlay', MENU_OVERLAY_SAVE), put('saveScreenState', SAVE_SCREEN.card), put('saveCardRow', 1), put('saveSlotMask', 0b101)]),
    one('save-screen-file', 'saveScreen', [...inMenu(MENU_OVERLAY_SAVE), put('saveScreenState', SAVE_SCREEN.file), put('saveFileRow', 2), put('saveFileOffset', 4), put('saveFileScrolling', 0), put('saveSlotMask', 0x7fff)]),
    one('save-screen-confirm', 'saveScreen', [...inMenu(MENU_OVERLAY_SAVE), put('saveScreenState', SAVE_SCREEN.confirm), put('saveFileRow', 0), put('saveFileOffset', 12), put('saveConfirmRow', 1)]),
    one('save-screen-file-out-of-range', 'saveScreen', [...inMenu(MENU_OVERLAY_SAVE), put('saveScreenState', SAVE_SCREEN.file), put('saveFileRow', 3), put('saveFileOffset', 13)]),
    one('save-screen-unknown-state', 'saveScreen', [...inMenu(MENU_OVERLAY_SAVE), put('saveScreenState', 5)]),
    one('save-screen-in-battle', 'saveScreen', [put('gameState', 2)]),
  ];

  const colors = Array.from({ length: 12 }, (_, i) => (i * 21 + 7) & 0xff);
  const windowColors = [
    one('window-colors', 'windowColors', colors.map((b, i) => put('menuColors', b, i))),
    one('window-colors-zero', 'windowColors', []),
    pure('decode-window-colors', 'window-colors', 'decodeWindowColors', [colors]),
    pure('decode-window-colors-short', 'window-colors', 'decodeWindowColors', [colors.slice(0, 11)]),
    pure('decode-window-colors-out-of-range', 'window-colors', 'decodeWindowColors', [[...colors.slice(0, 11), 256]]),
  ];

  return { mode, field, party, inventory, battle, menus, 'window-colors': windowColors };
}

/** Build every fixture file's text, by file name. */
export async function build() {
  const files = {};
  for (const [group, cases] of Object.entries(groups())) {
    const out = [];
    for (const c of cases) {
      const got = await replayCase(c);
      if (c.kind === 'pure') out.push({ ...c, expect: got });
      else out.push({ ...c, steps: c.steps.map((s, i) => ({ ...s, expect: got[i] })) });
    }
    const doc = { format: 1, group, generatedBy: 'tools/conformance/generate.js', exe: ADDRESS_TABLE.exe, cases: out };
    files[`${group}.json`] = `${JSON.stringify(doc, null, 2)}\n`;
  }
  return files;
}

async function main() {
  const check = process.argv.includes('--check');
  const files = await build();
  for (const [name, text] of Object.entries(buildStateful())) files[`${STATEFUL_DIR}/${name}`] = text;
  let stale = 0;
  if (!check) mkdirSync(path.join(OUT_DIR, STATEFUL_DIR), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(OUT_DIR, name);
    if (check) {
      let cur = null;
      try { cur = readFileSync(file, 'utf8'); } catch { /* missing */ }
      if (cur !== text) { console.error(`stale: runner/test/conformance/${name}`); stale++; }
    } else {
      writeFileSync(file, text);
    }
  }
  if (check && stale) {
    console.error('run: node tools/conformance/generate.js');
    process.exit(1);
  }
  if (!check) console.log(`wrote ${Object.keys(files).length} fixture files`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
