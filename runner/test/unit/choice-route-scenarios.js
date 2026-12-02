#!/usr/bin/env node
// #168 (fifth budget, attempt 1; first written for the fourth budget): generate the Tier 2 probes that look for a
// choice window (field opcode ask) by routing to talkable models.
//
//   node runner/test/unit/choice-route-scenarios.js
//
// Writes harness/scenarios/save-boot-32*.json. Each probe loads a generated
// save, then chains route steps (runner/route.js, PR #282) to the talk range
// of each talkable model in turn, talks (Interact while facing the model) and
// presses on through every message. The route's `ask: 'note'` records the
// first window that waited in state 6 with its pointer enabled. Talkable
// models (TalkOff 0) per field: notes/168-choice-cursor.md, fresh budget
// attempt 2. Only numbers leave: per model, how the route ended (o<k>,
// ROUTE_OUTCOME; 0 not run), the triangles left on the path to the goal
// (r<k>; 1 in a goal triangle, 0 no path), the frames until a window opened
// (t<k>, 0 none) and the window that showed a choice (a<k>, index + 1; 0 none).
// Attempt 1 read t<k> = a<k> = 0 for all eight models, and the talk phase
// only runs when a route ends reached or stuck, so attempt 2 asks why: two
// models per probe with o<k> and r<k>. mds7st1's first goal is model 7, a
// control: #224 talked to it (a plain message), so a routed talk must open
// a window there if model goals and the talk phase work at all.
// Attempt 2: model 7's route left field mode (outcome 4) and model 5 then
// had no path (7); nmkin_1's routes to 2 and 3 timed out with 6 and 9
// triangles left. Attempt 3 drives scenes (`scene`: press through windows,
// wait out other modes, re-plan), nudges on stalls and doubles the timeout.
// For model 7, s7 (smode: the first other game mode a drive saw) replaces r7.
// Attempt 3 met a random battle on the way to model 7 (s7 2) and timed out in
// it. Fifth budget, attempt 1: routes fight battles with #297's `battle`
// option (Circle groups, as #120 stretch 3), fall back on a consistent
// walkmesh source after a battle (`meshFallback`), drive scenes for longer,
// and cover every talkable model in mds7st1 (7 control, 5, 8, 4, 6, 9) over
// three probes. Per model: o<k>, b<k> (battles fought), t<k>, a<k>.
// Attempt 1 (fifth budget): o7 5 with b7 1 (the battle was fought, then no
// readable walkmesh), o5 5 (still none), o8 o4 o6 o9 7 (no path). Attempt 2
// asks why the re-plan after the battle fails (mf7: replanCode, 7/8 a
// fallback source used; mw7: frames waited; mp7: triangle + 1) and routes to
// model 5 straight from the start.
// Original project code, GPL-2.0-or-later.

import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../../../harness/scenarios');

/** Route limits per model: walk, stall patience, sidesteps, nudge and scene-drive frames, talk frames. */
export const ROUTE = Object.freeze({ timeout: 12000, patience: 90, detour: 6, nudge: 300, scene: 6000, talk: 600 });
/** Battle press groups (#297, #120 stretch 3: Circle wins md1_2's random battle). */
export const BATTLE = Object.freeze([['circle'], ['circle']]);

/** The fields probed: save, field ID, and the talkable models routed to, in order. */
export const PROBES = Object.freeze([
  // Attempt 2: model 7's route fought one battle, then the walkmesh stayed unreadable (o7 5), and model 5's
  // route then started with no mesh. Models 8, 4, 6 and 9 had no path from the start (o 7) and are dropped.
  // 34a: model 7 alone, with the re-plan diagnostics. 34b: model 5 alone, straight from the start.
  { name: 'save-boot-34a-choice-route-mds7st1-7', save: 'disc1-mds7st1', field: 144, models: [7], report: { 7: ['outcome', 'battles', 'smode', 'mfail', 'mwait', 'mpos', 'talk', 'ask'] } },
  { name: 'save-boot-34b-choice-route-mds7st1-5', save: 'disc1-mds7st1', field: 144, models: [5], report: { 5: ['outcome', 'battles', 'remain', 'smode', 'mfail', 'mwait', 'talk', 'ask'] } },
]);

const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field.' },
};

const LOAD = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  // segments/field-loaded.json without its load_done metric (#77's rule: loading leaves 2, then reads 2 again).
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600 } },
  { wait: { until: { mem: 'loading', differs: 2 }, timeout: 600 } },
  { wait: { until: { mem: 'loading', equals: 2 }, timeout: 3600 } },
  { wait: { frames: 30 } },
];

/** Metric name prefixes for the reported route keys. */
export const PREFIX = Object.freeze({ outcome: 'o', remain: 'r', smode: 's', battles: 'b', mfail: 'mf', mwait: 'mw', mpos: 'mp', talk: 't', ask: 'a' });
const DEFAULT_REPORT = ['outcome', 'battles', 'talk', 'ask'];
const reportOf = (p, k) => Object.fromEntries((p.report?.[k] ?? DEFAULT_REPORT).map((key) => [key, `${PREFIX[key]}${k}`]));

const routeTo = (p) => (k) => ({ route: { to: { model: k }, ...ROUTE, battle: BATTLE, meshFallback: true, ask: 'note', report: reportOf(p, k) } });

export const SCENARIOS = PROBES.map((p) => ({
  $schema: '../schema/scenario.schema.json',
  format: 2,
  tier: 2,
  name: p.name,
  description: `#168 fifth budget, attempt 2 (diagnostic; generated by runner/test/unit/choice-route-scenarios.js). Boot harness/saves/${p.save}.json (field ${p.field}) and load, wait 30 frames, then for each talkable model ${p.models.join(', ')} in turn: route over the walkmesh to its talk range (at most ${ROUTE.timeout} frames, patience ${ROUTE.patience}, up to ${ROUTE.detour} detours, a ${ROUTE.nudge}-frame nudge per stall, and scene drives of up to ${ROUTE.scene} frames that press through windows, fight battles by pressing Circle every 30 frames, wait out other game modes and re-plan; after a battle a consistent single walkmesh source is used if the header and pointers disagree), face it and tap Interact until a message window opens (at most ${ROUTE.talk} frames), and press Interact through every waiting window until all are closed; ask 'note' records the first window seen waiting in state 6 with pointerEnabled 1, in the talk or a scene drive (a choice; pressing on picks the pointed option). Metrics per model k: o<k> (how the route ended: 1 reached, 2 stuck, 3 timeout, 4 left, 5 no mesh, 6 no goal, 7 no path; 0 not run), r<k> (triangles left on the path to the goal; 1 in a goal triangle, 0 no path), b<k> (battles fought on the way), s<k> (the first game mode other than field a scene drive saw), mf<k> (why the first re-plan after a scene drive could not read the walkmesh: 1-4 walkmesh errors, 5 no player, 6 triangle out of range, 7/8 a single source was used instead; 0 none), mw<k> (most frames a re-plan waited for a good read), mp<k> (the player's triangle + 1 at that failure), t<k> (frames until a window opened, 0 none) and a<k> (the choice window, index + 1, 0 none). Check: still in field ${p.field}. Only those numbers leave.`,
  boot: { disc: 1, save: p.save, slot: 1 },
  memory: MEMORY,
  input: [...LOAD, ...p.models.map(routeTo(p))],
  assert: [{ expect: { mem: 'map_cur', equals: p.field } }],
  metrics: p.models.flatMap((k) => Object.values(reportOf(p, k))),
}));

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const s of SCENARIOS) writeFileSync(path.join(OUT, `${s.name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${SCENARIOS.length} scenarios`);
}
