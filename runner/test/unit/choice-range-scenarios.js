#!/usr/bin/env node
// #328: a choice's option range (first and last line), read from the field
// script's ask opcode, at #168's two choices (runner/test/unit/
// choice-accept-scenarios.js CANDIDATES: field 335 model 8 in window 0, field
// 148 model 3 in window 2).
//
//   node runner/test/unit/choice-range-scenarios.js
//
// The window does not hold the range. The ask opcode does: the window's owner
// entity is g_WindowToEntity[window], that entity's script position is
// g_FieldScriptPC[entity] (an offset from the pointer g_FieldScripts), and
// while the choice waits the position stays on the ask opcode (0x48), with
// window at +2, first at +4 and last at +5 (Xeeynamo/ff7-decomp@d4db3de,
// reference only, no code: src/field/field_opcodes.c OpcodeFuncAsk,
// GET_PARAM_U8; src/field/field_dialog.c). Index locations (#328, harness
// README) follow that chain inside the run.
//
// Per candidate, after the route stops at the choice (ask 'stop'):
//   a: checks the bytes at the position are an ask for this window and that
//      first is the line the pointer opens on (pointerY 22 -> line 1); reports
//      the entity, the opcode byte, first, last and pointerY.
//   b: presses Down five times, marks, then Down once more. Checks pointerY is
//      unchanged by the last press (the pointer stopped) and the window still
//      waits; reports pointerY and last, so pointerY = last * 16 + 6 can be
//      read from the result.
// Only numbers leave: the entity index, one opcode byte, the two option lines,
// pointerY, window state, frame counts and the route outcome. No script text
// or message is read.
// Original project code, GPL-2.0-or-later.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANDIDATES, ENTER, LOAD, memoryFor, press, routeStop } from './choice-accept-scenarios.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../harness/scenarios');

const REF = 'Xeeynamo/ff7-decomp@d4db3de (reference only, no code): config/symbols.main.us.txt, include/game.h, src/field/field_opcodes.c OpcodeFuncAsk (GET_PARAM_U8), src/field/field_dialog.c';
/** semantic/addresses.js windowEntity, fieldScriptPc, fieldScripts, FIELD_ASK. */
export const WINDOW_ENTITY = 0x8008326c;
export const SCRIPT_PC = 0x800831fc;
export const SCRIPTS = 0x8009c6dc;
export const ASK = Object.freeze({ opcode: 0x48, window: 2, first: 4, last: 5 });
const hex = (n) => `0x${n.toString(16)}`;

export const scriptMemory = (c) => ({
  ent: { addr: hex(WINDOW_ENTITY + c.window), type: 'u8', description: `g_WindowToEntity[${c.window}]: the script entity that owns window ${c.window}. ${REF}.` },
  pc: { addr: hex(SCRIPT_PC), type: 'u16', index: { mem: 'ent', stride: 2 }, description: `g_FieldScriptPC[ent]: that entity's script position, an offset from g_FieldScripts. ${REF}.` },
  op: { addr: hex(SCRIPTS), deref: '0x0', type: 'u8', index: { mem: 'pc', stride: 1 }, description: `g_FieldScripts + pc: the opcode at the position (0x48 ask while a choice waits). ${REF}.` },
  win: { addr: hex(SCRIPTS), deref: hex(ASK.window), type: 'u8', index: { mem: 'pc', stride: 1 }, description: `ask parameter +2: the window. ${REF}.` },
  first: { addr: hex(SCRIPTS), deref: hex(ASK.first), type: 'u8', index: { mem: 'pc', stride: 1 }, description: `ask parameter +4: the first option's line. ${REF}.` },
  last: { addr: hex(SCRIPTS), deref: hex(ASK.last), type: 'u8', index: { mem: 'pc', stride: 1 }, description: `ask parameter +5: the last option's line. ${REF}.` },
});

const STEPS = {
  a: {
    what: 'wait 10 frames',
    input: [{ wait: { frames: 10 } }],
    // At most 8 metrics (the validator's cap): the checks carry none, the raw values say which failed.
    assert: [
      { expect: { mem: 'state', equals: 6 } },
      { expect: { mem: 'ptr', equals: 1 } },
      { expect: { mem: 'op', equals: ASK.opcode } },
      { expect: { mem: 'win', equals: 'WINDOW' } },
      { expect: { mem: 'y', equals: 22 } },
      { expect: { mem: 'first', equals: 1 } },
      // Pinned from the first Tier 2 run (eb8bbb7): both choices have two options, lines 1 and 2.
      { expect: { mem: 'last', equals: 2 } },
    ],
    checks: 'its pointerEnabled reads 1 and pointerY 22 (line 1), the byte at the owner entity\'s script position is the ask opcode (0x48) for this window, its first line is 1 (the line the pointer opens on) and its last line 2',
    metrics: ['op', 'win', 'first', 'last', 'y'],
  },
  b: {
    what: 'Down five times (each 4 frames, 16 still), mark, then Down once more',
    input: [
      { wait: { frames: 10 } },
      ...[1, 2, 3, 4, 5].flatMap(() => press('down')),
      { mark: 'end' },
      ...press('down'),
    ],
    assert: [
      { expect: { mem: 'state', equals: 6 }, metric: 'waiting' },
      { change: { mem: 'y', is: 'unchanged', since: 'end' }, metric: 'stop_ok' },
      { expect: { mem: 'op', equals: ASK.opcode } },
      // Pinned from the first Tier 2 run (eb8bbb7): the pointer stops on last (2), pointerY 2 * 16 + 6.
      { expect: { mem: 'last', equals: 2 } },
      { expect: { mem: 'y', equals: 38 } },
    ],
    checks: 'the last Down left pointerY unchanged (the pointer stops at the last option), pointerY is 38 (= last 2 * 16 + 6) and the position is still on the ask opcode',
    metrics: ['last', 'y'],
  },
};

export const SCENARIOS = CANDIDATES.flatMap((c) => Object.entries(STEPS).map(([k, st]) => {
  const entry = c.world
    ? `on the world map; wait 600 frames, Circle x4 a second apart, 120 frames, hold Up 120 frames (the entry into field ${c.field}), wait for the field to settle`
    : `(field ${c.field}) and load`;
  const asserts = st.assert.map((x) => (x.expect?.equals === 'WINDOW' ? { ...x, expect: { ...x.expect, equals: c.window } } : x));
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: `save-boot-38${k}-choice-range-${c.id}`,
    description: `#328 (generated by runner/test/unit/choice-range-scenarios.js). Boot harness/saves/${c.save}.json ${entry}, then route to model ${c.model}'s talk range, talk, and stop at the first window waiting in state 6 with its pointer enabled (ask 'stop'; window ${c.window}, as #168's save-boot-37*-choice-${c.id}). Then ${st.what}. Checks window ${c.window} still waits in state 6, ${st.checks}, field ${c.field}, and that a rerun matches. Index locations follow g_WindowToEntity[${c.window}] -> g_FieldScriptPC -> g_FieldScripts + position. Reports the route outcome (o), the window it stopped at (a, index + 1; ${c.window + 1} expected) and the numbers named in metrics; no script text.`,
    boot: { disc: 1, save: c.save, slot: 1 },
    memory: { ...memoryFor(c), ...scriptMemory(c) },
    input: [...(c.world ? ENTER : LOAD), routeStop(c), ...st.input],
    assert: [
      ...asserts,
      { expect: { mem: 'map_cur', equals: c.field } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['o', 'a', ...asserts.filter((x) => x.metric).map((x) => x.metric), ...st.metrics, 'match'],
  };
}));

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const s of SCENARIOS) writeFileSync(path.join(OUT, `${s.name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${SCENARIOS.length} scenarios`);
}
