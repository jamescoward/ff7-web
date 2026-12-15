// jsbench entry (#359): semantic/ as shipped, inside an embedded JS engine.
// 1. Replays the conformance fixtures (runner/test/conformance, #318 and
//    the stateful ones of #360) with
//    the project's own replay code, so the only thing that differs from the
//    Node unit test is the engine (and, on the device, the CPU).
// 2. Times mode(), the debug overlay's sample and one plan-executor step on
//    synthetic zero memory.
// Engine-neutral: the host program provides __print(text) and __now_us().
// The fixture files are embedded by gen-embed.mjs as the module below.
// Original project code, GPL-2.0-or-later.
import FIXTURES from './fixtures.js';
import { replayCase, makeMemory } from '../../../runner/test/conformance/replay.js';
import { replayStatefulCase, expectedStateful } from '../../../runner/test/conformance/replay-stateful.js';
import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { createPlanExecutor, planCursorMove } from '../../../semantic/planner.js';

const print = globalThis.__print;
const now = globalThis.__now_us;

// Compare as JSON text with sorted keys (a structural comparison).
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

async function conformance() {
  let cases = 0, failed = 0;
  const t0 = now();
  for (const { name, text, stateful } of FIXTURES) {
    const file = JSON.parse(text);
    let bad = 0;
    for (const c of file.cases) {
      cases++;
      let want, got;
      if (stateful) {
        // #360: plan executor, naming plan, tap gates (synchronous).
        want = expectedStateful(c);
        try { got = replayStatefulCase(c); } catch (e) { got = { threw: String(e) }; }
      } else {
        want = c.kind === 'pure' ? c.expect : c.steps.map((s) => s.expect);
        try { got = await replayCase(c); } catch (e) { got = { threw: String(e) }; }
      }
      if (canon(got) !== canon(want)) {
        bad++;
        print(`MISMATCH ${name} ${c.id}`);
      }
    }
    failed += bad;
    print(`fixtures ${name}: ${file.cases.length - bad}/${file.cases.length}`);
  }
  print(`conformance: ${cases - failed}/${cases} in ${((now() - t0) / 1000).toFixed(1)} ms`);
  return failed === 0 && cases > 0;
}

async function timings() {
  const mem = makeMemory();
  const backend = { frame: 0, readMem: (a, n) => mem.readMem(a, n), writeMem: () => { throw new Error('writeMem'); } };
  const layer = createSemantic({ backend, exeSha1: ADDRESS_TABLE.exe, table: ADDRESS_TABLE });
  const bench = async (label, n, fn) => {
    const t0 = now();
    for (let i = 0; i < n; i++) { backend.frame = i; await fn(i); }
    print(`time ${label}: ${((now() - t0) / n).toFixed(1)} us/call (${n} calls)`);
  };
  await bench('mode', 2000, () => layer.mode());
  // The debug overlay's sample (web/js/overlay-state.js): the same six readers, 14 reads.
  await bench('overlay-sample', 500, async () => {
    await layer.mode(); await layer.fieldId(); await layer.playerPosition();
    await layer.menuCursor(); await layer.party(); await layer.partyHp();
  });
  const plan = planCursorMove({ from: 0, to: 3, rows: 8 });
  let ex = createPlanExecutor(plan);
  await bench('executor-step', 2000, (i) => {
    const r = ex.step(i, i % 8);
    if (r.state === 'done' || r.state === 'failed') ex = createPlanExecutor(plan);
  });
}

const ok = await conformance();
await timings();
print(ok ? 'result: PASS' : 'result: FAIL');
globalThis.__result = ok ? 0 : 1;
