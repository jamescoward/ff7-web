// Unit (#360): replay every stateful conformance fixture
// (runner/test/conformance/stateful/*.json: the plan executor, the naming
// plan and the tap gates) against today's JS, check the files are what the
// generator writes, and check that a planted wrong value is caught.
// Synthetic inputs only; no core, no game data.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_TIMING, PLAN_PAD } from '../../../semantic/planner.js';
import { NAMING_ACTIONS } from '../../../semantic/controls.js';
import { EQUIP_SETTLE_FRAMES } from '../../../semantic/equip-screen.js';
import { MATERIA_SETTLE_FRAMES } from '../../../semantic/materia-screen.js';
import { STATEFUL_DIR, build } from '../../../tools/conformance/generate.js';
import { POLL_RATES, buildStateful } from '../../../tools/conformance/stateful.js';
import { expectedStateful, replayStatefulCase } from '../conformance/replay-stateful.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const DIR = path.resolve(HERE, '../conformance', STATEFUL_DIR);
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const load = (f) => JSON.parse(readFileSync(path.join(DIR, f), 'utf8'));
const all = () => FILES.flatMap((f) => load(f).cases);
const find = (f, id) => structuredClone(load(f).cases.find((c) => c.id === id));

describe('stateful conformance fixtures (#360)', () => {
  test('the fixture files exist and are what the generator writes', () => {
    const files = buildStateful();
    assert.deepEqual(FILES, Object.keys(files).sort());
    assert.deepEqual(FILES, ['naming-plan.json', 'plan-executor.json', 'tap-gates.json']);
    for (const f of FILES) assert.equal(readFileSync(path.join(DIR, f), 'utf8'), files[f], `${f} is stale: run node tools/conformance/generate.js`);
  });

  test('the #318 files are not touched: build() still gives only the top-level groups', async () => {
    const names = Object.keys(await build()).sort();
    assert.deepEqual(names, ['battle.json', 'field.json', 'inventory.json', 'menus.json', 'mode.json', 'party.json', 'window-colors.json']);
  });

  test('every file follows the documented format', () => {
    const ids = new Set();
    for (const f of FILES) {
      const d = load(f);
      assert.equal(d.format, 1, f);
      assert.equal(`${d.group}.json`, f);
      assert.ok(d.cases.length > 0, f);
      for (const c of d.cases) {
        assert.ok(!ids.has(c.id), `duplicate id ${c.id}`);
        ids.add(c.id);
        assert.ok(c.every === null || POLL_RATES.includes(c.every), c.id);
        assert.ok(c.steps.length > 0, c.id);
        if (c.every !== null) {
          assert.ok(c.id.endsWith(`-every-${c.every}`), c.id);
          c.steps.forEach((s, i) => assert.equal(s.frame, c.steps[0].frame + i * c.every, `${c.id} step ${i}`));
        }
        if (c.kind === 'executor') {
          assert.deepEqual(Object.keys(c.plan).sort(), ['from', 'rows', 'skips', 'steps', 'timing', 'to', 'wraps'], c.id);
          for (const p of c.plan.steps) assert.equal(p.mask, PLAN_PAD[p.button], c.id);
          for (const s of c.steps) {
            assert.ok(Number.isInteger(s.frame), c.id);
            assert.ok(s.cursor === null || Number.isInteger(s.cursor), c.id);
            assert.ok(['running', 'done', 'failed'].includes(s.expect.state), c.id);
            assert.ok(Number.isInteger(s.expect.mask), c.id);
            assert.equal('error' in s.expect, s.expect.state === 'failed', c.id);
          }
          continue;
        }
        assert.equal(c.kind, 'calls', c.id);
        assert.equal(typeof c.module, 'string', c.id);
        assert.equal(typeof c.call, 'string', c.id);
        for (const s of c.steps) {
          assert.ok(s.frame === null || (Number.isInteger(s.frame) && s.frame >= 0), c.id);
          assert.ok(Array.isArray(s.args), c.id);
          assert.ok(('expect' in s) !== ('throws' in s), `${c.id}: one of expect and throws`);
        }
      }
    }
  });

  test('every stepped scenario is there at every poll rate (1, 4 and 15 frames)', () => {
    assert.deepEqual([...POLL_RATES], [1, 4, 15]);
    const byScenario = new Map();
    for (const c of all()) {
      if (c.every === null) continue;
      const name = c.id.replace(/-every-\d+$/, '');
      byScenario.set(name, [...(byScenario.get(name) ?? []), c.every]);
    }
    assert.ok(byScenario.size >= 25, `${byScenario.size} stepped scenarios`);
    for (const [name, rates] of byScenario) assert.deepEqual(rates, [1, 4, 15], name);
  });

  test('the executor cases cover every phase, end state and failure reason', () => {
    const cases = load('plan-executor.json').cases;
    const ends = new Set();
    const reasons = new Set();
    for (const c of cases) {
      const last = c.steps.at(-1).expect;
      ends.add(last.state);
      if (last.error) reasons.add(last.error.reason);
      // After it stops, the result stays the same.
      const stop = c.steps.findIndex((s) => s.expect.state !== 'running');
      assert.ok(stop >= 0 && stop < c.steps.length - 1, c.id);
      for (const s of c.steps.slice(stop)) assert.deepEqual(s.expect, c.steps[stop].expect, c.id);
    }
    assert.deepEqual([...ends].sort(), ['done', 'failed']);
    assert.deepEqual([...reasons].sort(), ['frame', 'moved', 'start', 'stuck', 'unread']);

    // Stepped every frame with the default timing, the phases have their exact lengths.
    const done = cases.find((c) => c.id === 'exec-done-every-1');
    assert.deepEqual(done.plan.timing, { ...DEFAULT_TIMING });
    const masks = done.steps.map((s) => s.expect.mask);
    const down = PLAN_PAD.down;
    const { hold, gap } = DEFAULT_TIMING;
    // Per press: `hold` steps return the mask, one returns 0 (the release), then the arrival starts a gap.
    const press = [...Array(hold).fill(down), 0];
    assert.deepEqual(masks.slice(0, 3 * (hold + 1) + 2 * gap + 1), [...press, ...Array(gap).fill(0), ...press, ...Array(gap).fill(0), ...press, 0]);
    assert.equal(done.steps[3 * (hold + 1) + 2 * gap].expect.state, 'done');

    // The 'unread' timeout: settle frames, at every rate (the first step at or after frame `settle`).
    for (const every of POLL_RATES) {
      const c = cases.find((x) => x.id === `exec-failed-unread-start-every-${every}`);
      const stop = c.steps.find((s) => s.expect.state === 'failed');
      assert.equal(stop.expect.error.reason, 'unread');
      assert.equal(stop.frame, 1 + Math.ceil((DEFAULT_TIMING.settle - 1) / every) * every, `every ${every}`);
    }
    // Options and plan shapes.
    assert.ok(cases.some((c) => c.plan.skips && c.steps.at(-1).expect.state === 'done'));
    assert.ok(cases.some((c) => c.plan.wraps));
    assert.ok(cases.some((c) => c.plan.timing.gap === 0));
    assert.ok(cases.some((c) => c.plan.steps.length === 0));
    assert.deepEqual([...new Set(cases.flatMap((c) => c.plan.steps.map((s) => s.button)))].sort(), ['down', 'left', 'up']);
  });

  test('the naming cases cover both groups of the default action and the frames between', () => {
    const cases = load('naming-plan.json').cases;
    const { sequence, hold, every } = NAMING_ACTIONS.useDefault;
    const c = cases.find((x) => x.id === 'naming-default-every-1');
    assert.ok(c.steps.length > 2 * every);
    for (const s of c.steps) {
      assert.deepEqual(s.args, [s.frame]);
      const want = s.frame % every < hold ? [...sequence[Math.floor(s.frame / every) % sequence.length]] : null;
      assert.deepEqual(s.expect, want, `frame ${s.frame}`);
    }
    for (const rate of POLL_RATES) {
      const seen = new Set(cases.find((x) => x.id === `naming-default-every-${rate}`).steps.map((s) => JSON.stringify(s.expect)));
      assert.deepEqual([...seen].sort(), ['["circle"]', '["start"]', 'null'], `every ${rate}`);
    }
    assert.ok(cases.some((x) => x.steps.some((s) => s.throws === 'RangeError')));
  });

  test('the tap gate cases cover every reason of every gate, and the settle frame at every rate', () => {
    const cases = load('tap-gates.json').cases;
    const reasonsOf = (call) => [...new Set(cases.filter((c) => c.call === call).flatMap((c) => c.steps.map((s) => s.expect.reason)))].sort((a, b) => String(a).localeCompare(String(b)));
    assert.deepEqual(reasonsOf('equipTapAllowed'), ['closed', 'list order not read', 'no weapon', 'not the opening state', null, 'party pick not read', 'settling']);
    assert.deepEqual(reasonsOf('equipV2TapAllowed'), ['closed', 'cursor not read', 'no entry', null, 'page not known', 'party pick not read', 'settling', 'slot not planned']);
    assert.deepEqual(reasonsOf('materiaTapAllowed'), ['closed', 'column not planned', 'cursor not read', 'no materia', null, 'party pick not read', 'settling', 'slot not empty', 'unread']);
    for (const [id, settle] of [['equip-tap', EQUIP_SETTLE_FRAMES], ['equip-v2-tap', EQUIP_SETTLE_FRAMES], ['materia-tap', MATERIA_SETTLE_FRAMES]]) {
      for (const every of POLL_RATES) {
        const c = cases.find((x) => x.id === `${id}-every-${every}`);
        for (const s of c.steps) {
          const { open, framesOpen } = s.args[0];
          assert.equal(s.expect.ok, open && framesOpen >= settle, `${c.id} frame ${s.frame}`);
          assert.equal(s.expect.reason, !open ? 'closed' : framesOpen < settle ? 'settling' : null, `${c.id} frame ${s.frame}`);
        }
        const opened = c.steps.find((s) => s.args[0].open).frame;
        assert.ok(opened - every < 100 && opened >= 100, c.id);
        for (const s of c.steps.filter((x) => x.args[0].open)) assert.equal(s.args[0].framesOpen, s.frame - 100, c.id);
        assert.ok(c.steps.filter((s) => s.expect.ok).length >= 2, c.id);
      }
    }
  });

  for (const f of FILES) {
    test(`stateful/${f}: every case replays to its expected output`, () => {
      for (const c of load(f).cases) assert.deepEqual(replayStatefulCase(c), expectedStateful(c), c.id);
    });
  }

  test('a planted wrong expected value is caught, in each kind of case', () => {
    // Executor: a wrong mask, a wrong state, a wrong error field, a wrong plan.
    for (const plant of [
      (c) => { c.steps[0].expect.mask = PLAN_PAD.up; },
      (c) => { c.steps.at(-1).expect.state = 'failed'; },
      (c) => { c.steps[5].expect.mask = c.steps[5].expect.mask ? 0 : PLAN_PAD.down; },
      (c) => { c.plan.steps[1].expect = 3; },
      (c) => { c.plan.timing.hold = 5; },
    ]) {
      const c = find('plan-executor.json', 'exec-done-every-4');
      assert.deepEqual(replayStatefulCase(c), expectedStateful(c));
      plant(c);
      assert.notDeepEqual(replayStatefulCase(c), expectedStateful(c));
    }
    const u = find('plan-executor.json', 'exec-failed-unread-settle-every-15');
    u.steps.at(-1).expect.error.reason = 'stuck';
    assert.notDeepEqual(replayStatefulCase(u), expectedStateful(u));
    const fr = find('plan-executor.json', 'exec-failed-stuck-every-1');
    fr.steps.at(-1).expect.error.frame += 1;
    assert.notDeepEqual(replayStatefulCase(fr), expectedStateful(fr));

    // Naming: a press on a frame between presses, the wrong group, a throw that is not expected.
    const n = find('naming-plan.json', 'naming-default-every-15');
    assert.deepEqual(n.steps[1].expect, null);
    n.steps[1].expect = ['start'];
    assert.notDeepEqual(replayStatefulCase(n), expectedStateful(n));
    const n2 = find('naming-plan.json', 'naming-default-every-1');
    n2.steps[30].expect = ['start'];
    assert.notDeepEqual(replayStatefulCase(n2), expectedStateful(n2));
    const n3 = find('naming-plan.json', 'naming-bad-frame');
    delete n3.steps[0].throws;
    n3.steps[0].expect = null;
    assert.notDeepEqual(replayStatefulCase(n3), expectedStateful(n3));

    // Tap gates: allowed one step early, and a wrong reason.
    for (const id of ['equip-tap-every-4', 'equip-v2-tap-every-1', 'materia-tap-every-15']) {
      const g = find('tap-gates.json', id);
      const first = g.steps.findIndex((s) => s.expect.ok);
      g.steps[first - 1].expect = { ok: true, reason: null };
      assert.notDeepEqual(replayStatefulCase(g), expectedStateful(g), id);
    }
    const r = find('tap-gates.json', 'materia-tap-rules');
    r.steps.find((s) => s.expect.reason === 'unread').expect.reason = 'cursor not read';
    assert.notDeepEqual(replayStatefulCase(r), expectedStateful(r));
  });

  test('a planted wrong input changes the output', () => {
    // One cursor read, one frame number, one gate state field.
    const c = find('plan-executor.json', 'exec-done-every-1');
    const good = expectedStateful(c);
    // The step after the release is the first whose read counts (reads while the button is held are ignored).
    const release = c.steps.findIndex((s) => s.expect.mask === 0);
    c.steps[release].cursor = 6;
    assert.deepEqual(replayStatefulCase(c), good);
    c.steps[release + 1].cursor = 6;
    assert.notDeepEqual(replayStatefulCase(c), good);

    const f = find('plan-executor.json', 'exec-done-every-1');
    f.steps[3].frame = 0;
    assert.notDeepEqual(replayStatefulCase(f), expectedStateful(f));

    const g = find('tap-gates.json', 'equip-tap-every-15');
    const ok = g.steps.findIndex((s) => s.expect.ok);
    g.steps[ok].args[0].pristine = false;
    assert.notDeepEqual(replayStatefulCase(g), expectedStateful(g));
  });

  test('generate.js --check passes on fresh files and fails on drift in a stateful file', () => {
    // Run the CLI on a copy of the two directories, so this checkout is not written to.
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'conformance-360-'));
    try {
      for (const d of ['semantic', 'tools/conformance', 'runner/test/conformance']) cpSync(path.join(ROOT, d), path.join(tmp, d), { recursive: true });
      const check = () => spawnSync(process.execPath, [path.join(tmp, 'tools/conformance/generate.js'), '--check'], { encoding: 'utf8' });
      const fresh = check();
      assert.equal(fresh.status, 0, fresh.stderr);
      const file = path.join(tmp, 'runner/test/conformance', STATEFUL_DIR, 'plan-executor.json');
      const text = readFileSync(file, 'utf8');
      const planted = text.replace('"state":"done"', '"state":"failed"');
      assert.notEqual(planted, text);
      writeFileSync(file, planted);
      const drift = check();
      assert.equal(drift.status, 1);
      assert.match(drift.stderr, /stale: runner\/test\/conformance\/stateful\/plan-executor\.json/);
      rmSync(file);
      const missing = check();
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /stale: runner\/test\/conformance\/stateful\/plan-executor\.json/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
