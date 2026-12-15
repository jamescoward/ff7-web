// Tier 1 (#359): jsbench built for the build host. QuickJS runs semantic/ as
// shipped and must reproduce every conformance fixture. Needs the pinned
// QuickJS checkout (ports/3ds/build.sh fetch), so it is not in the default
// unit glob; a missing checkout fails the test, it does not skip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..', '..');
const run = (env = {}) => spawnSync(join(here, '..', 'run-host.sh'), [mkdtempSync(join(tmpdir(), 'ff7-jsbench-'))],
  { encoding: 'utf8', env: { ...process.env, ...env } });

test('QuickJS replays every conformance fixture from the unchanged semantic/ sources', () => {
  const r = run();
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const dir = join(root, 'runner/test/conformance');
  const files = [
    ...readdirSync(dir).filter((f) => f.endsWith('.json')).sort(),
    ...readdirSync(join(dir, 'stateful')).filter((f) => f.endsWith('.json')).sort().map((f) => `stateful/${f}`),
  ];
  assert.ok(files.some((f) => f.startsWith('stateful/')));
  let total = 0;
  for (const f of files) {
    const n = JSON.parse(readFileSync(join(dir, f), 'utf8')).cases.length;
    total += n;
    assert.ok(r.stdout.includes(`fixtures ${f}: ${n}/${n}\n`), `${f}\n${r.stdout}`);
  }
  assert.ok(total > 0);
  assert.match(r.stdout, new RegExp(`conformance: ${total}/${total} in `));
  assert.match(r.stdout, /\nresult: PASS\n/);
  for (const label of ['mode', 'overlay-sample', 'executor-step']) {
    assert.match(r.stdout, new RegExp(`time ${label}: [0-9.]+ us/call`));
  }
  assert.doesNotMatch(r.stdout, /MISMATCH|exception/);
});

test('a wrong expected value in a fixture makes it fail', () => {
  // Point the embedder at a copy of the repo's inputs with one planted change.
  const r = run({ JSBENCH_PLANT: '1' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /MISMATCH mode\.json /);
  assert.match(r.stdout, /\nresult: FAIL\n/);
});
