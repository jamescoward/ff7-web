// Replay a conformance fixture case (#318) against today's JS: a fake backend
// over a sparse, synthetic memory image (every byte not written reads 0) and
// the shipped address table. Used by the generator (tools/conformance) to
// record expected outputs and by the unit test to check them.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import * as inventory from '../../../semantic/inventory.js';
import * as partyGauges from '../../../semantic/party-gauges.js';
import * as windowColors from '../../../semantic/window-colors.js';
import * as battleLists from '../../../semantic/battle-lists.js';

/** The modules a "pure" case may call, by file name (without .js). */
export const PURE_MODULES = Object.freeze({
  inventory,
  'party-gauges': partyGauges,
  'window-colors': windowColors,
  'battle-lists': battleLists,
});

/** A sparse memory: byte address -> value. readMem returns 0 for unwritten bytes. */
export function makeMemory() {
  const bytes = new Map();
  return {
    bytes,
    /** Apply one fixture write: [address hex string, bytes hex string]. */
    apply([addr, hex]) {
      const base = Number.parseInt(addr, 16);
      if (!/^0x[0-9a-f]{8}$/.test(addr) || !/^([0-9a-f]{2})+$/.test(hex)) throw new Error(`bad write ${addr} ${hex}`);
      for (let i = 0; i < hex.length / 2; i++) bytes.set(base + i, Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16));
    },
    readMem(addr, len) {
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i++) out[i] = bytes.get(addr + i) ?? 0;
      return out;
    },
  };
}

/** JSON's view of a value (drops undefined fields, as a fixture file does). */
export const asJson = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

/**
 * Run one case and return its outputs: for a "layer" case, one result per
 * step (one layer per case, so mode()'s movie window carries across steps);
 * for a "pure" case, the single result.
 */
export async function replayCase(c, table = ADDRESS_TABLE) {
  if (c.kind === 'pure') {
    const fn = PURE_MODULES[c.module]?.[c.call];
    if (typeof fn !== 'function') throw new Error(`${c.id}: no pure function ${c.module}.${c.call}`);
    return asJson(fn(...c.args));
  }
  if (c.kind !== 'layer') throw new Error(`${c.id}: unknown kind ${c.kind}`);
  const mem = makeMemory();
  const backend = {
    frame: undefined,
    readMem: (a, len) => mem.readMem(a, len),
    writeMem: () => { throw new Error('writeMem called'); },
  };
  const layer = createSemantic({ backend, exeSha1: table.exe, table });
  if (typeof layer[c.call] !== 'function') throw new Error(`${c.id}: no layer method ${c.call}`);
  const out = [];
  for (const step of c.steps) {
    for (const w of step.mem) mem.apply(w);
    backend.frame = step.frame ?? undefined;
    out.push(asJson(await layer[c.call](...c.args)));
  }
  return out;
}
