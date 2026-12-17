#!/usr/bin/env node
// Write semantic/<module>.json from each semantic/<module>.js that holds plain
// data (#290 for addresses.js, #317 for the rest), so code in another language
// (a later native frontend, docs/ARCHITECTURE_SURVEY.md §8) can read the
// tables without a JS engine.
//
//   node tools/semantic-json/export.js           write every semantic/<module>.json
//   node tools/semantic-json/export.js --check   exit 1 if any is missing or differs
//
// Each JSON holds every export of its module that JSON can represent: tables,
// layouts, enums and constants (for addresses.js: ADDRESS_TABLE with each
// entry's provenance, TYPES and the layout and enum constants). Functions are
// left out and listed in the file's _leftOut. Numbers are plain JSON numbers
// (all are below 2^32). Facts only, as in the modules; nothing from the game.
// Modules with no such export (MODULES_WITHOUT_DATA) get no file.
// Original project code, GPL-2.0-or-later.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as addresses from '../../semantic/addresses.js';
import * as battleLists from '../../semantic/battle-lists.js';
import * as binGzip from '../../semantic/bin-gzip.js';
import * as controls from '../../semantic/controls.js';
import * as equipScreen from '../../semantic/equip-screen.js';
import * as gameNames from '../../semantic/game-names.js';
import * as gameText from '../../semantic/game-text.js';
import * as inventory from '../../semantic/inventory.js';
import * as itemScreen from '../../semantic/item-screen.js';
import * as layer from '../../semantic/layer.js';
import * as magicScreen from '../../semantic/magic-screen.js';
import * as materiaScreen from '../../semantic/materia-screen.js';
import * as menus from '../../semantic/menus.js';
import * as nearby from '../../semantic/nearby.js';
import * as partyGauges from '../../semantic/party-gauges.js';
import * as planner from '../../semantic/planner.js';
import * as regions from '../../semantic/regions.js';
import * as saveScreen from '../../semantic/save-screen.js';
import * as statusScreen from '../../semantic/status-screen.js';
import * as orderScreen from '../../semantic/order-screen.js';
import * as walkmesh from '../../semantic/walkmesh.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEMANTIC = path.resolve(HERE, '../../semantic');
export const OUT = path.join(SEMANTIC, 'addresses.json');

/** Every module exported, by file name (without .js). */
export const MODULES = Object.freeze({
  addresses,
  'battle-lists': battleLists,
  'bin-gzip': binGzip,
  controls,
  'equip-screen': equipScreen,
  'game-names': gameNames,
  'game-text': gameText,
  inventory,
  'item-screen': itemScreen,
  layer,
  'magic-screen': magicScreen,
  'materia-screen': materiaScreen,
  menus,
  nearby,
  'party-gauges': partyGauges,
  planner,
  regions,
  'save-screen': saveScreen,
  'status-screen': statusScreen,
  'order-screen': orderScreen,
  walkmesh,
});

/**
 * semantic/*.js files that get no JSON, and why. Every other module must be in
 * MODULES (a unit test checks both lists cover semantic/).
 */
export const MODULES_WITHOUT_DATA = Object.freeze({
  'battle-panel': 'functions only; its rows come from MENUS.battleCommand (menus.json)',
  'menu-panel': 'functions only; its rows come from MENUS.main (menus.json)',
  sha1: 'functions only; a generic SHA-1 for the boot hash gate (#319), not FF7 knowledge',
  'window-colors': 'functions only; the savemap layout it decodes is in addresses.json',
  'sync-web': 'a Node build tool, not FF7 knowledge',
});

/** Where semantic/<name>.js's JSON goes (in `dir`, semantic/ by default). */
export const outFor = (name, dir = SEMANTIC) => path.join(dir, `${name}.json`);

/** Is v made only of JSON values (no functions, undefined, NaN, Infinity)? */
function jsonable(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(jsonable);
  if (typeof v === 'object') return Object.values(v).every(jsonable);
  return false;
}

/** The exports JSON can carry, by name in sorted order, and the ones it can't. */
export function exportsOf(mod) {
  const kept = {};
  const left = [];
  for (const name of Object.keys(mod).sort()) {
    if (jsonable(mod[name])) kept[name] = mod[name];
    else left.push(name);
  }
  return { kept, left };
}

const ADDRESSES_ABOUT = 'Generated from semantic/addresses.js by tools/semantic-json/export.js (#290); do not edit. See addresses.js for the field meanings and provenance rules.';

/** The JSON text for module `name`: deterministic, two-space indent, trailing newline. */
export function renderModule(name, mod = MODULES[name]) {
  const { kept, left } = exportsOf(mod);
  const doc = {
    _about: name === 'addresses'
      ? ADDRESSES_ABOUT
      : `Generated from semantic/${name}.js by tools/semantic-json/export.js (#317); do not edit. See ${name}.js for the meanings and sources.`,
    _leftOut: left,
    ...kept,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** semantic/addresses.json's text (#290). */
export function render(mod = addresses) {
  return renderModule('addresses', mod);
}

/** The modules whose JSON file in `dir` (semantic/ by default) is missing or differs, by name. */
export function stale(dir = SEMANTIC) {
  return Object.keys(MODULES).filter((name) => {
    try {
      return readFileSync(outFor(name, dir), 'utf8') !== renderModule(name);
    } catch {
      return true;
    }
  });
}

/** True when semantic/addresses.json matches addresses.js. */
export function upToDate() {
  try {
    return readFileSync(OUT, 'utf8') === render();
  } catch {
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const bad = stale();
    if (bad.length) {
      console.error(`semantic JSON out of date (${bad.map((n) => `${n}.json`).join(', ')}): run node tools/semantic-json/export.js`);
      process.exit(1);
    }
  } else {
    for (const name of Object.keys(MODULES)) writeFileSync(outFor(name), renderModule(name));
  }
}
