// Replays the conformance fixtures (runner/test/conformance, #318) against
// semantic/ as shipped, inside QuickJS (#359). Run by run-host.sh:
//   qjs --std -m ports/3ds/jsengine/replay-qjs.js <repo root> [--time]
// It reuses the project's own replay code, so the only thing that differs
// from the Node unit test is the engine. Prints one summary line per group
// and exits 1 on any mismatch. With --time it also prints per-call timings
// of mode(), the overlay sample and one executor step (host CPU, QuickJS).
// Original project code, GPL-2.0-or-later.
import * as std from 'std';
import * as os from 'os';
import { replayCase, makeMemory } from '../../../runner/test/conformance/replay.js';
import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { createPlanExecutor, planCursorMove } from '../../../semantic/planner.js';

const root = scriptArgs[1];
const timing = scriptArgs.includes('--time');
if (!root) { std.err.puts('usage: replay-qjs.js <repo root> [--time]\n'); std.exit(2); }
const dir = `${root}/runner/test/conformance`;

// Key order differs between a fixture file and a fresh result only if the
// engine orders properties differently, which would itself be a finding; so
// compare the JSON text, as the Node test's deepEqual does structurally.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

async function main() {
  const [names, err] = os.readdir(dir);
  if (err) throw new Error(`cannot read ${dir}`);
  let cases = 0, failed = 0;
  for (const name of names.filter((n) => n.endsWith('.json')).sort()) {
    const file = JSON.parse(std.loadFile(`${dir}/${name}`));
    let bad = 0, skipped = 0;
    for (const c of file.cases) {
      if (c.kind !== 'layer' && c.kind !== 'pure') { skipped++; continue; }
      cases++;
      const want = c.kind === 'pure' ? c.expect : c.steps.map((s) => s.expect);
      let got;
      try { got = await replayCase(c); } catch (e) { got = { threw: String(e) }; }
      if (canon(got) !== canon(want)) {
        bad++;
        std.err.puts(`MISMATCH ${name} ${c.id}\n  want ${canon(want)}\n  got  ${canon(got)}\n`);
      }
    }
    failed += bad;
    print(`${name}: ${file.cases.length - skipped - bad}/${file.cases.length - skipped} cases match${skipped ? ` (${skipped} of another kind not replayed here)` : ''}`);
  }
  print(`total: ${cases - failed}/${cases}`);
  if (timing) await time();
  std.exit(failed || cases === 0 ? 1 : 0);
}

// Per-call cost in this engine, on synthetic zero memory with the gate on.
async function time() {
  const mem = makeMemory();
  const backend = { frame: 0, readMem: (a, n) => mem.readMem(a, n), writeMem: () => { throw new Error('writeMem'); } };
  const layer = createSemantic({ backend, exeSha1: ADDRESS_TABLE.exe, table: ADDRESS_TABLE });
  const bench = async (label, n, fn) => {
    const t0 = os.now ? os.now() : Date.now();
    for (let i = 0; i < n; i++) { backend.frame = i; await fn(i); }
    const ms = (os.now ? os.now() : Date.now()) - t0;
    print(`time ${label}: ${(1000 * ms / n).toFixed(2)} us/call over ${n} calls`);
  };
  await bench('mode()', 20000, () => layer.mode());
  // The debug overlay's sample (web/js/overlay-state.js, 14 reads): the same readers.
  await bench('overlay sample (mode, fieldId, playerPosition, menuCursor, party, partyHp)', 5000, async () => {
    await layer.mode(); await layer.fieldId(); await layer.playerPosition();
    await layer.menuCursor(); await layer.party(); await layer.partyHp();
  });
  const plan = planCursorMove({ from: 0, to: 3, rows: 8 });
  let ex = createPlanExecutor(plan);
  await bench('plan executor step', 20000, (i) => {
    const r = ex.step(i, i % 8);
    if (r.state === 'done' || r.state === 'failed') ex = createPlanExecutor(plan);
  });
}

main().catch((e) => { std.err.puts(`${e}\n${e.stack || ''}\n`); std.exit(1); });
