// Unit: #120's touch-action playthrough files are the generator's output, and
// the generator uses only touch-layer actions. No emulator.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { S5L_PROBES, S5_BIGGS_SNAPSHOT, S5K_M4_DIRS, S5K_SWEEP_METRICS, S5K_MODELS, S5K_PROBES, stretch5Biggs, stretch5BiggsScenario, stretch5Second, stretch5SecondScenario, S5J_M_METRICS, S5J_METRICS, S5J_MODELS, S5J_PANEL, S5J_PROBES, s5jPrefix, stretch5Jessie, stretch5JessieScenario, S5B_METRICS, stretch5Barret, stretch5BarretScenario, S5H_METRICS, S5H_STEP, S5H_TAPS, stretch5Hint, stretch5HintScenario, S5_BOOT, S5_DIAG_TIMEOUT, S5_GATEWAY, S5_TALK, S5I_AFTER, S5I_FACE, S5I_LONG, S5I_M3_METRICS, S5I_M6_METRICS, S5I_METRICS, S5I_PROBES, stretch5Interact, stretch5InteractScenario, S4_BOOT, S4_END_FIELD, S4_GATEWAY, S4_SNAPSHOT, playthrough4Scenario, stretch4, S3_BATTLE, S3_BOOT, S3_END_FIELD, S3_GATEWAY, S3_SNAPSHOT, playthrough3Scenario, stretch3, STRETCHES, STRETCH2_SEGMENT, playthrough2Scenario, playthroughScenario, stretch2, DIAG_END, DIAG_LEGS, DIAG_MEMORY, DIAG_MODELS, DIAG_RUN, DRAG_DIRECTIONS, FIELD_ENTITY_STRIDE, GATEWAY_FIELDS, MEMORY, stretch2Diagnostic, WIDGET_COMMAND, WIDGET_NONE, WIDGET_TARGET, battleTurn, dragButtons, playthroughFiles, serialise, stretch1 } from './playthrough-scenarios.js';
import { ADDRESS_TABLE, FIELD_GATEWAYS, BATTLE_WIDGET_COMMAND, BATTLE_WIDGET_NONE, BATTLE_WIDGET_TARGET } from '../../../semantic/addresses.js';
import { BATTLE_PANEL_ACTIONS, FIELD_ACTIONS, NAMING_ACTIONS } from '../../../semantic/controls.js';

describe('#120 touch playthrough', () => {
  test('committed files equal playthrough-scenarios.js (run node runner/test/unit/playthrough-scenarios.js to fix)', () => {
    for (const { file, data } of playthroughFiles()) {
      assert.equal(readFileSync(file, 'utf8'), serialise(data), path.basename(file));
    }
  });

  test('drag directions are field-drag.js output: one or two d-pad bits, never Cross (run)', () => {
    assert.deepEqual(dragButtons('up'), ['up']);
    assert.deepEqual(dragButtons('right'), ['right']);
    assert.deepEqual(dragButtons('up-left').sort(), ['left', 'up']);
    assert.deepEqual(dragButtons('down-right').sort(), ['down', 'right']);
    assert.throws(() => dragButtons('north'), RangeError);
  });

  test('every button the script holds is one a touch control offers', () => {
    const offered = new Set([
      ...DRAG_DIRECTIONS.flatMap((d) => dragButtons(d)),
      ...FIELD_ACTIONS.map((a) => a.button),
      ...Object.values(BATTLE_PANEL_ACTIONS).map((a) => a.button),
    ]);
    const held = [];
    for (const step of stretch1().steps) {
      if (step.buttons) held.push(...step.buttons);
      if (step.wait?.press) held.push(...step.wait.press.buttons);
    }
    assert.ok(held.length > 0);
    for (const b of held) assert.ok(offered.has(b), b);
  });

  test('a battle turn is the panel plan, select, then Confirm, each followed by its widget wait', () => {
    const t = battleTurn(0, 'm');
    assert.equal(t[0].metric, 'm');
    assert.deepEqual(t[0].wait.until, { mem: 'widget', equals: 1 });
    const presses = t.filter((s) => s.buttons).map((s) => s.buttons[0]);
    assert.deepEqual(presses, [BATTLE_PANEL_ACTIONS.select.button, BATTLE_PANEL_ACTIONS.confirm.button]);
    assert.deepEqual(t.at(-1).wait.until, { mem: 'widget', equals: 0xffff });
    // A plan to a lower row adds its cursor presses before select.
    assert.ok(battleTurn(1).filter((s) => s.buttons).length > 2);
  });

  test('widget waits use the semantic/ battleMenuWidget values, read as u16', () => {
    assert.equal(MEMORY.widget.type, 'u16');
    assert.equal(WIDGET_NONE, BATTLE_WIDGET_NONE & 0xffff);
    assert.equal(WIDGET_NONE, 0xffff);
    assert.equal(WIDGET_TARGET, BATTLE_WIDGET_TARGET & 0xffff);
    assert.equal(WIDGET_COMMAND, BATTLE_WIDGET_COMMAND & 0xffff);
    const values = new Set();
    const walk = (steps) => {
      for (const s of steps) if (s.wait?.until?.mem === 'widget') values.add(s.wait.until.equals);
    };
    walk(stretch1().steps);
    walk(battleTurn(0));
    assert.deepEqual([...values].sort((a, b) => a - b), [WIDGET_TARGET, WIDGET_COMMAND, WIDGET_NONE].sort((a, b) => a - b));
  });

  test('memory addresses match the semantic address table', () => {
    const names = { game_state: 'gameState', map_cur: 'fieldId', loading: 'fieldLoading', widget: 'battleMenuWidget', row0: 'battleCommandRow0', hp0: 'partyHp0' };
    for (const [mem, entry] of Object.entries(names)) {
      const e = ADDRESS_TABLE.entries.find((x) => x.name === entry);
      assert.ok(e, entry);
      assert.equal(Number(MEMORY[mem].addr), e.address, mem);
      assert.equal(e.status, 'confirmed', entry);
    }
  });
  test('diagnostic: player memory matches the semantic address table; gateway derefs use fieldTriggers and FIELD_GATEWAYS', () => {
    for (const [mem, entry] of Object.entries({ pos_x: 'fieldX', pos_y: 'fieldY' })) {
      const e = ADDRESS_TABLE.entries.find((x) => x.name === entry);
      assert.ok(e, entry);
      assert.equal(Number(DIAG_MEMORY[mem].addr), e.address, mem);
      assert.equal(e.status, 'confirmed', entry);
    }
    const trig = ADDRESS_TABLE.entries.find((x) => x.name === 'fieldTriggers');
    assert.equal(trig.status, 'confirmed');
    for (const [mem, field] of [['gw1_x1', 'x1'], ['gw1_y1', 'y1'], ['gw1_x2', 'x2'], ['gw1_y2', 'y2']]) {
      assert.equal(Number(DIAG_MEMORY[mem].addr), trig.address, mem);
      assert.equal(Number(DIAG_MEMORY[mem].deref), FIELD_GATEWAYS.offset + FIELD_GATEWAYS.size + GATEWAY_FIELDS[field], mem);
    }
  });

  test('#204 diagnostic: up-left 2400, up 200 (to #200\'s stall), 30 frames still; Interact taps; model signs against Cloud', () => {
    assert.deepEqual(DIAG_LEGS, [['up-left', 2400], ['up', 200]]);
    assert.ok(['models-y', 'models-line'].includes(DIAG_RUN), DIAG_RUN);
    const steps = stretch2Diagnostic().steps;
    const frames = steps.reduce((n, s) => n + (s.frames ?? s.wait?.frames ?? 0), 0);
    assert.equal(frames, 30 + 2400 + 200 + 30);
    const offered = new Set([...DRAG_DIRECTIONS.flatMap((d) => dragButtons(d)), ...FIELD_ACTIONS.map((a) => a.button)]);
    for (const s of steps) for (const b of s.buttons ?? []) assert.ok(offered.has(b), b);
    // The model positions are fieldX/fieldY elements 1..6 (the table's stride).
    const fx = ADDRESS_TABLE.entries.find((x) => x.name === 'fieldX');
    const fy = ADDRESS_TABLE.entries.find((x) => x.name === 'fieldY');
    assert.equal(fx.stride, FIELD_ENTITY_STRIDE);
    assert.equal(fy.stride, FIELD_ENTITY_STRIDE);
    assert.deepEqual(DIAG_MODELS, [1, 2, 3, 4, 5, 6]);
    for (const k of DIAG_MODELS) {
      assert.equal(Number(DIAG_MEMORY[`m${k}_x`].addr), fx.address + k * fx.stride, `m${k}_x`);
      assert.equal(Number(DIAG_MEMORY[`m${k}_y`].addr), fy.address + k * fy.stride, `m${k}_y`);
    }
    // Model and player positions are both raw, so their compares have no shift; gateway lines are field units (shift 12).
    for (const a of DIAG_END.assert) {
      if (!a.compare) continue;
      assert.ok(DIAG_MEMORY[a.compare.mem] && DIAG_MEMORY[a.compare.with], a.compare.mem);
      assert.equal(a.compare.shift, a.compare.mem.startsWith('gw') ? 12 : 0, a.compare.mem);
    }
    const known = new Set([...DIAG_END.assert.map((a) => a.metric).filter(Boolean), ...Object.keys(DIAG_MEMORY), ...Object.keys(MEMORY)]);
    for (const m of DIAG_END.metrics) assert.ok(known.has(m), m);
    assert.ok(DIAG_END.metrics.length <= 8);
  });
});

describe('#120 stretch 2 (touch-s2-md1-2)', () => {
  test('boots from stretch 1\'s snapshot and keeps touch-md1-2', () => {
    const s1 = playthroughScenario(STRETCHES.map((f) => f()));
    const sc = playthrough2Scenario(stretch2());
    assert.equal(sc.boot.from, s1.snapshot);
    assert.equal(sc.snapshot, 'touch-md1-2');
    assert.ok(sc.name > s1.name, 'sorts after touch-playthrough, so Tier 2 runs it later');
    assert.deepEqual(sc.input, [{ segment: STRETCH2_SEGMENT }]);
  });

  test('the naming plan is the touch layer\'s "Use default name" action, and the route drives scenes', () => {
    const route = stretch2().steps.find((s) => s.route).route;
    assert.deepEqual(route.naming, NAMING_ACTIONS.useDefault.sequence.map((g) => [...g]));
    assert.ok(route.scene > 0, 'scene driving on');
    assert.deepEqual(route.to, { gateway: 1 });
  });

  test('stretch 2 holds no raw button script: only the route step and waits', () => {
    for (const s of stretch2().steps) {
      assert.ok(!s.buttons, 'no raw press');
      assert.ok(s.route || (s.wait && !s.wait.press), JSON.stringify(s));
    }
  });

  test('stretch 2 memory matches the semantic address table (confirmed entries)', () => {
    const sc = playthrough2Scenario(stretch2());
    const names = { game_state: 'gameState', map_cur: 'fieldId', loading: 'fieldLoading', hp0: 'partyHp0', event_cmd: 'fieldEventCmd' };
    for (const [mem, entry] of Object.entries(names)) {
      const e = ADDRESS_TABLE.entries.find((x) => x.name === entry);
      assert.equal(Number(sc.memory[mem].addr), e.address, mem);
      assert.equal(e.status, 'confirmed', entry);
    }
  });
});

describe('#120 stretch 3 attempt 2 (touch-s3-md1-2-gw1)', () => {
  test('boots from stretch 2\'s snapshot, sorts after it, and routes to gateway 1', () => {
    const s2 = playthrough2Scenario(stretch2());
    const seg = stretch3();
    const sc = playthrough3Scenario(seg);
    assert.equal(S3_BOOT, s2.snapshot);
    assert.equal(sc.boot.from, s2.snapshot);
    assert.ok(sc.name > s2.name, sc.name);
    assert.deepEqual(sc.input, [{ segment: seg.name }]);
    assert.ok(sc.metrics.length <= 8);
    assert.deepEqual(seg.steps.find((s) => s.route).route.to, { gateway: S3_GATEWAY });
  });

  test('pins the field gateway 1 leads to, and keeps a snapshot there for the next stretch', () => {
    const sc = playthrough3Scenario(stretch3());
    assert.equal(S3_END_FIELD, 119, 'measured in Tier 2 (PR #297, 3f951b5)');
    assert.deepEqual(sc.assert.find((a) => a.metric === 'at_end'), { expect: { mem: 'map_cur', equals: S3_END_FIELD }, metric: 'at_end' });
    assert.ok(sc.assert.some((a) => a.expect && a.expect.mem === 'game_state' && a.expect.equals === 1), 'field mode');
    assert.ok(sc.assert.some((a) => a.sameState === 'rerun' && a.metric === 'match'));
    assert.equal(sc.snapshot, S3_SNAPSHOT);
    assert.ok(stretch3().steps.find((s) => s.route).route.meshFallback, 'the single-source fallback is on');
  });

  test('battles are driven with the battle panel\'s select and Confirm only; no raw button script', () => {
    const route = stretch3().steps.find((s) => s.route).route;
    assert.deepEqual(route.battle, [[BATTLE_PANEL_ACTIONS.select.button], [BATTLE_PANEL_ACTIONS.confirm.button]]);
    assert.deepEqual([...S3_BATTLE], [BATTLE_PANEL_ACTIONS.select.button, BATTLE_PANEL_ACTIONS.confirm.button]);
    assert.ok(route.scene > 0, 'scene driving on');
    for (const s of stretch3().steps) {
      assert.ok(!s.buttons, 'no raw press');
      assert.ok(s.route || (s.wait && !s.wait.press), JSON.stringify(s));
    }
  });
});

describe('#120 stretch 4 (touch-s4-f119-gw2)', () => {
  test('boots from stretch 3\'s snapshot, sorts after it, and routes to gateway 2', () => {
    const s3 = playthrough3Scenario(stretch3());
    const seg = stretch4();
    const sc = playthrough4Scenario(seg);
    assert.equal(S4_BOOT, s3.snapshot);
    assert.equal(sc.boot.from, s3.snapshot);
    assert.ok(sc.name > s3.name, sc.name);
    assert.deepEqual(sc.input, [{ segment: seg.name }]);
    assert.ok(sc.metrics.length <= 8);
    const route = seg.steps.find((s) => s.route).route;
    assert.deepEqual(route.to, { gateway: S4_GATEWAY });
    assert.equal(S4_GATEWAY, 2, 'probes on PR #306: gateway 2 leads on');
    assert.ok(route.meshFallback && route.scene > 0);
    for (const name of Object.values(route.report)) assert.ok(sc.metrics.includes(name), name);
  });

  test('pins the field gateway 2 leads to, and keeps a snapshot there for the next stretch', () => {
    const sc = playthrough4Scenario(stretch4());
    assert.equal(S4_END_FIELD, 120, 'measured in Tier 2 (PR #306, 75354a2)');
    assert.deepEqual(sc.assert.find((a) => a.metric === 'at_end'), { expect: { mem: 'map_cur', equals: S4_END_FIELD }, metric: 'at_end' });
    assert.ok(sc.assert.some((a) => a.expect && a.expect.mem === 'game_state' && a.expect.equals === 1), 'field mode');
    assert.ok(sc.assert.some((a) => a.expect && a.expect.mem === 'hp0'), 'HP above 0');
    assert.ok(sc.assert.some((a) => a.sameState === 'rerun' && a.metric === 'match'));
    assert.equal(sc.snapshot, S4_SNAPSHOT);
  });

  test('touch actions only: drag routing, scene Interact and the battle panel', () => {
    const seg = stretch4();
    const route = seg.steps.find((s) => s.route).route;
    assert.deepEqual(route.battle, [[BATTLE_PANEL_ACTIONS.select.button], [BATTLE_PANEL_ACTIONS.confirm.button]]);
    for (const s of seg.steps) {
      assert.ok(!s.buttons, 'no raw press');
      assert.ok(s.route || (s.wait && !s.wait.press), JSON.stringify(s));
    }
  });
});

describe('#120 stretch 5, fresh budget, attempt 1 (touch-s5i-* probes at the barrier)', () => {
  const interact = FIELD_ACTIONS.find((a) => a.id === 'interact').button;

  test('one probe per drag direction, plus model 3 from the barrier and model 6 with a longer route', () => {
    assert.deepEqual(S5I_PROBES.map((p) => p.dir ?? `m${p.model}`), [...DRAG_DIRECTIONS, 'm3', 'm6']);
    assert.equal(S5_BOOT, playthrough4Scenario(stretch4()).snapshot);
    assert.equal(S5_GATEWAY, 1, 'first budget attempt 1 (PR #307): gateway 1 is the only gateway on');
    assert.ok(S5I_LONG > S5_DIAG_TIMEOUT, 'model 6 timed out 2 triangles short at the diagnostic limit');
    const names = new Set();
    for (const p of S5I_PROBES) {
      const seg = stretch5Interact(p);
      const sc = stretch5InteractScenario(seg, p);
      names.add(sc.name);
      assert.equal(sc.boot.from, S5_BOOT);
      assert.ok(sc.name > 'touch-s4-f119-gw2', sc.name);
      assert.deepEqual(sc.input, [{ segment: seg.name }]);
      assert.ok(sc.metrics.length <= 8);
      assert.equal(sc.snapshot, undefined, 'a probe keeps no snapshot');
      assert.deepEqual(sc.assert.find((a) => a.expect && a.expect.mem === 'map_cur'), { expect: { mem: 'map_cur', differs: S4_END_FIELD } });
      const routes = seg.steps.filter((s) => s.route).map((s) => s.route);
      const last = routes[routes.length - 1];
      assert.deepEqual(last.to, { gateway: S5_GATEWAY }, 'every probe ends with a route to gateway 1');
      assert.equal(last.timeout, S5I_AFTER);
      for (const r of routes) assert.ok(r.meshFallback && r.scene > 0, 'scene driving and mesh fallback on every route');
      // Every metric is reported by exactly one route step (or is map_cur, a memory read).
      const reported = routes.flatMap((r) => Object.values(r.report));
      assert.deepEqual([...reported, 'map_cur'].sort(), [...sc.metrics].sort());
      if (p.dir !== undefined) {
        assert.deepEqual(sc.metrics, [...S5I_METRICS]);
        assert.deepEqual(routes[0], { ...routes[0], to: { gateway: S5_GATEWAY }, timeout: S5_DIAG_TIMEOUT }, 'the stall route, as attempt 3\'s touch-s5d-gw1');
        const presses = seg.steps.filter((s) => s.buttons);
        assert.deepEqual(presses, [{ buttons: dragButtons(p.dir), frames: S5I_FACE }, { buttons: [interact], frames: 4 }]);
        assert.ok(seg.steps.indexOf(presses[0]) > seg.steps.findIndex((s) => s.route), 'face and tap after the stall');
      } else {
        assert.deepEqual(sc.metrics, [...(p.model === 3 ? S5I_M3_METRICS : S5I_M6_METRICS)]);
        const t = routes.find((r) => r.to.model !== undefined);
        assert.deepEqual(t.to, { model: p.model });
        assert.equal(t.talk, S5_TALK);
        assert.equal(t.timeout, p.model === 3 ? S5_DIAG_TIMEOUT : S5I_LONG);
        assert.equal(routes.length, p.model === 3 ? 3 : 2, 'model 3 is approached from the barrier stall');
      }
    }
    assert.equal(names.size, S5I_PROBES.length);
  });

  test('probes use touch actions only: drags, Interact, drag routing and the battle panel', () => {
    for (const p of S5I_PROBES) {
      for (const s of stretch5Interact(p).steps) {
        if (s.buttons) {
          const ok = JSON.stringify(s.buttons) === JSON.stringify([interact]) || DRAG_DIRECTIONS.some((d) => JSON.stringify(dragButtons(d)) === JSON.stringify(s.buttons));
          assert.ok(ok, JSON.stringify(s));
        } else {
          assert.ok(s.route || (s.wait && !s.wait.press), JSON.stringify(s));
        }
        if (s.route) assert.deepEqual(s.route.battle, [[BATTLE_PANEL_ACTIONS.select.button], [BATTLE_PANEL_ACTIONS.confirm.button]]);
      }
    }
  });
});

describe('#120 stretch 5, fresh budget, attempt 2 (touch-s5h-* probes: the owner\'s Biggs hint)', () => {
  const interact = FIELD_ACTIONS.find((a) => a.id === 'interact').button;

  test('one probe per drag direction: route to model 6, walk that way with Interact taps, then gateway 1', () => {
    const names = new Set();
    for (const dir of DRAG_DIRECTIONS) {
      const seg = stretch5Hint(dir);
      const sc = stretch5HintScenario(seg, dir);
      names.add(sc.name);
      assert.equal(sc.name, `touch-s5h-${dir}`);
      assert.equal(sc.boot.from, S5_BOOT);
      assert.deepEqual(sc.input, [{ segment: seg.name }]);
      assert.deepEqual(sc.metrics, [...S5H_METRICS]);
      assert.equal(sc.snapshot, undefined);
      assert.deepEqual(sc.assert.find((a) => a.expect && a.expect.mem === 'map_cur'), { expect: { mem: 'map_cur', differs: S4_END_FIELD } });
      const routes = seg.steps.filter((s) => s.route).map((s) => s.route);
      assert.deepEqual(routes.map((r) => r.to), [{ model: 6 }, { gateway: S5_GATEWAY }]);
      assert.equal(routes[0].timeout, S5_DIAG_TIMEOUT);
      assert.equal(routes[0].talk, undefined, 'the route to model 6 times out, so a talk phase would never run');
      assert.deepEqual([...routes.flatMap((r) => Object.values(r.report)), 'map_cur'].sort(), [...sc.metrics].sort());
      const presses = seg.steps.filter((s) => s.buttons);
      assert.equal(presses.length, 2 * S5H_TAPS);
      presses.forEach((p, i) => assert.deepEqual(p, i % 2 ? { buttons: [...dragButtons(dir), interact], frames: 4 } : { buttons: dragButtons(dir), frames: S5H_STEP }));
      const first = seg.steps.indexOf(presses[0]);
      assert.ok(first > seg.steps.findIndex((s) => s.route) && first < seg.steps.findLastIndex((s) => s.route), 'taps between the two routes');
    }
    assert.equal(names.size, DRAG_DIRECTIONS.length);
  });
});

describe('#120 stretch 5, fresh budget, attempt 3 (touch-s5b-* probes: Barret\'s scenes first, then Biggs)', () => {
  test('each probe is attempt 2\'s, after a first route to gateway 1 through its scenes to the barrier', () => {
    const names = new Set();
    for (const dir of DRAG_DIRECTIONS) {
      const seg = stretch5Barret(dir);
      const sc = stretch5BarretScenario(seg, dir);
      names.add(sc.name);
      assert.equal(sc.name, `touch-s5b-${dir}`);
      assert.equal(sc.boot.from, S5_BOOT);
      assert.deepEqual(sc.input, [{ segment: seg.name }]);
      assert.deepEqual(sc.metrics, [...S5B_METRICS]);
      const routes = seg.steps.filter((s) => s.route).map((s) => s.route);
      assert.deepEqual(routes.map((r) => r.to), [{ gateway: S5_GATEWAY }, { model: 6 }, { gateway: S5_GATEWAY }]);
      assert.equal(routes[0].timeout, S5_DIAG_TIMEOUT);
      assert.ok(routes[0].scene > 0, 'the first route drives the scenes on the way');
      assert.deepEqual([...routes.flatMap((r) => Object.values(r.report)), 'map_cur'].sort(), [...sc.metrics].sort());
      const hint = stretch5Hint(dir);
      const strip = (steps) => steps.map((s) => (s.route ? { route: { ...s.route, report: {} } } : s));
      assert.deepEqual(strip(seg.steps.filter((_, i) => i !== 1)), strip(hint.steps), 'otherwise attempt 2\'s probe');
    }
    assert.equal(names.size, DRAG_DIRECTIONS.length);
  });
});

describe('#120 stretch 5, second fresh budget, attempt 1 (touch-s5j-* probes: the second door)', () => {
  const interact = FIELD_ACTIONS.find((a) => a.id === 'interact').button;

  test('every probe replays touch-5b-left (without its settle wait), then probes past the first door', () => {
    assert.deepEqual(S5J_PROBES.map((p) => p.dir ?? `m${p.model}`), [...DRAG_DIRECTIONS, ...S5J_MODELS.map((m) => `m${m}`)]);
    assert.ok(!S5J_MODELS.includes(3) && !S5J_MODELS.includes(6), 'models 3 (the door) and 6 (Biggs) are already known');
    const strip = (steps) => steps.map((s) => (s.route ? { route: { ...s.route, report: undefined } } : s));
    const base = stretch5Barret('left').steps;
    assert.deepEqual(strip(s5jPrefix()), strip(base.slice(0, -1)));
    assert.deepEqual(base[base.length - 1], { wait: { frames: 600 } });
    const names = new Set();
    for (const p of S5J_PROBES) {
      const seg = stretch5Jessie(p);
      const sc = stretch5JessieScenario(seg, p);
      names.add(sc.name);
      assert.equal(sc.name, `touch-s5j-${p.dir ?? `m${p.model}`}`);
      assert.equal(sc.boot.from, S5_BOOT);
      assert.deepEqual(sc.input, [{ segment: seg.name }]);
      assert.equal(sc.snapshot, undefined, 'a probe keeps no snapshot');
      assert.ok(sc.metrics.length <= 8);
      assert.deepEqual(sc.assert.find((a) => a.expect && a.expect.mem === 'map_cur'), { expect: { mem: 'map_cur', differs: S4_END_FIELD } });
      const n = s5jPrefix().length;
      assert.deepEqual(strip(seg.steps.slice(0, n)), strip(s5jPrefix()), 'starts with the prefix');
      const routes = seg.steps.filter((s) => s.route).map((s) => s.route);
      for (const r of routes) assert.ok(r.meshFallback && r.scene > 0);
      assert.deepEqual(routes[routes.length - 1].to, { gateway: S5_GATEWAY });
      assert.deepEqual([...routes.flatMap((r) => Object.values(r.report ?? {})), 'map_cur'].sort(), [...sc.metrics].sort());
      const rest = seg.steps.slice(n);
      if (p.dir !== undefined) {
        assert.deepEqual(sc.metrics, [...S5J_METRICS]);
        assert.deepEqual(routes[2].report, { remain: 'remain_a', near: 'near_a' });
        const presses = rest.filter((s) => s.buttons);
        assert.equal(presses.length, 4 * S5H_TAPS);
        presses.forEach((x, i) => {
          const d = i < 2 * S5H_TAPS ? p.dir : S5J_PANEL;
          assert.deepEqual(x, i % 2 ? { buttons: [...dragButtons(d), interact], frames: 4 } : { buttons: dragButtons(d), frames: S5H_STEP });
        });
        const r = rest.findIndex((s) => s.route);
        assert.ok(rest.indexOf(presses[0]) < r && rest.indexOf(presses[2 * S5H_TAPS]) > r, 'sweep, gateway route, then the panel taps');
      } else {
        assert.deepEqual(sc.metrics, [...S5J_M_METRICS]);
        assert.deepEqual(rest.filter((s) => s.route).map((s) => s.route.to), [{ model: p.model }, { gateway: S5_GATEWAY }]);
        const t = rest.find((s) => s.route).route;
        assert.equal(t.talk, S5_TALK);
        assert.equal(t.timeout, S5_DIAG_TIMEOUT);
        assert.equal(rest.filter((s) => s.buttons).length, 0);
      }
      for (const s of seg.steps) {
        if (s.buttons) {
          const ok = DRAG_DIRECTIONS.some((d) => [JSON.stringify(dragButtons(d)), JSON.stringify([...dragButtons(d), interact])].includes(JSON.stringify(s.buttons)));
          assert.ok(ok, JSON.stringify(s));
        } else assert.ok(s.route || (s.wait && !s.wait.press), JSON.stringify(s));
        if (s.route) assert.deepEqual(s.route.battle, [[BATTLE_PANEL_ACTIONS.select.button], [BATTLE_PANEL_ACTIONS.confirm.button]]);
      }
    }
    assert.equal(names.size, S5J_PROBES.length);
  });
});

describe('#120 stretch 5, second fresh budget, attempt 2 (touch-s5-biggs keeps a snapshot; touch-s5k-* probes boot from it)', () => {
  const interact = FIELD_ACTIONS.find((a) => a.id === 'interact').button;

  test('touch-s5-biggs plays touch-5b-left once and keeps a snapshot, checked like every chain link', () => {
    const seg = stretch5Biggs();
    const sc = stretch5BiggsScenario(seg);
    assert.equal(sc.name, 'touch-s5-biggs');
    assert.equal(sc.boot.from, S5_BOOT);
    assert.equal(sc.snapshot, S5_BIGGS_SNAPSHOT);
    assert.deepEqual(sc.input, [{ segment: seg.name }]);
    assert.deepEqual(sc.assert, playthrough4Scenario(stretch4()).assert.map((a) => (a.metric === 'at_end' ? { ...a, expect: { mem: 'map_cur', equals: S4_END_FIELD } } : a)));
    const strip = (steps) => steps.map((s) => (s.route ? { route: { ...s.route, report: undefined } } : s));
    assert.deepEqual(strip(seg.steps), strip(stretch5Barret('left').steps), 'touch-5b-left\'s steps, settle included');
    const reported = seg.steps.filter((s) => s.route && s.route.report).map((s) => s.route.report);
    assert.deepEqual(reported, [{ remain: 'remain' }]);
    assert.deepEqual(sc.metrics, ['remain', 'map_cur', 'at_end', 'match']);
  });

  test('probes: talk routes to models 5, 7, 8, and the Biggs pattern at model 4, all from the snapshot', () => {
    assert.deepEqual(S5K_PROBES.map((p) => p.dir ?? `m${p.model}`), [...S5K_MODELS.map((m) => `m${m}`), ...S5K_M4_DIRS]);
    const names = new Set();
    for (const p of [...S5K_PROBES, ...S5L_PROBES]) {
      const seg = stretch5Second(p);
      const sc = stretch5SecondScenario(seg, p);
      names.add(sc.name);
      assert.equal(sc.boot.from, S5_BIGGS_SNAPSHOT);
      assert.equal(sc.snapshot, undefined);
      assert.deepEqual(sc.input, [{ segment: seg.name }]);
      assert.deepEqual(sc.assert.find((a) => a.expect && a.expect.mem === 'map_cur'), { expect: { mem: 'map_cur', differs: S4_END_FIELD } });
      const routes = seg.steps.filter((s) => s.route).map((s) => s.route);
      assert.deepEqual(routes.map((r) => r.to), [{ model: p.model }, { gateway: S5_GATEWAY }]);
      assert.equal(routes[0].timeout, S5_DIAG_TIMEOUT);
      assert.equal(routes[1].timeout, S5I_AFTER);
      assert.deepEqual([...routes.flatMap((r) => Object.values(r.report)), 'map_cur'].sort(), [...sc.metrics].sort());
      const presses = seg.steps.filter((s) => s.buttons);
      if (p.dir === undefined) {
        assert.deepEqual(sc.metrics, [...S5J_M_METRICS]);
        assert.equal(routes[0].talk, S5_TALK);
        assert.equal(presses.length, 0);
      } else {
        assert.ok([4, 5].includes(p.model));
        assert.deepEqual(sc.metrics, [...S5K_SWEEP_METRICS]);
        assert.equal(routes[0].talk, undefined);
        assert.equal(presses.length, 2 * S5H_TAPS);
        presses.forEach((x, i) => assert.deepEqual(x, i % 2 ? { buttons: [...dragButtons(p.dir), interact], frames: 4 } : { buttons: dragButtons(p.dir), frames: S5H_STEP }));
      }
      for (const s of seg.steps) {
        if (s.route) assert.deepEqual(s.route.battle, [[BATTLE_PANEL_ACTIONS.select.button], [BATTLE_PANEL_ACTIONS.confirm.button]]);
        else assert.ok(s.buttons || (s.wait && !s.wait.press), JSON.stringify(s));
      }
    }
    assert.equal(names.size, S5K_PROBES.length + S5L_PROBES.length);
  });

  test('attempt 3: the Biggs pattern at model 5 in every direction, and at model 4 in the two untried right-side directions', () => {
    assert.deepEqual(S5L_PROBES.filter((p) => p.model === 5).map((p) => p.dir), [...DRAG_DIRECTIONS]);
    const m4 = S5L_PROBES.filter((p) => p.model === 4).map((p) => p.dir);
    assert.deepEqual(m4, ['right', 'down-right']);
    for (const d of m4) assert.ok(!S5K_M4_DIRS.includes(d), 'not tried in attempt 2');
    assert.ok(S5L_PROBES.length <= 10, 'the touch chain shares one shard and its deadline');
  });
});

describe('#120 stretch 5: what is committed', () => {
  test('the passing link touch-s5-biggs is generated, and no probe scenario is', () => {
    const names = playthroughFiles().map((f) => path.basename(f.file, '.json'));
    assert.ok(names.includes('touch-s5-biggs') && names.includes('touch-5-biggs'));
    for (const n of names) assert.ok(!/^touch-s?5[ihbjk]-/.test(n), `probe ${n} is not committed`);
  });
});
