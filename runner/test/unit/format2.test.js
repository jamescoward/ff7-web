// Scenario format 2 (#37): schema, loader checks, boot points, conditions,
// and tier2.js's snapshot hand-over. No core build needed.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BOOT_POINTS, scriptFrames } from '../../bootpoints.js';
import { BUILTIN_METRICS_2, asSigned, changeOutcome, compareOutcome, conditionHolds, loadBootPoint, nearOutcome, readLoc } from '../../format2.js';
import { validate } from '../../schema.js';
import { SCHEMA_PATH, ScenarioError, loadScenario } from '../../scenario.js';
import { findTier2Scenarios, MAX_METRICS, parseSnapshot } from '../../tier2.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCENARIOS = path.resolve(HERE, '../../../harness/scenarios');
const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
const read = (f) => JSON.parse(readFileSync(path.join(SCENARIOS, f), 'utf8'));

const base = () => ({
  format: 2,
  name: 'f2',
  tier: 1,
  boot: { fixture: 'pad-echo', from: 'pad-echo-ready' },
  memory: {
    counter: { addr: '0x800f0000', type: 'u32' },
    buttons: { addr: '0x800f0008', type: 'u16' },
    marker: { addr: '0x800f0004', type: 'bytes', len: 4 },
  },
  input: [
    { wait: { frames: 3 } },
    { buttons: ['cross', 'up'], frames: 2, port: 0 },
    { wait: { until: { mem: 'buttons', equals: '0xffff' }, timeout: 5 }, metric: 'release' },
    { wait: { until: { mem: 'counter', differs: 0 }, timeout: 5 } },
    { wait: { until: { mem: 'counter', in: [1, '0x100'] }, timeout: 5 } },
  ],
  assert: [
    { expect: { mem: 'counter', in: [30, 100] }, metric: 'counter_ok' },
    { sameState: 'rerun', metric: 'same' },
    { sameState: 'boot' },
  ],
  metrics: ['release', 'counter_ok', 'same', 'snapshot_frames', 'saved_ms', 'counter'],
});
const clone = (o) => structuredClone(o);

describe('format 2 schema', () => {
  test('the base example and every committed format 2 scenario are valid and load', () => {
    assert.deepEqual(validate(schema, base()), []);
    assert.doesNotThrow(() => loadScenario(base()));
    for (const f of ['pad-echo-script.json', 'title-determinism.json', 'title-snapshot-equals-boot.json']) {
      const d = read(f);
      assert.equal(d.format, 2, f);
      assert.deepEqual(validate(schema, d), [], f);
      assert.doesNotThrow(() => loadScenario(d, { allowTier2: d.tier === 2 }), f);
    }
  });

  test('format 1 scenarios still validate (unchanged files)', () => {
    for (const f of ['pad-echo-buttons.json', 'disc-boot-smoke.json']) {
      const d = read(f);
      assert.equal(d.format, 1);
      assert.deepEqual(validate(schema, d), [], f);
    }
  });

  const invalid = {
    'format 1 field frames': (d) => { d.frames = 60; },
    'format 1 input step (from/to)': (d) => { d.input[0] = { from: 1, to: 2, buttons: ['cross'] }; },
    'format 1 checkpoints': (d) => { d.checkpoints = [1]; },
    'coreOptions (a boot point owns them)': (d) => { d.coreOptions = {}; },
    'no boot point': (d) => { delete d.boot.from; },
    'disc as a name': (d) => { d.boot = { disc: 'disc-1', from: 'title' }; },
    'disc 4': (d) => { d.boot = { disc: 4, from: 'title' }; },
    'disc and fixture': (d) => { d.boot.disc = 1; },
    'boot point name with capitals': (d) => { d.boot.from = 'Title'; },
    'empty script': (d) => { d.input = []; },
    'press with no buttons': (d) => { d.input[1].buttons = []; },
    'press of 0 frames': (d) => { d.input[1].frames = 0; },
    'press on port 2': (d) => { d.input[1].port = 2; },
    'wait of 0 frames': (d) => { d.input[0].wait.frames = 0; },
    'wait with frames and until': (d) => { d.input[0].wait.until = { mem: 'counter', equals: 1 }; d.input[0].wait.timeout = 5; },
    'until without timeout': (d) => { delete d.input[2].wait.timeout; },
    'timeout of 0': (d) => { d.input[2].wait.timeout = 0; },
    'metric on a fixed wait': (d) => { d.input[0].metric = 'w'; },
    'condition with two relations': (d) => { d.input[2].wait.until.differs = 1; },
    'condition with no relation': (d) => { delete d.input[2].wait.until.equals; },
    'range with one value': (d) => { d.input[4].wait.until.in = [1]; },
    'range with three values': (d) => { d.input[4].wait.until.in = [1, 2, 3]; },
    'condition at a raw address': (d) => { d.input[2].wait.until = { addr: '0x800f0008', equals: 1 }; },
    'no assert': (d) => { delete d.assert; },
    'empty assert': (d) => { d.assert = []; },
    'sameState of another kind': (d) => { d.assert[1].sameState = 'snapshot'; },
    'format 1 assertion': (d) => { d.assert[0] = { at: 5, mem: 'counter', equals: 1 }; },
    'more than 8 metrics': (d) => { d.metrics = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']; },
    'unknown property': (d) => { d.snapshots = 'x'; },
  };
  for (const [name, mutate] of Object.entries(invalid)) {
    test(`rejects: ${name}`, () => {
      const d = base();
      mutate(d);
      assert.notDeepEqual(validate(schema, d), []);
      assert.throws(() => loadScenario(d), ScenarioError);
    });
  }
});

describe('format 2 loader checks beyond the schema', () => {
  const rejects = {
    'unknown boot point': [(d) => { d.boot.from = 'nowhere'; }, /no boot point named "nowhere"/],
    'boot point of another source': [(d) => { d.boot.from = 'title'; }, /boots \{"disc":1\}/],
    'disc boot from a fixture boot point': [(d) => { d.boot = { disc: 1, from: 'pad-echo-ready' }; }, /boots \{"fixture":"pad-echo"\}/],
    'condition on a bytes location': [(d) => { d.input[2].wait.until.mem = 'marker'; }, /needs a u8, u16 or u32 location/],
    'condition on an unknown name': [(d) => { d.assert[0].expect.mem = 'nope'; }, /no memory location named "nope"/],
    'empty range': [(d) => { d.input[4].wait.until.in = [5, 4]; }, /is empty/],
    'value too big for its type': [(d) => { d.input[2].wait.until.equals = 65536; }, /does not fit in u16/],
    'decimal string': [(d) => { d.input[2].wait.until.equals = '12'; }, /0x hex string/],
    'tier 2 outside the private job': [(d) => { d.tier = 2; }, /only tier 1/],
    'named metric not listed': [(d) => { d.metrics = d.metrics.filter((k) => k !== 'release'); }, /not listed in metrics/],
    'metric named twice': [(d) => { d.assert[2].metric = 'same'; }, /already named/],
    'unknown metric': [(d) => { d.metrics.push('speed'); }, /neither a built-in metric/],
    'metric naming a bytes location': [(d) => { d.metrics.push('marker'); }, /type bytes/],
    'named metric that is also a built-in': [(d) => { d.assert[2].metric = 'frames'; d.metrics.push('frames'); }, /also a built-in metric/],
    'change check on an unknown name': [(d) => { d.assert.push({ change: { mem: 'nope', is: 'increased' } }); }, /change: no memory location named "nope"/],
    'change check on a bytes location': [(d) => { d.assert.push({ change: { mem: 'marker', is: 'changed' } }); }, /change check needs a u8, u16 or u32 location/],
    'change check metric not listed': [(d) => { d.assert.push({ change: { mem: 'counter', is: 'increased' }, metric: 'up' }); }, /not listed in metrics/],
  };
  for (const [name, [mutate, re]] of Object.entries(rejects)) {
    test(`rejects: ${name}`, () => {
      const d = base();
      mutate(d);
      assert.throws(() => loadScenario(d), (e) => e instanceof ScenarioError && re.test(e.message), name);
    });
  }

  test('normalises the script, checks and boot point', () => {
    const sc = loadScenario(base());
    assert.equal(sc.format, 2);
    assert.equal(sc.fixture, 'pad-echo');
    assert.equal(sc.disc, null);
    assert.equal(sc.bootPoint.name, 'pad-echo-ready');
    assert.equal(sc.bootPoint.frames, 30);
    assert.deepEqual(sc.steps.map((s) => s.kind), ['wait', 'press', 'until', 'until', 'until']);
    assert.deepEqual(sc.steps[1], { kind: 'press', mask: (1 << 0) | (1 << 4), port: 0, frames: 2 });
    assert.deepEqual(sc.steps[2].cond, { mem: 'buttons', op: 'equals', value: 0xffff });
    assert.deepEqual(sc.steps[4].cond, { mem: 'counter', op: 'in', lo: 1, hi: 0x100 });
    assert.deepEqual(sc.asserts.map((a) => a.kind), ['expect', 'sameState', 'sameState']);
  });

  test('power-on needs no boot point; a disc boot names disc-N', () => {
    const d = base();
    d.boot = { disc: 2, from: 'power-on' };
    const sc = loadScenario(d);
    assert.equal(sc.bootPoint, null);
    assert.equal(sc.disc, 'disc-2');
  });

  test('every built-in metric is a valid metric key', () => {
    for (const k of BUILTIN_METRICS_2) assert.match(k, /^[a-z][a-z0-9_]{0,31}$/);
    assert.ok(BUILTIN_METRICS_2.includes('snapshot_frames') && BUILTIN_METRICS_2.includes('saved_ms'));
  });
});

describe('change checks (#77)', () => {
  test('the schema accepts the four relations and signed, and refuses others', () => {
    for (const is of ['increased', 'decreased', 'unchanged', 'changed']) {
      const d = base();
      d.assert.push({ change: { mem: 'counter', is, signed: true }, metric: 'dir' });
      d.metrics.push('dir');
      assert.deepEqual(validate(schema, d), [], is);
      const sc = loadScenario(d);
      assert.deepEqual(sc.asserts.at(-1), { kind: 'change', mem: 'counter', is, signed: true, metric: 'dir' });
    }
    for (const bad of [{ mem: 'counter', is: 'grew' }, { mem: 'counter' }, { mem: 'counter', is: 'changed', by: 1 }, { mem: 'counter', is: 'changed', signed: 1 }]) {
      const d = base();
      d.assert.push({ change: bad });
      assert.notDeepEqual(validate(schema, d), [], JSON.stringify(bad));
    }
  });

  test('signed reads two\'s complement of the location size', () => {
    assert.equal(asSigned({ len: 1 }, 0x7f), 127);
    assert.equal(asSigned({ len: 1 }, 0x80), -128);
    assert.equal(asSigned({ len: 2 }, 0xffff), -1);
    assert.equal(asSigned({ len: 4 }, 0xfffffffe), -2);
    assert.equal(asSigned({ len: 4 }, 0x7fffffff), 0x7fffffff);
  });

  test('outcome: sign of end - start and whether the relation holds', () => {
    const u32 = { len: 4 };
    const chk = (is, signed = false) => ({ is, signed });
    assert.deepEqual(changeOutcome(chk('increased'), u32, 5, 9), { sign: 1, holds: true });
    assert.deepEqual(changeOutcome(chk('decreased'), u32, 5, 9), { sign: 1, holds: false });
    assert.deepEqual(changeOutcome(chk('unchanged'), u32, 5, 5), { sign: 0, holds: true });
    assert.deepEqual(changeOutcome(chk('changed'), u32, 5, 5), { sign: 0, holds: false });
    assert.deepEqual(changeOutcome(chk('changed'), u32, 5, 4), { sign: -1, holds: true });
    // Crossing zero: -1 -> 1 is an increase only when read as signed.
    assert.deepEqual(changeOutcome(chk('increased', true), u32, 0xffffffff, 1), { sign: 1, holds: true });
    assert.deepEqual(changeOutcome(chk('increased'), u32, 0xffffffff, 1), { sign: -1, holds: false });
  });
});

describe('near checks (#168)', () => {
  const s32 = { len: 4 };
  const u16 = { len: 2 };
  const locs = [s32, s32, s32, s32, u16, u16];
  const raw = (v) => (v < 0 ? v + 2 ** 32 : v); // an s32 as the u32 read returns it
  const at = (x, y, tx, ty, r1, r2) => [raw(x * 4096), raw(y * 4096), raw(tx * 4096), raw(ty * 4096), r1, r2];

  test('the sign of floor(hypot) - sum of ranges, in shifted units', () => {
    const chk = (is) => ({ shift: 12, is });
    // 3-4-5: distance 5 against ranges 4 + 2 = 6 -> within.
    assert.deepEqual(nearOutcome(chk('within'), locs, at(10, 20, 13, 24, 4, 2)), { sign: -1, holds: true });
    assert.deepEqual(nearOutcome(chk('outside'), locs, at(10, 20, 13, 24, 4, 2)), { sign: -1, holds: false });
    // Exactly the range is not within (the game's rule is strictly less).
    assert.deepEqual(nearOutcome(chk('within'), locs, at(10, 20, 13, 24, 3, 2)), { sign: 0, holds: false });
    assert.deepEqual(nearOutcome(chk('outside'), locs, at(10, 20, 13, 24, 3, 2)), { sign: 0, holds: true });
    assert.deepEqual(nearOutcome(chk('within'), locs, at(10, 20, 13, 24, 2, 2)), { sign: 1, holds: false });
    // Negative coordinates are two's complement; floor of a non-integer distance (hypot(1,1) = 1.41 -> 1).
    assert.deepEqual(nearOutcome(chk('within'), locs, at(-5, -7, -4, -6, 1, 1)), { sign: -1, holds: true });
    assert.deepEqual(nearOutcome(chk('within'), locs, at(-5, -7, -4, -6, 1, 0)), { sign: 0, holds: false });
  });

  test('the shift is arithmetic on each coordinate', () => {
    // PosX -1 (raw) >> 12 is -1, not 0: distance to 0 is 1.
    const v = [raw(-1), 0, 0, 0, 1, 0];
    assert.deepEqual(nearOutcome({ shift: 12, is: 'within' }, locs, v), { sign: 0, holds: false });
    assert.deepEqual(nearOutcome({ shift: 0, is: 'within' }, locs, [5, 0, 0, 0, 6, 0]), { sign: -1, holds: true });
  });

  test('a missing value gives sign 0, not held', () => {
    const v = at(0, 0, 1, 1, 9, 9);
    v[2] = null;
    assert.deepEqual(nearOutcome({ shift: 12, is: 'within' }, locs, v), { sign: 0, holds: false });
    assert.deepEqual(nearOutcome({ shift: 12, is: 'outside' }, locs, v), { sign: 0, holds: false });
  });

  test('loading: names, types and is are checked', () => {
    const doc = base();
    for (const k of ['ax', 'ay', 'bx', 'by']) doc.memory[k] = { addr: '0x800f0000', type: 'u32' };
    doc.memory.r1 = { addr: '0x800f0010', type: 'u16' };
    doc.assert.push({ near: { x: 'ax', y: 'ay', toX: 'bx', toY: 'by', range: ['r1', 'counter'], shift: 12, is: 'within' }, metric: 'n1' });
    doc.metrics.push('n1');
    const sc = loadScenario(doc);
    assert.deepEqual(sc.asserts.at(-1), { kind: 'near', names: ['ax', 'ay', 'bx', 'by', 'r1', 'counter'], shift: 12, plus: 0, is: 'within', metric: 'n1' });

    const noMem = clone(doc);
    noMem.assert.at(-1).near.toY = 'nope';
    assert.throws(() => loadScenario(noMem), /no memory location named "nope"/);
    const bytes = clone(doc);
    bytes.assert.at(-1).near.range = ['marker'];
    assert.throws(() => loadScenario(bytes), /needs u8, u16 or u32/);
    const badIs = clone(doc);
    badIs.assert.at(-1).near.is = 'less';
    assert.throws(() => loadScenario(badIs), /schema/);
    const noRange = clone(doc);
    noRange.assert.at(-1).near.range = [];
    assert.throws(() => loadScenario(noRange), /needs at least one range location or a plus above 0/);
    // #237: a constant plus, with or without range locations.
    const plusOnly = clone(noRange);
    plusOnly.assert.at(-1).near.plus = 256;
    assert.deepEqual(loadScenario(plusOnly).asserts.at(-1), { kind: 'near', names: ['ax', 'ay', 'bx', 'by'], shift: 12, plus: 256, is: 'within', metric: 'n1' });
    const badPlus = clone(plusOnly);
    badPlus.assert.at(-1).near.plus = -1;
    assert.throws(() => loadScenario(badPlus), /schema/);
  });

  test('a constant plus adds to the range (#237)', () => {
    const four = [s32, s32, s32, s32];
    const pts = (x, y, tx, ty) => [raw(x * 4096), raw(y * 4096), raw(tx * 4096), raw(ty * 4096)];
    // Distance 255 against 256 -> within; 256 against 256 -> exactly the range, not within.
    assert.deepEqual(nearOutcome({ shift: 12, plus: 256, is: 'within' }, four, pts(-100, 0, 155, 0)), { sign: -1, holds: true });
    assert.deepEqual(nearOutcome({ shift: 12, plus: 256, is: 'within' }, four, pts(-100, 0, 156, 0)), { sign: 0, holds: false });
    // Ranges and plus add: 5 against 4 + 2 + 0 (no plus) is within, against 1 + 2 + 2 is not.
    assert.deepEqual(nearOutcome({ shift: 12, is: 'within' }, locs, at(10, 20, 13, 24, 4, 2)), { sign: -1, holds: true });
    assert.deepEqual(nearOutcome({ shift: 12, plus: 2, is: 'within' }, locs, at(10, 20, 13, 24, 1, 2)), { sign: 0, holds: false });
    assert.deepEqual(nearOutcome({ shift: 12, plus: 3, is: 'within' }, locs, at(10, 20, 13, 24, 1, 2)), { sign: -1, holds: true });
  });
});

describe('deref locations and compare checks (#112)', () => {
  /** A backend over a 2 MB RAM image (KSEG0, KUSEG and KSEG1 views). */
  const ramBackend = () => {
    const ram = new Uint8Array(0x200000);
    const off = (a) => (a >>> 0) % 0x20000000 & 0x1fffff;
    return {
      ram,
      readMem: (a, n) => ram.slice(off(a), off(a) + n),
      put32: (a, v) => new DataView(ram.buffer).setUint32(off(a), v >>> 0, true),
      put16: (a, v) => new DataView(ram.buffer).setUint16(off(a), v & 0xffff, true),
    };
  };

  test('readLoc follows the pointer at addr, plus deref, each time', () => {
    const b = ramBackend();
    const loc = { addr: 0x80001000, type: 'u16', len: 2, deref: 0x38 };
    b.put32(0x80001000, 0x80115000);
    b.put16(0x80115038, 0x75);
    assert.equal(readLoc(b, loc), 0x75);
    // The pointer is read again: move it and the value follows.
    b.put32(0x80001000, 0x80120000);
    b.put16(0x80120038, 0x1234);
    assert.equal(readLoc(b, loc), 0x1234);
    // Without deref it is a plain read.
    assert.equal(readLoc(b, { addr: 0x80120038, type: 'u16', len: 2 }), 0x1234);
  });

  test('readLoc is null when pointer + deref is not in main RAM', () => {
    const b = ramBackend();
    const loc = { addr: 0x80001000, type: 'u32', len: 4, deref: 0x10 };
    for (const p of [0x1f800000, 0x80200000, 0x801ffff0, 0x00200000]) {
      b.put32(0x80001000, p);
      assert.equal(readLoc(b, loc), null, p.toString(16));
    }
    b.put32(0x80001000, 0); // a null pointer reads KUSEG 0 + deref: in RAM
    assert.equal(readLoc(b, loc), 0);
  });

  test('a missing value satisfies no condition and changes nothing', () => {
    assert.equal(conditionHolds({ op: 'equals', value: 0 }, null), false);
    assert.equal(conditionHolds({ op: 'differs', value: 5 }, null), false);
    assert.equal(conditionHolds({ op: 'in', lo: 0, hi: 9 }, null), false);
    assert.deepEqual(changeOutcome({ is: 'unchanged' }, { len: 2 }, null, 3), { sign: 0, holds: false });
    assert.deepEqual(changeOutcome({ is: 'unchanged' }, { len: 2 }, 3, null), { sign: 0, holds: false });
  });

  test('compare: the sign of a - (b >> shift)', () => {
    const s16 = { len: 2 };
    const s32 = { len: 4 };
    const chk = (is, shift = 0, signed = true) => ({ is, shift, signed });
    // A gateway end at x = -100 against a player at PosX = 50 << 12.
    assert.deepEqual(compareOutcome(chk('less', 12), s16, s32, 0x10000 - 100, 50 * 4096), { sign: -1, holds: true });
    assert.deepEqual(compareOutcome(chk('greater', 12), s16, s32, 0x10000 - 100, 50 * 4096), { sign: -1, holds: false });
    // Negative PosX: the shift is arithmetic (rounds toward -infinity), as the game's >> 12.
    assert.deepEqual(compareOutcome(chk('equal', 12), s16, s32, 0x10000 - 1, 0x100000000 - 1), { sign: 0, holds: true });
    assert.deepEqual(compareOutcome(chk('greater', 12), s16, s32, 0, 0x100000000 - 4096 * 3), { sign: 1, holds: true });
    assert.deepEqual(compareOutcome(chk('unequal'), s16, s16, 7, 7), { sign: 0, holds: false });
    // Unsigned: 0xffff is large.
    assert.deepEqual(compareOutcome(chk('greater', 0, false), s16, s16, 0xffff, 1), { sign: 1, holds: true });
    // A missing side.
    assert.deepEqual(compareOutcome(chk('equal'), s16, s16, null, 1), { sign: 0, holds: false });
  });

  test('loading: deref and compare are checked', () => {
    const doc = base();
    doc.memory.ptr_val = { addr: '0x800f0000', deref: '0x10', type: 'u16' };
    doc.assert.push({ compare: { mem: 'ptr_val', with: 'counter', shift: 2, is: 'less', signed: true }, metric: 'cmp' });
    doc.metrics.push('cmp');
    const sc = loadScenario(doc);
    assert.equal(sc.memory.ptr_val.deref, 0x10);
    assert.deepEqual(sc.asserts.at(-1), { kind: 'compare', mem: 'ptr_val', with: 'counter', shift: 2, is: 'less', signed: true, metric: 'cmp' });

    const noMem = clone(doc);
    noMem.assert.at(-1).compare.with = 'nope';
    assert.throws(() => loadScenario(noMem), /no memory location named "nope"/);
    const bytes = clone(doc);
    bytes.assert.at(-1).compare.with = 'marker';
    assert.throws(() => loadScenario(bytes), /needs u8, u16 or u32/);
    const badIs = clone(doc);
    badIs.assert.at(-1).compare.is = 'below';
    assert.throws(() => loadScenario(badIs), /schema/);
    const derefBytes = clone(doc);
    derefBytes.memory.marker.deref = '0x4';
    assert.throws(() => loadScenario(derefBytes), /deref is for u8, u16 or u32/);
    const ptrOut = clone(doc);
    ptrOut.memory.ptr_val.addr = '0x801ffffe';
    assert.throws(() => loadScenario(ptrOut), /runs past the end of RAM/);
  });
});

describe('index locations (#328)', () => {
  const ramBackend = () => {
    const ram = new Uint8Array(0x200000);
    const off = (a) => (a >>> 0) % 0x20000000 & 0x1fffff;
    return {
      readMem: (a, n) => ram.slice(off(a), off(a) + n),
      put8: (a, v) => { ram[off(a)] = v; },
      put16: (a, v) => new DataView(ram.buffer).setUint16(off(a), v & 0xffff, true),
      put32: (a, v) => new DataView(ram.buffer).setUint32(off(a), v >>> 0, true),
    };
  };

  test('readLoc: window -> entity -> position -> pointer + position + offset, each read again', () => {
    const b = ramBackend();
    const ent = { addr: 0x8008326c, type: 'u8', len: 1 };
    const pc = { addr: 0x800831fc, type: 'u16', len: 2, index: { mem: 'ent', stride: 2, loc: ent } };
    const first = { addr: 0x8009c6dc, type: 'u8', len: 1, deref: 4, index: { mem: 'pc', stride: 1, loc: pc } };
    b.put8(0x8008326c, 5);
    b.put16(0x800831fc + 10, 0x1234);
    b.put32(0x8009c6dc, 0x80120000);
    b.put8(0x80121238, 2);
    assert.equal(readLoc(b, pc), 0x1234);
    assert.equal(readLoc(b, first), 2);
    // Move the entity: the position and the byte follow.
    b.put8(0x8008326c, 6);
    b.put16(0x800831fc + 12, 0x0100);
    b.put8(0x80120104, 9);
    assert.equal(readLoc(b, first), 9);
  });

  test('readLoc is null when the index is, or the moved location leaves main RAM', () => {
    const b = ramBackend();
    const by = { addr: 0x80001000, type: 'u16', len: 2, deref: 0 };
    const loc = { addr: 0x80002000, type: 'u8', len: 1, deref: 0, index: { mem: 'by', stride: 1, loc: by } };
    b.put32(0x80001000, 0x1f800000); // by's pointer is outside RAM: by is null
    b.put32(0x80002000, 0x80100000);
    assert.equal(readLoc(b, loc), null);
    b.put32(0x80001000, 0x80003000);
    b.put16(0x80003000, 0xffff);
    b.put32(0x80002000, 0x801ffff0); // 0x801ffff0 + 0xffff is past the end of RAM
    assert.equal(readLoc(b, loc), null);
    b.put16(0x80003000, 0x0f);
    assert.equal(readLoc(b, loc), 0);
  });

  test('loading: index is checked', () => {
    const doc = base();
    doc.memory.ent = { addr: '0x800f0010', type: 'u8' };
    doc.memory.pc = { addr: '0x800f0020', type: 'u16', index: { mem: 'ent', stride: 2 } };
    doc.memory.op = { addr: '0x800f0030', deref: '0x4', type: 'u8', index: { mem: 'pc', stride: 1 } };
    const sc = loadScenario(clone(doc));
    assert.equal(sc.memory.op.index.mem, 'pc');
    assert.equal(sc.memory.op.index.loc, sc.memory.pc);
    assert.equal(sc.memory.pc.index.loc, sc.memory.ent);

    const noMem = clone(doc);
    noMem.memory.pc.index.mem = 'nope';
    assert.throws(() => loadScenario(noMem), /no memory location named "nope"/);
    const wide = clone(doc);
    wide.memory.ent.type = 'u32';
    assert.throws(() => loadScenario(wide), /must be a u8 or u16 location/);
    const bytes = clone(doc);
    bytes.memory.marker.index = { mem: 'ent', stride: 1 };
    assert.throws(() => loadScenario(bytes), /index is for u8, u16 or u32/);
    const cycle = clone(doc);
    cycle.memory.ent.index = { mem: 'op', stride: 1 };
    assert.throws(() => loadScenario(cycle), /a cycle/);
    const self = clone(doc);
    self.memory.ent.index = { mem: 'ent', stride: 1 };
    assert.throws(() => loadScenario(self), /a cycle/);
    const bigStride = clone(doc);
    bigStride.memory.pc.index.stride = 5;
    assert.throws(() => loadScenario(bigStride), /schema/);
  });
});

describe('conditions', () => {
  test('equals, differs and inclusive ranges', () => {
    assert.equal(conditionHolds({ op: 'equals', value: 5 }, 5), true);
    assert.equal(conditionHolds({ op: 'equals', value: 5 }, 6), false);
    assert.equal(conditionHolds({ op: 'differs', value: 5 }, 6), true);
    assert.equal(conditionHolds({ op: 'differs', value: 5 }, 5), false);
    for (const [v, want] of [[1, false], [2, true], [3, true], [4, true], [5, false]]) {
      assert.equal(conditionHolds({ op: 'in', lo: 2, hi: 4 }, v), want, String(v));
    }
  });
});

describe('boot points', () => {
  test('every boot point script is valid format 2 steps with fixed waits, and the source is a disc or a fixture', () => {
    const stepSchema = { ...schema, oneOf: undefined, $ref: '#/$defs/scriptStep' };
    delete stepSchema.oneOf;
    delete stepSchema.type;
    for (const [name, bp] of Object.entries(BOOT_POINTS)) {
      for (const s of bp.script) assert.deepEqual(validate(stepSchema, s), [], `${name}: ${JSON.stringify(s)}`);
      assert.ok(bp.script.every((s) => !s.wait || 'frames' in s.wait), name);
      assert.ok((bp.source.disc !== undefined) !== (bp.source.fixture !== undefined), name);
      assert.doesNotThrow(() => loadBootPoint(name, bp.source), name);
    }
  });

  test('title: T = 1250, with exactly #36\'s Start presses up to the title (frames 300-1143)', () => {
    const bp = loadBootPoint('title', { disc: 1 });
    assert.equal(bp.frames, 1250);
    assert.equal(scriptFrames(BOOT_POINTS.title.script), 1250);
    // Expand the script into held frames and compare with the smoke scenario's input.
    const held = [];
    let f = 0;
    for (const s of BOOT_POINTS.title.script) {
      const n = s.wait ? s.wait.frames : s.frames ?? 1;
      for (let i = 0; i < n; i++) {
        f += 1;
        if (!s.wait) held.push(f);
      }
    }
    const smoke = read('disc-boot-smoke.json');
    const want = [];
    for (const step of smoke.input) for (let g = step.from; g <= step.to; g++) if (g <= 1250) want.push(g);
    assert.deepEqual(held, want);
    assert.ok(smoke.input.every((s) => s.buttons.length === 1 && s.buttons[0] === 'start'));
    assert.ok(BOOT_POINTS.title.script.every((s) => s.wait || (s.buttons.length === 1 && s.buttons[0] === 'start')));
  });

  test('a boot point refuses waits on conditions', () => {
    const points = { odd: { source: { fixture: 'pad-echo' }, script: [{ wait: { until: { mem: 'x', equals: 1 }, timeout: 2 } }] } };
    assert.throws(() => loadBootPoint('odd', { fixture: 'pad-echo' }, points), /fixed number of frames/);
  });
});

describe('tier2.js snapshot hand-over', () => {
  const frame = (head, body) => Buffer.concat([Buffer.from(`${JSON.stringify(head)}\n`), body]);

  test('parseSnapshot accepts exactly a header line and its bytes', () => {
    const body = Buffer.from([1, 2, 3, 4]);
    const s = parseSnapshot(frame({ ok: true, frames: 30, boot_ms: 12.5, bytes: 4 }, body));
    assert.deepEqual([...s.bytes], [1, 2, 3, 4]);
    assert.equal(s.frames, 30);
    assert.equal(s.bootMs, 12.5);
  });

  const bad = {
    'not ok': frame({ ok: false }, Buffer.alloc(0)),
    'short body': frame({ ok: true, frames: 30, boot_ms: 1, bytes: 5 }, Buffer.alloc(4)),
    'long body': frame({ ok: true, frames: 30, boot_ms: 1, bytes: 3 }, Buffer.alloc(4)),
    'no frames': frame({ ok: true, boot_ms: 1, bytes: 4 }, Buffer.alloc(4)),
    'negative boot_ms': frame({ ok: true, frames: 1, boot_ms: -1, bytes: 4 }, Buffer.alloc(4)),
    'no newline': Buffer.from('{"ok":true}'),
    'garbage': Buffer.from('xx\nyy'),
    'empty': Buffer.alloc(0),
  };
  for (const [name, buf] of Object.entries(bad)) {
    test(`parseSnapshot refuses: ${name}`, () => assert.equal(parseSnapshot(buf), null));
  }

  test('findTier2Scenarios names the boot point of format 2 scenarios only', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ff7-f2-'));
    try {
      const d = base();
      d.tier = 2;
      writeFileSync(path.join(dir, 'f2.json'), JSON.stringify(d));
      writeFileSync(path.join(dir, 'p.json'), JSON.stringify({ ...base(), name: 'p', tier: 2, boot: { fixture: 'pad-echo', from: 'power-on' } }));
      writeFileSync(path.join(dir, 'f1.json'), JSON.stringify({ ...read('pad-echo-buttons.json'), name: 'f1', tier: 2 }));
      const found = findTier2Scenarios(dir);
      assert.deepEqual(found.map((s) => [s.name, s.from]), [['f1', null], ['f2', 'pad-echo-ready'], ['p', null]]);
      assert.ok(found.every((s) => s.metrics.length <= MAX_METRICS));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
