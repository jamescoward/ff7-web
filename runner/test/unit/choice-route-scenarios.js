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
// Attempt 2 (fifth budget): mf7 2 for 600 frames after the battle (walkmesh
// error, not covered by meshFallback) and o5 7 (no path): only model 7 is
// reachable in mds7st1, so it has no reachable ask. Attempt 3 (the last in
// this budget) moves to Kalm: boot disc1-wm1-kalm on the world map, close its
// window with Circle x4 and hold Up into the town (#140's 7i: game_state 1,
// measured; that it is Kalm is a hypothesis), wait for the field to settle and
// report its ID (map_cur), then route to one of models 1-4 per probe.
// Attempt 3 results: every probe stopped before its route (o 0) on the world
// map (map_cur 2, field_ok 0). The entry pressed Circle before window 0 had
// opened; the 600-frame wait above (as save-boot-7-world-kalm) is the fix,
// not yet run in Tier 2.
// Sixth budget (agent default, Trip mode rule 11), attempt 1: the same four
// Kalm probes with that wait, so the entry matches #140's 7i exactly.
// Attempt 1 results: field 335 entered every time; models 1-2 talk plainly,
// 3-4 stuck. Attempt 2: models 5-8 in the same field.
// Attempt 2 results: 6-8 talk plainly, 5 stuck. Attempt 3 leaves field 335
// through gateways 0-3 and talks to model 1 or 2 in the field beyond.
// Attempt 3 results: no ask in fields 328/329 either; budget closed (PR #326).
// Seventh budget (owner, 2026-12-03), attempt 1: the Beginner's Hall, one of
// mds7_w1..w3 (148-150): generated saves and routed talks to models 1-8.
// Attempt 2: the route looks before pressing (ask windows turn the pointer on
// a frame late); w1, w2 and Kalm's talkers again, and a w3 load diagnostic.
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

/** What the Kalm probes report per model (with map_cur and field_ok). */
const KALM_REPORT = Object.freeze(['outcome', 'path', 'remain', 'battles', 'talk', 'ask']);

/** The fields probed: save, field ID, and the talkable models routed to, in order. */
export const PROBES = Object.freeze([
  // Attempt 2: model 7's route fought one battle, then the walkmesh stayed unreadable (o7 5), and model 5's
  // route then started with no mesh. Models 8, 4, 6 and 9 had no path from the start (o 7) and are dropped.
  // 34a: model 7 alone, with the re-plan diagnostics. 34b: model 5 alone, straight from the start.
  // Attempt 2: only model 7 is reachable in mds7st1 (5 has no path either), and its talk is #224's plain
  // message, so mds7st1 is closed as an ask source. Attempt 3: Kalm, entered from the world map (`world`:
  // the save boots on the world map at location `field`; the field entered is reported as map_cur).
  // One model per probe (8 metrics at most), so each route starts from the same entry point.
  // Sixth budget (closed, PR #326): field 335 and its neighbours 328 and 329 have no reachable ask.
  // Seventh budget (owner, 2026-12-03: "the Beginner's Hall ... lots of people with dialog options"), attempt 1:
  // the Beginner's Hall is one of mds7_w1..w3 (fields 148-150; hypothesis: upstairs in the Sector 7 weapon shop).
  // A generated save per field (as #99's boot points) and one probe per model 1-8, so every route starts at load.
  // Attempt 1: w1 models 2-3 and w2 models 3-4 talked with no choice noted; w3 never loaded (o 0, field check
  // failed). Then the cause of six budgets of "talks, no choice" showed up in the route itself: an ask window
  // turns its pointer on one frame after state 6 and Circle in that frame picks, so the talk phase picked the
  // first option before it could see the choice. runner/route.js now looks ROUTE_ASK_LOOK frames first (with
  // ask). Attempt 2 reruns w1 and w2, the five field 335 models that talked (sixth budget), and diagnoses w3.
  ...[['w1', 148], ['w2', 149]].flatMap(([n, field]) => [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({
    name: `save-boot-36-choice-route-mds7-${n}-${k}`, save: `disc1-mds7-${n}`, field, models: [k], report: { [k]: KALM_REPORT },
  }))),
  { name: 'save-boot-36-choice-route-mds7-w3-1', save: 'disc1-mds7-w3', field: 150, models: [1], diag: true },
  ...[1, 2, 6, 7, 8].map((k) => ({
    name: `save-boot-35-choice-route-kalm-${k}`, save: 'disc1-wm1-kalm', world: true, field: 2, models: [k], report: { [k]: KALM_REPORT },
  })),
]);

const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field.' },
};

// segments/field-loaded.json without its load_done metric (#77's rule: loading leaves 2, then reads 2 again).
const SETTLE = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600 } },
  { wait: { until: { mem: 'loading', differs: 2 }, timeout: 600 } },
  { wait: { until: { mem: 'loading', equals: 2 }, timeout: 3600 } },
  { wait: { frames: 30 } },
];
const LOAD = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  ...SETTLE,
];
const circle = [{ buttons: ['circle'], frames: 4 }, { wait: { frames: 56 } }];
// From the world map (#140 attempt 3, save-boot-7i: measured to end in field mode): load as save-boot-7 does
// (Circle every 30 frames until the world, game_state 3), Circle x4 a second apart to close the entry window,
// 120 frames, then hold Up for 120 frames; then wait for the field and its settle.
const ENTER = [
  { wait: { until: { mem: 'game_state', equals: 3 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  // Attempt 3 pressed the Circles straight away and never left the world map (map_cur 2, field_ok 0): window 0
  // only reads state 6 after ~600 frames (save-boot-7h), and save-boot-7-world-kalm waits 600 frames first.
  { wait: { frames: 600 } },
  ...circle, ...circle, ...circle, ...circle,
  { wait: { frames: 120 } },
  { buttons: ['up'], frames: 120 },
  ...SETTLE,
];

/** Metric name prefixes for the reported route keys. */
export const PREFIX = Object.freeze({ outcome: 'o', path: 'p', remain: 'r', smode: 's', battles: 'b', mfail: 'mf', mwait: 'mw', mpos: 'mp', talk: 't', ask: 'a' });
const DEFAULT_REPORT = ['outcome', 'battles', 'talk', 'ask'];
const reportOf = (p, k) => Object.fromEntries((p.report?.[k] ?? DEFAULT_REPORT).map((key) => [key, `${PREFIX[key]}${k}`]));

// Sixth budget, attempt 3: out through a gateway first (no talk, so no ask either: the loader requires talk for ask).
const gatewayRoute = (g) => { const { talk, ...walk } = ROUTE; return { route: { to: { gateway: g }, ...walk, battle: BATTLE, meshFallback: true, report: { outcome: 'g' } } }; };
const routeTo = (p) => (k) => ({ route: { to: { model: k }, ...ROUTE, battle: BATTLE, meshFallback: true, ask: 'note', report: reportOf(p, k) } });

const where = (p) => (p.world ? `on the world map (location ${p.field}); wait 600 frames for the entry window, close it with Circle x4 a second apart, wait 120 frames and hold Up for 120 frames (#140's 7i: this ends in field mode), then wait for the field to load and settle (game_state 1, loading leaves 2 and reads 2 again)` : `(field ${p.field}) and load`);

export const SCENARIOS = PROBES.map((p) => ({
  $schema: '../schema/scenario.schema.json',
  format: 2,
  tier: 2,
  name: p.name,
  description: `#168 seventh budget, attempt 2 (diagnostic; talks look ROUTE_ASK_LOOK frames before pressing on a waiting window; generated by runner/test/unit/choice-route-scenarios.js). Boot harness/saves/${p.save}.json ${where(p)}${p.gateway === undefined ? '' : `, route to that field's gateway ${p.gateway} with the same limits and scene drives (metric g: its route outcome), then wait for the next field to load and settle`}, wait 30 frames, then for each talkable model ${p.models.join(', ')} in turn: route over the walkmesh to its talk range (at most ${ROUTE.timeout} frames, patience ${ROUTE.patience}, up to ${ROUTE.detour} detours, a ${ROUTE.nudge}-frame nudge per stall, and scene drives of up to ${ROUTE.scene} frames that press through windows, fight battles by pressing Circle every 30 frames, wait out other game modes and re-plan; after a battle a consistent single walkmesh source is used if the header and pointers disagree), face it and tap Interact until a message window opens (at most ${ROUTE.talk} frames), and press Interact through every waiting window until all are closed; ask 'note' records the first window seen waiting in state 6 with pointerEnabled 1, in the talk or a scene drive (a choice; pressing on picks the pointed option). Metrics per model k: o<k> (how the route ended: 1 reached, 2 stuck, 3 timeout, 4 left, 5 no mesh, 6 no goal, 7 no path; 0 not run), p<k> (triangles on the planned path at the start), r<k> (triangles left on the path to the goal; 1 in a goal triangle, 0 no path), b<k> (battles fought on the way), s<k> (the first game mode other than field a scene drive saw), mf<k> (why the first re-plan after a scene drive could not read the walkmesh: 1-4 walkmesh errors, 5 no player, 6 triangle out of range, 7/8 a single source was used instead; 0 none), mw<k> (most frames a re-plan waited for a good read), mp<k> (the player's triangle + 1 at that failure), t<k> (frames until a window opened, 0 none) and a<k> (the choice window, index + 1, 0 none). ${p.gateway !== undefined ? 'Also reported: map_cur (the field entered last). Check: in field mode at the end' : p.world ? 'Also reported: map_cur (the field entered). Check: still in field mode (field_ok)' : `Check: still in field ${p.field}`}. Only those numbers leave.`,
  boot: { disc: 1, save: p.save, slot: 1 },
  memory: MEMORY,
  input: [...(p.world ? ENTER : LOAD), ...(p.gateway === undefined ? [] : [gatewayRoute(p.gateway), ...SETTLE]), ...p.models.map(routeTo(p))],
  assert: [p.gateway !== undefined ? { expect: { mem: 'game_state', equals: 1 } } : p.world ? { expect: { mem: 'game_state', equals: 1 }, metric: 'field_ok' } : { expect: { mem: 'map_cur', equals: p.field } }],
  // diag (w3, seventh budget attempt 2): where the load ended when the field check failed.
  metrics: [...(p.diag ? ['map_cur', 'game_state', 'loading'] : []), ...(p.gateway !== undefined ? ['map_cur', 'g'] : p.world ? ['map_cur', 'field_ok'] : []), ...p.models.flatMap((k) => Object.values(reportOf(p, k)))],
}));

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  for (const s of SCENARIOS) writeFileSync(path.join(OUT, `${s.name}.json`), `${JSON.stringify(s, null, 2)}\n`);
  console.log(`wrote ${SCENARIOS.length} scenarios`);
}
