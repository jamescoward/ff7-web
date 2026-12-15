// Tier 1: the spike app's preset parser (ports/3ds/host/presets.c, #357),
// compiled for the build host with the system C compiler. No 3DS toolchain,
// no core, no game data.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const host = join(here, '..');
let bin;

before(() => {
  const dir = mkdtempSync(join(tmpdir(), 'ff7-3ds-presets-'));
  bin = join(dir, 'presets_cli');
  // A missing compiler fails the test: it must not pass by not running.
  execFileSync(process.env.CC || 'cc', ['-std=c99', '-Wall', '-Wextra', '-Werror', '-O1',
    '-o', bin, join(here, 'presets_cli.c'), join(host, 'presets.c')], { stdio: 'pipe' });
});

const run = (input, args = []) => {
  const r = spawnSync(bin, args, { input, encoding: 'utf8' });
  return { code: r.status, out: r.stdout };
};

test('a good file parses: names, keys, comments, blank lines, CRLF, spaces', () => {
  const r = run('# c\r\n[a]\r\n\r\n  pcsx_rearmed_x = 1 \n[b-2]\nk=v.w\nj=off\n');
  assert.equal(r.code, 0);
  assert.equal(r.out, '[a]\npcsx_rearmed_x=1\ndescribe: x=1\n[b-2]\nk=v.w\nj=off\ndescribe: k=v.w j=off\n');
});

test('an empty preset means core defaults', () => {
  const r = run('[defaults]\n');
  assert.equal(r.code, 0);
  assert.equal(r.out, '[defaults]\ndescribe: (core defaults)\n');
});

test('lookup: set key, unset key, out-of-range preset', () => {
  let r = run('[a]\nk=1\n[b]\nz=2\n', ['--lookup', 'k']);
  assert.match(r.out, /lookup0 k: 1\nmention: 1\nout of range: \(null\)\n$/);
  r = run('[a]\nk=1\n[b]\nz=2\n', ['--lookup', 'z']);
  assert.match(r.out, /lookup0 z: \(null\)\nmention: 1\n/);
  r = run('[a]\nk=1\n', ['--lookup', 'nope']);
  assert.match(r.out, /lookup0 nope: \(null\)\nmention: 0\n/);
});

test('an empty or comment-only file is an error (the app then uses the built-in list)', () => {
  for (const text of ['', '# nothing\n\n']) {
    const r = run(text);
    assert.equal(r.code, 1);
    assert.match(r.out, /no presets\ncount 0\n$/);
  }
});

test('errors name the line and leave no presets', () => {
  const cases = [
    ['k=v\n', 1, 'key before the first [preset]'],
    ['[a]\nnot a pair\n', 2, 'expected key=value'],
    ['[a]\n[a]\n', 2, 'duplicate preset name'],
    ['[a]\nk=1\nk=2\n', 3, 'duplicate key in preset'],
    ['[a\n', 1, 'missing ]'],
    ['[a b]\n', 1, 'bad preset name'],
    ['[a]\nk=v,w\n', 2, 'bad value'],
    ['[a]\nk y=v\n', 2, 'bad key'],
    ['[a]\nk=\n', 2, 'bad value'],
    ['[a]\n' + 'k'.repeat(48) + '=v\n', 2, 'key too long'],
    ['[a]\nk=' + 'v'.repeat(24) + '\n', 2, 'value too long'],
    ['[' + 'n'.repeat(24) + ']\n', 1, 'preset name too long'],
    ['[a]\n# ' + 'x'.repeat(200) + '\n', 2, 'line too long'],
  ];
  for (const [text, line, why] of cases) {
    const r = run(text);
    assert.equal(r.code, 1, JSON.stringify(text));
    assert.equal(r.out, `error line ${line}: ${why}\ncount 0\n`);
  }
});

test('limits: 16 presets and 16 keys fit, 17 do not', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `[p${i}]\n`).join('');
  assert.equal(run(many(16)).code, 0);
  assert.match(run(many(17)).out, /^error line 17: too many presets/);
  const keys = (n) => '[a]\n' + Array.from({ length: n }, (_, i) => `k${i}=1\n`).join('');
  assert.equal(run(keys(16)).code, 0);
  assert.match(run(keys(17)).out, /^error line 18: too many keys in preset/);
});

test('the longest accepted line is 120 characters', () => {
  assert.equal(run('[a]\n#' + 'x'.repeat(119) + '\n').code, 0);
  assert.equal(run('[a]\n#' + 'x'.repeat(120) + '\n').code, 1);
});

test('the built-in list parses, starts with defaults, and uses only known option names', () => {
  const r = run('', ['--builtin']);
  assert.equal(r.code, 0);
  assert.match(r.out, /^\[defaults\]\ndescribe: \(core defaults\)\n/);
  const names = [...r.out.matchAll(/^\[(.+)\]$/gm)].map((m) => m[1]);
  assert.ok(names.length >= 6 && new Set(names).size === names.length);
  // Names checked by hand against the pinned core's option table
  // (frontend/libretro_core_options.h at the core/pins.env commit).
  const known = new Set(['drc_thread', 'gpu_thread_rendering', 'spu_thread', '3ds_appcputime',
    'spu_reverb', 'spu_interpolation', 'frameskip_type', 'frameskip_interval', 'psxclock',
    'gpu_unai_fast_lighting', 'dithering'].map((k) => 'pcsx_rearmed_' + k));
  const keys = [...r.out.matchAll(/^(pcsx_rearmed_\w+)=/gm)].map((m) => m[1]);
  assert.ok(keys.length > 0);
  for (const k of keys) assert.ok(known.has(k), k);
  // The text in the C source is what the note documents.
  assert.ok(readFileSync(join(host, 'presets.c'), 'utf8').includes('[threads-on]'));
});
