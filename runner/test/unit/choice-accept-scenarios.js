#!/usr/bin/env node
// #168 acceptance (seventh budget, attempt 3; exact pointerY values pinned in the confirmation run): the choice cursor of a message
// window, from the two asks attempt 2 found once runner/route.js looked before
// pressing (ROUTE_ASK_LOOK):
//   - field 335 (entered from disc1-wm1-kalm on the world map, as the sixth
//     budget's probes), model 8: a choice in window 0, the window whose
//     pointerEnabled and pointerY are semantic/addresses.js dialogPointer and
//     dialogPointerY;
//   - mds7_w1 (field 148, the Beginner's Hall per the owner: "above the weapon
//     shop", each person asks Yes/No), model 3: a choice in window 2.
//
//   node runner/test/unit/choice-accept-scenarios.js
//
// Each candidate gets four scenarios, all ending with a rerun match. The route
// talks with ask 'stop', so it ends with the choice waiting in state 6 and
// nothing pressed on it. Then:
//   a: stop. Checks state 6 and pointerEnabled 1; reports pointerY (y).
//   b: mark, Down. Checks pointerY increased since the mark and state still 6.
//   c: mark, Down, Up. Checks pointerY unchanged since the mark.
//   d: Circle. Checks the window left state 6 (the pick closes it).
// Only numbers leave: window state, pointerEnabled, pointerY (a line position
// in pixels), frame counts and the route outcome.
// Original project code, GPL-2.0-or-later.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../harness/scenarios');

const DECOMP = 'Xeeynamo/ff7-decomp@d4db3de (reference only, no code) src/field/field_dialog.c FieldDialogAskUpdateStates; include/game.h WindowData';
const WINDOW_DATA = 0x80083274;
const WINDOW_SIZE = 0x30;
const hex = (n) => `0x${n.toString(16)}`;

/** Route limits (as the probes that found these asks) and battle press groups. */
export const ROUTE = Object.freeze({ timeout: 12000, patience: 90, detour: 6, nudge: 300, scene: 6000, talk: 600 });
const BATTLE = [['circle'], ['circle']];

const SETTLE = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600 } },
  { wait: { until: { mem: 'loading', differs: 2 }, timeout: 600 } },
  { wait: { until: { mem: 'loading', equals: 2 }, timeout: 3600 } },
  { wait: { frames: 30 } },
];
export const LOAD = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  ...SETTLE,
];
const circle = [{ buttons: ['circle'], frames: 4 }, { wait: { frames: 56 } }];
// The sixth budget's world entry (#140's 7i timing): enters field 335 every time (16 of 16 probes).
export const ENTER = [
  { wait: { until: { mem: 'game_state', equals: 3 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  { wait: { frames: 600 } },
  ...circle, ...circle, ...circle, ...circle,
  { wait: { frames: 120 } },
  { buttons: ['up'], frames: 120 },
  ...SETTLE,
];

/** The asks attempt 2 found (window = index of g_WindowData). */
export const CANDIDATES = Object.freeze([
  { id: 'kalm-8', save: 'disc1-wm1-kalm', world: true, field: 335, model: 8, window: 0 },
  { id: 'hall-3', save: 'disc1-mds7-w1', world: false, field: 148, model: 3, window: 2 },
]);

export const memoryFor = (c) => {
  const base = WINDOW_DATA + c.window * WINDOW_SIZE;
  const which = c.window === 0 ? ' (semantic/addresses.js dialogPointer/dialogPointerY are window 0\'s)' : '';
  return {
    game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1.' },
    map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
    loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field.' },
    state: { addr: hex(base + 0x2c), type: 'u16', description: `g_WindowData[${c.window}].state (+0x2C, s16 as u16): 6 text done and waiting${which}. ${DECOMP}.` },
    ptr: { addr: hex(base + 0x1a), type: 'u8', description: `g_WindowData[${c.window}].pointerEnabled (+0x1A): 1 while a choice waits in state 6${which}. ${DECOMP}.` },
    y: { addr: hex(base + 0x26), type: 'u16', description: `g_WindowData[${c.window}].pointerY (+0x26, s16 as u16): the chosen line * 16 + 6 while a choice waits${which}. ${DECOMP}.` },
  };
};

export const routeStop = (c) => ({ route: { to: { model: c.model }, ...ROUTE, battle: BATTLE, meshFallback: true, ask: 'stop', report: { outcome: 'o', ask: 'a' } } });
export const press = (b) => [{ buttons: [b], frames: 4 }, { wait: { frames: 16 } }];

const STEPS = {
  // Attempt 3 read y 22 (line 1), 38 after Down and 22 after Up for both candidates; the confirmation pins them.
  a: {
    what: 'stop at the choice',
    input: [{ wait: { frames: 10 } }],
    assert: [{ expect: { mem: 'ptr', equals: 1 }, metric: 'ptr_on' }, { expect: { mem: 'y', equals: 22 }, metric: 'y_22' }],
    metrics: ['y'],
  },
  b: {
    what: 'mark, then Down (4 frames, 16 still)',
    input: [{ wait: { frames: 10 } }, { mark: 'ask' }, ...press('down')],
    assert: [{ change: { mem: 'y', is: 'increased', since: 'ask' }, metric: 'down_ok' }, { expect: { mem: 'y', equals: 38 }, metric: 'y_38' }],
    metrics: ['y'],
  },
  c: {
    what: 'mark, Down, then Up (each 4 frames, 16 still)',
    input: [{ wait: { frames: 10 } }, { mark: 'ask' }, ...press('down'), ...press('up')],
    assert: [{ change: { mem: 'y', is: 'unchanged', since: 'ask' }, metric: 'back_ok' }, { expect: { mem: 'y', equals: 22 }, metric: 'y_22' }],
    metrics: ['y'],
  },
  d: {
    what: 'Circle (4 frames), then wait until the window leaves state 6 (left_wait, timeout 120)',
    input: [{ wait: { frames: 10 } }, { buttons: ['circle'], frames: 4 }, { wait: { until: { mem: 'state', differs: 6 }, timeout: 120 }, metric: 'left_wait' }],
    assert: [{ expect: { mem: 'state', differs: 6 }, metric: 'picked' }],
    metrics: ['left_wait'],
  },
};

export const SCENARIOS = CANDIDATES.flatMap((c) => Object.entries(STEPS).map(([k, st]) => {
  const stillWaiting = k === 'd' ? [] : [{ expect: { mem: 'state', equals: 6 }, metric: 'waiting' }];
  const entry = c.world
    ? `on the world map; wait 600 frames, Circle x4 a second apart, 120 frames, hold Up 120 frames (the sixth budget's entry into field ${c.field}), wait for the field to settle`
    : `(field ${c.field}) and load`;
  return {
    $schema: '../schema/scenario.schema.json',
    format: 2,
    tier: 2,
    name: `save-boot-37${k}-choice-${c.id}`,
    description: `#168 acceptance (seventh budget, attempt 3; generated by runner/test/unit/choice-accept-scenarios.js). Boot harness/saves/${c.save}.json ${entry}, then route to model ${c.model}'s talk range (as the attempt 2 probe that found its choice), talk, press Interact through messages, and stop at the first window waiting in state 6 with its pointer enabled (ask 'stop'; window ${c.window}). Then ${st.what}. Checks${k === 'd' ? '' : ` window ${c.window} still waits in state 6,`} ${{ a: 'its pointerEnabled reads 1 and its pointerY 22 (line 1)', b: 'its pointerY increased since the mark, to 38 (line 2)', c: 'its pointerY is unchanged since the mark (22)', d: 'the window left state 6' }[k]}, field ${c.field}, and that a rerun matches. Reports the route outcome (o), the window it stopped at (a, index + 1; ${c.window + 1} expected), and pointerY (y) or the frames to leave state 6.`,
    boot: { disc: 1, save: c.save, slot: 1 },
    memory: memoryFor(c),
    input: [...(c.world ? ENTER : LOAD), routeStop(c), ...st.input],
    assert: [
      ...stillWaiting,
      ...st.assert,
      { expect: { mem: 'map_cur', equals: c.field } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['o', 'a', ...stillWaiting.map((x) => x.metric), ...st.assert.map((x) => x.metric), ...st.metrics, 'match'],
  };
}));

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const s of SCENARIOS) writeFileSync(path.join(OUT, `${s.name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${SCENARIOS.length} scenarios`);
}
