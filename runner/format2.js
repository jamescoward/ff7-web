// Scenario format 2 (#37, #74): start from a boot point (a snapshot), a
// named snapshot an earlier scenario kept, or power-on; play an ordered
// script of presses and waits; then check memory conditions and state
// equality. Original project code, GPL-2.0-or-later.
//
// runner/scenario.js dispatches here on "format": 2; the format is
// described in harness/README.md and harness/schema/scenario.schema.json.
//
// What leaves a run: pass/fail per check, frame counts, and the listed
// metrics (numbers). States are compared by SHA-256 of main RAM and the
// picture inside the run; no RAM, picture or hash is reported. Snapshots are
// bytes in memory (backend.saveState); nothing here writes one to a file.
//
// Chains (#74): a scenario with "snapshot": NAME hands the state at the end
// of its script to the caller (opts.onSnapshot), which keeps it in memory for
// later scenarios in the same run with "boot": { "from": NAME }. Such a
// scenario gets the snapshot and its chain: the scenarios that led to it,
// root first, so that "boot" checks can replay the whole chain from
// power-on with no snapshot at all.

import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { createBackend } from './backend.js';
import { BOOT_POINTS, POWER_ON, SAVE_BOOT_POINT, scriptFrames } from './bootpoints.js';
import { DiscError, openDisc } from './disc.js';
import { RAM_SIZE, ramOffset } from './memmap.js';
import { padMask } from './pad.js';
import { BaselineError, baselineFromDisc, kernelFromDisc } from './savegen/baseline.js';
import { descriptionProblems, generateCard } from './savegen/index.js';
import { cardOutcome } from './savegen/read.js';
import { NAME_KINDS, NAME_REPORT, nameCounts, namesHold, textHolds } from './kernel-names.js';
import { routeMetrics, runRoute } from './route.js';
import { PARTS, partDigests } from './stateparts.js';
import { blankCard } from './synth/blank-card.js';
// scenario.js imports this module too; these are used only at call time.
import {
  BOOT_STAGES, ScenarioError, decode, expectedFor, fmtValue, readBuildInfo, resolveDisc, resolveFixture,
} from './scenario.js';

/**
 * Metric keys a format 2 scenario may list besides its numeric memory names
 * and the metrics its waits and checks name:
 *   frames             frames the script ran, counted from the start point
 *   failed_assertions  checks and waits that failed
 *   run_ms, fps        wall time and unthrottled speed of the script's frame loop
 *   boot_stage         how far the run got (scenario.js BOOT_STAGES); 6 = the script ran
 *   disc_error         why the disc could not be opened (disc.js DISC_ERRORS), 0 if it opened
 *   snapshot_frames    frames from power-on to the start point: T of the boot point, or
 *                      for a named snapshot T plus the frames of the chain's scripts;
 *                      0 from power-on or when the boot point was not reached
 *   saved_ms           wall time a restore saves over getting to the start point
 *                      without it: boot_ms - restore_ms, whole milliseconds, at least 0;
 *                      0 from power-on
 *   same_PART          diagnostics (#88), for a scenario with a sameState "boot" check:
 *                      1 if PART of the emulator state (runner/stateparts.js PARTS:
 *                      ram, bios, io, cpu, gpu, spu, cdrom, timers, other) is the same at
 *                      the end of the main run and of the "boot" replay, else 0.
 *                      Compared by hash inside the run, like "boot" itself
 * run_ms, fps and saved_ms vary between runs; the others are deterministic.
 */
export const PART_METRICS = PARTS.map((p) => `same_${p}`);
export const BUILTIN_METRICS_2 = [
  'frames', 'failed_assertions', 'run_ms', 'fps', 'boot_stage', 'disc_error', 'snapshot_frames', 'saved_ms',
  ...PART_METRICS,
];

const NUMERIC = new Set(['u8', 'u16', 'u32']);
/** What a card check (#226) may report as metrics (savegen/read.js cardOutcome). */
export const CARD_REPORT = ['changed', 'slot', 'checksum', 'module', 'location', 'savemap'];
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Normalise a condition; throws ScenarioError. */
function loadCondition(c, memory, where) {
  const loc = memory[c.mem];
  if (!loc) throw new ScenarioError(`${where}: no memory location named "${c.mem}"`);
  if (!NUMERIC.has(loc.type)) throw new ScenarioError(`${where}: a condition needs a u8, u16 or u32 location, "${c.mem}" is ${loc.type}`);
  if ('equals' in c) return { mem: c.mem, op: 'equals', value: expectedFor(loc, c.equals, where) };
  if ('differs' in c) return { mem: c.mem, op: 'differs', value: expectedFor(loc, c.differs, where) };
  const [lo, hi] = c.in.map((v) => expectedFor(loc, v, where));
  if (lo > hi) throw new ScenarioError(`${where}: range [${c.in[0]}, ${c.in[1]}] is empty`);
  return { mem: c.mem, op: 'in', lo, hi };
}

/**
 * The value of a u8/u16/u32 location now. A deref location (#112) reads the
 * u32 pointer at addr and then the value at pointer + deref; it is null
 * when that is not in main RAM (no pointer set yet, or a stale one). An
 * index location (#328) moves by its index location's value times stride
 * (after the deref, if any); it is null when the index is.
 */
export function readLoc(backend, loc) {
  if (loc.deref === undefined && loc.index === undefined) return decode(loc, backend.readMem(loc.addr, loc.len));
  let shift = 0;
  if (loc.index !== undefined) {
    const i = readLoc(backend, loc.index.loc);
    if (i === null) return null;
    shift = i * loc.index.stride;
  }
  const target = (loc.deref === undefined ? loc.addr : decode({ type: 'u32' }, backend.readMem(loc.addr, 4)) + loc.deref) + shift;
  try {
    ramOffset(target, loc.len);
  } catch {
    return null;
  }
  return decode(loc, backend.readMem(target, loc.len));
}

/** Whether value satisfies a loaded condition. A missing value (null) satisfies none. */
export function conditionHolds(cond, value) {
  if (value === null) return false;
  if (cond.op === 'equals') return value === cond.value;
  if (cond.op === 'differs') return value !== cond.value;
  return value >= cond.lo && value <= cond.hi;
}

/** Read a value as two's complement of its location's size (s8/s16/s32). */
export const asSigned = (loc, v) => {
  const bits = 8 * loc.len;
  return v >= 2 ** (bits - 1) ? v - 2 ** bits : v;
};

/**
 * A change check (#77): the sign of end - start (-1, 0 or 1) and whether it
 * satisfies `is`. start and end are decoded (unsigned) values.
 */
export function changeOutcome(chk, loc, start, end) {
  if (start === null || end === null) return { sign: 0, holds: false };
  const s = chk.signed ? asSigned(loc, start) : start;
  const e = chk.signed ? asSigned(loc, end) : end;
  const sign = Math.sign(e - s);
  const holds = { increased: sign > 0, decreased: sign < 0, unchanged: sign === 0, changed: sign !== 0 }[chk.is];
  return { sign, holds };
}

/**
 * A compare check (#112): the sign of a - (b >> shift) (-1, 0 or 1) and
 * whether it satisfies `is`. a and b are decoded (unsigned) values of
 * locations locA and locB; with signed, both are read as two's complement
 * first, so the shift is arithmetic. A missing value gives sign 0, not held.
 */
export function compareOutcome(chk, locA, locB, a, b) {
  if (a === null || b === null) return { sign: 0, holds: false };
  const x = chk.signed ? asSigned(locA, a) : a;
  const y = Math.floor((chk.signed ? asSigned(locB, b) : b) / 2 ** chk.shift);
  const sign = Math.sign(x - y);
  const holds = { less: sign < 0, greater: sign > 0, equal: sign === 0, unequal: sign !== 0 }[chk.is];
  return { sign, holds };
}

/**
 * A near check (#168): the sign of d - r (-1, 0 or 1), where d is the ground
 * distance between two points, floor(hypot(x - toX, y - toY)) after an
 * arithmetic >> shift of each coordinate (all four read as two's
 * complement), and r is the sum of the range locations (unsigned) plus the
 * constant chk.plus (#237; 0 when absent). -1 means
 * strictly within r, as the field module's talk rule (distance < TalkRange +
 * SolidRange; notes/112-field-interactables.md). vals holds the decoded
 * (unsigned) values in the order x, y, toX, toY, ...range; locs the matching
 * locations. A missing value gives sign 0, not held.
 */
export function nearOutcome(chk, locs, vals) {
  if (vals.some((v) => v === null)) return { sign: 0, holds: false };
  const [x, y, tx, ty] = [0, 1, 2, 3].map((i) => Math.floor(asSigned(locs[i], vals[i]) / 2 ** chk.shift));
  const d = Math.floor(Math.hypot(x - tx, y - ty));
  const r = vals.slice(4).reduce((a, b) => a + b, chk.plus ?? 0);
  const sign = Math.sign(d - r);
  const holds = chk.is === 'within' ? sign < 0 : sign >= 0;
  return { sign, holds };
}

/** Normalise a wait's press; null if none. Throws ScenarioError. */
function loadPress(p, where) {
  if (!p) return null;
  const hold = p.hold ?? 1;
  if (hold >= p.every) throw new ScenarioError(`${where}: hold (${hold}) must be less than every (${p.every})`);
  return { mask: padMask(p.buttons), port: p.port ?? 0, every: p.every, hold };
}

/** Normalise script steps: [{ kind: 'press'|'wait'|'until'|'still'|'mark'|'restart', ... }]. Segments are already expanded. */
function loadScript(steps, memory, where, { allowUntil = true } = {}) {
  return steps.map((s, i) => {
    const w = `${where}[${i}]`;
    if (s.buttons) return { kind: 'press', mask: padMask(s.buttons), port: s.port ?? 0, frames: s.frames ?? 1 };
    if (s.segment !== undefined) throw new ScenarioError(`${w}: segment "${s.segment}" was not expanded`);
    if (s.mark !== undefined) {
      if (!allowUntil) throw new ScenarioError(`${w}: a boot point script has no marks`);
      return { kind: 'mark', name: s.mark, index: i };
    }
    if (s.restart !== undefined) {
      if (!allowUntil) throw new ScenarioError(`${w}: a boot point script has no restart`);
      return { kind: 'restart', index: i };
    }
    if (s.route !== undefined) {
      // A route step (#120, runner/route.js): walks the walkmesh to a goal.
      if (!allowUntil) throw new ScenarioError(`${w}: a boot point script has no route`);
      const r = s.route;
      if (r.talk !== undefined && r.to.model === undefined) throw new ScenarioError(`${w}.route: talk needs a model goal`);
      if (r.naming !== undefined && r.scene === undefined) throw new ScenarioError(`${w}.route: naming needs scene`);
      if (r.battle !== undefined && r.scene === undefined) throw new ScenarioError(`${w}.route: battle needs scene`);
      if (r.ask !== undefined && r.talk === undefined) throw new ScenarioError(`${w}.route: ask needs talk`);
      if (r.meshFallback !== undefined && r.scene === undefined) throw new ScenarioError(`${w}.route: meshFallback needs scene`);
      return {
        kind: 'route',
        to: { ...r.to },
        timeout: r.timeout,
        ...(r.patience !== undefined ? { patience: r.patience } : {}),
        ...(r.detour !== undefined ? { detour: r.detour } : {}),
        ...(r.talk !== undefined ? { talk: r.talk } : {}),
        ...(r.ask !== undefined ? { ask: r.ask } : {}),
        ...(r.nudge !== undefined ? { nudge: r.nudge } : {}),
        ...(r.scene !== undefined ? { scene: r.scene } : {}),
        ...(r.naming !== undefined ? { naming: r.naming.map((g) => [...g]) } : {}),
        ...(r.battle !== undefined ? { battle: r.battle.map((g) => [...g]) } : {}),
        ...(r.meshFallback ? { meshFallback: true } : {}),
        report: { ...(r.report ?? {}) },
        leg: [...(r.leg ?? [])],
        legFrom: r.legFrom ?? 0,
        index: i,
      };
    }
    if ('frames' in s.wait) return { kind: 'wait', frames: s.wait.frames };
    if (!allowUntil) throw new ScenarioError(`${w}: a boot point waits a fixed number of frames only`);
    const press = loadPress(s.wait.press, `${w}.wait.press`);
    if ('stillFrames' in s.wait) {
      return { kind: 'still', stillFrames: s.wait.stillFrames, timeout: s.wait.timeout, press, metric: s.metric, index: i };
    }
    return { kind: 'until', cond: loadCondition(s.wait.until, memory, `${w}.wait.until`), timeout: s.wait.timeout, press, metric: s.metric, index: i };
  });
}

/** The boot point a scenario names, normalised; null for power-on. Throws ScenarioError. */
export function loadBootPoint(name, source, points = BOOT_POINTS) {
  if (name === POWER_ON) return null;
  const bp = Object.hasOwn(points, name) ? points[name] : null;
  if (!bp) throw new ScenarioError(`boot.from: no boot point named "${name}" (runner/bootpoints.js)`);
  const same = bp.source.disc !== undefined ? source.disc === bp.source.disc : source.fixture === bp.source.fixture;
  if (!same) throw new ScenarioError(`boot.from: boot point "${name}" boots ${JSON.stringify(bp.source)}, not ${JSON.stringify(source)}`);
  const verify = bp.verify ?? null;
  if (bp.card !== undefined && bp.card !== 'blank') throw new ScenarioError(`boot point "${name}": card must be "blank"`);
  return {
    name,
    steps: loadScript(bp.script, {}, `bootpoints.${name}.script`, { allowUntil: false }),
    frames: scriptFrames(bp.script),
    verify: verify && { addr: verify.addr, len: verify.len, equals: verify.equals ?? null, equalsDiscFile: verify.equalsDiscFile ?? null },
    card: bp.card ?? null,
  };
}

/**
 * A new core instance for a start point: with a memory card in slot 1 when
 * the (root) boot point has card "blank": `card` (a generated card, #38) or
 * a blank, formatted one. Save states do not hold the card
 * (notes/31-card-and-snapshots.md), so every instance that restores such a
 * snapshot gets the same card first; restoring also flags the card as new,
 * so the game looks at it again.
 */
async function newBackend(bp, { verbose } = {}, card = null) {
  const withCard = bp?.card === 'blank';
  const b = await createBackend({ verbose, memoryCard: withCard });
  if (withCard) b.setCard(card ?? blankCard());
  return b;
}

/** Largest save description read. */
const MAX_SAVE_BYTES = 64 * 1024;
const SAVE_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * Read and check a save description, <dir>/<name>.json
 * (harness/schema/save.schema.json). Throws ScenarioError.
 */
export function loadSaveDescription(name, dir) {
  if (!SAVE_NAME_RE.test(name)) throw new ScenarioError(`boot.save: "${name}" is not a valid save description name`);
  if (!dir) throw new ScenarioError(`boot.save: no saves directory for "${name}"`);
  const file = path.join(dir, `${name}.json`);
  let desc;
  try {
    const st = lstatSync(file);
    if (!st.isFile()) throw new Error('not a regular file');
    if (st.size > MAX_SAVE_BYTES) throw new Error(`larger than ${MAX_SAVE_BYTES} bytes`);
    desc = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new ScenarioError(`boot.save: no save description named "${name}" (saves/${name}.json)`);
    throw new ScenarioError(`boot.save: save description "${name}": ${e.message}`);
  }
  const problems = descriptionProblems(desc);
  if (problems.length) throw new ScenarioError(`boot.save: save description "${name}" is not valid: ${problems.join('; ')}`);
  return desc;
}

/**
 * The card a save boot puts in slot 1 (#38): the New Game baseline read from
 * the disc (runner/savegen/baseline.js), the description applied by the
 * #32 generator, and the checksum right or deliberately wrong. Held in
 * memory only. Throws DiscError or BaselineError.
 */
export function saveBootCard(save, discFile) {
  const baseline = baselineFromDisc(discFile);
  return generateCard(baseline, save.desc, { checksum: save.checksum }).card;
}

/** Throw unless `name` can name a snapshot: not a boot point and not power-on. */
function checkSnapshotName(name, where, points) {
  if (name === POWER_ON) throw new ScenarioError(`${where}: "${POWER_ON}" can't name a snapshot`);
  if (Object.hasOwn(points, name)) {
    const src = points[name].source;
    throw new ScenarioError(`${where}: "${name}" is a boot point, not a snapshot; start from it with { ${src.disc !== undefined ? `disc: ${src.disc}` : `fixture: "${src.fixture}"`}, from: "${name}" }`);
  }
}

/**
 * Validate the parts of a format 2 scenario the schema can't express.
 * `doc` already matched the schema; `input` is its script with segments
 * expanded (default doc.input). Returns the normalised scenario.
 */
export function loadScenario2(doc, memory, { bootPoints, input, savesDir } = {}) {
  const points = bootPoints ?? BOOT_POINTS;
  const fail = (msg) => {
    throw new ScenarioError(msg);
  };
  const named = doc.boot.disc === undefined && doc.boot.fixture === undefined;
  let source = null;
  let bootPoint = null;
  let fromSnapshot = null;
  if (named) {
    checkSnapshotName(doc.boot.from, 'boot.from', points);
    fromSnapshot = doc.boot.from;
  } else {
    source = doc.boot.disc !== undefined ? { disc: doc.boot.disc } : { fixture: doc.boot.fixture };
    bootPoint = loadBootPoint(doc.boot.from ?? SAVE_BOOT_POINT, source, points);
  }
  // A boot from a generated save (#38): the boot point's card is replaced
  // by one generated from the description, so the boot point must have one.
  let save = null;
  if (doc.boot.save !== undefined) {
    if (bootPoint === null || bootPoint.card !== 'blank') {
      fail(`boot.save: boot point "${doc.boot.from ?? SAVE_BOOT_POINT}" has no memory card to replace (card "blank")`);
    }
    save = { name: doc.boot.save, desc: loadSaveDescription(doc.boot.save, savesDir), checksum: doc.boot.checksum ?? 'right', slot: doc.boot.slot };
  }
  const snapshotName = doc.snapshot ?? null;
  if (snapshotName !== null) {
    checkSnapshotName(snapshotName, 'snapshot', points);
    if (snapshotName === fromSnapshot) fail(`snapshot: "${snapshotName}" is the snapshot this scenario starts from`);
  }

  const declared = new Map(); // metric -> where
  const name = (metric, where) => {
    if (metric === undefined) return;
    if (declared.has(metric)) fail(`${where}: metric "${metric}" is already named by ${declared.get(metric)}`);
    declared.set(metric, where);
  };
  const steps = loadScript(input ?? doc.input, memory, 'input');
  steps.forEach((s) => (s.kind === 'until' || s.kind === 'still') && name(s.metric, `input[${s.index}]`));
  for (const s of steps) {
    if (s.kind !== 'route') continue;
    for (const [k, m] of Object.entries(s.report)) name(m, `input[${s.index}].route.report.${k}`);
    s.leg.forEach((m, j) => name(m, `input[${s.index}].route.leg[${j}]`));
  }
  const marks = new Set();
  for (const s of steps) {
    if (s.kind !== 'mark') continue;
    if (marks.has(s.name)) fail(`input[${s.index}]: mark "${s.name}" is already set by an earlier step`);
    marks.add(s.name);
  }
  // A restart step (#228) loads the boot point's state again with the card
  // as the script left it, so it needs a boot point with a card, whose state
  // the run holds; a named snapshot's chain would not be replayed.
  const restart = steps.find((s) => s.kind === 'restart');
  if (restart && (bootPoint === null || bootPoint.card !== 'blank')) {
    fail(`input[${restart.index}].restart: the scenario must start from a boot point with a memory card (card "blank"), not ${named ? `snapshot "${fromSnapshot}"` : `"${doc.boot.from ?? SAVE_BOOT_POINT}"`}`);
  }
  // Nor may it keep a named snapshot (#230): a scenario that starts from
  // that snapshot replays this one in its chain, which holds no boot point
  // state for the restart.
  if (restart && snapshotName !== null) {
    fail(`input[${restart.index}].restart: a scenario with a restart step can't keep a snapshot (snapshot "${snapshotName}"); a scenario starting from it would replay the restart without the boot point state`);
  }
  const asserts = doc.assert.map((a, i) => {
    const where = `assert[${i}]`;
    name(a.metric, where);
    if ('expect' in a) return { kind: 'expect', cond: loadCondition(a.expect, memory, `${where}.expect`), metric: a.metric };
    if ('change' in a) {
      const loc = memory[a.change.mem];
      if (!loc) fail(`${where}.change: no memory location named "${a.change.mem}"`);
      if (!NUMERIC.has(loc.type)) fail(`${where}.change: a change check needs a u8, u16 or u32 location, "${a.change.mem}" is ${loc.type}`);
      const { since } = a.change;
      if (since !== undefined && !marks.has(since)) fail(`${where}.change: no mark step named "${since}" in the script`);
      return { kind: 'change', mem: a.change.mem, is: a.change.is, signed: a.change.signed === true, ...(since !== undefined ? { since } : {}), metric: a.metric };
    }
    if ('compare' in a) {
      const c = a.compare;
      for (const k of [c.mem, c.with]) {
        const loc = memory[k];
        if (!loc) fail(`${where}.compare: no memory location named "${k}"`);
        if (!NUMERIC.has(loc.type)) fail(`${where}.compare: a compare check needs u8, u16 or u32 locations, "${k}" is ${loc.type}`);
      }
      return { kind: 'compare', mem: c.mem, with: c.with, shift: c.shift ?? 0, is: c.is, signed: c.signed === true, metric: a.metric };
    }
    if ('near' in a) {
      const n = a.near;
      const names = [n.x, n.y, n.toX, n.toY, ...n.range];
      for (const k of names) {
        const loc = memory[k];
        if (!loc) fail(`${where}.near: no memory location named "${k}"`);
        if (!NUMERIC.has(loc.type)) fail(`${where}.near: a near check needs u8, u16 or u32 locations, "${k}" is ${loc.type}`);
      }
      if (n.range.length === 0 && !n.plus) fail(`${where}.near: needs at least one range location or a plus above 0`);
      return { kind: 'near', names, shift: n.shift ?? 0, plus: n.plus ?? 0, is: n.is, metric: a.metric };
    }
    if ('track' in a) {
      const t = a.track;
      if (t.values.length !== t.marks.length) fail(`${where}.track: values needs one number per mark (${t.marks.length}), has ${t.values.length}`);
      if (new Set(t.values).size < 2) fail(`${where}.track: values must hold at least two different numbers`);
      for (const m of t.marks) if (!marks.has(m)) fail(`${where}.track: no mark step named "${m}" in the script`);
      if (new Set(t.marks).size !== t.marks.length) fail(`${where}.track: a mark is named twice`);
      const from = Number.parseInt(t.from, 16);
      let off;
      try {
        off = ramOffset(from, t.bytes);
      } catch (e) {
        fail(`${where}.track: ${e.message}`);
      }
      const windows = trackWindows(source?.fixture !== undefined);
      if (!windows.some((w) => off >= w.from && off + t.bytes <= w.from + w.bytes)) {
        fail(`${where}.track: 0x${(from >>> 0).toString(16)}+${t.bytes} is outside every search window (${windows.map((w) => w.name).join(', ')})`);
      }
      const found = t.found ?? [];
      found.forEach((k, j) => name(k, `${where}.track.found[${j}]`));
      return { kind: 'track', from, bytes: t.bytes, marks: [...t.marks], values: [...t.values], found, mayMiss: t.mayMiss === true, metric: a.metric };
    }
    if ('kernelNames' in a) {
      // A kernelNames check (#260) reads INIT/KERNEL.BIN from the scenario's
      // own disc, so the scenario must name one.
      if (doc.boot?.disc === undefined) fail(`${where}.kernelNames: the scenario must boot a disc (boot.disc)`);
      const c = a.kernelNames;
      if (!NAME_KINDS.includes(c.kind)) fail(`${where}.kernelNames.kind: one of ${NAME_KINDS.join(', ')}`);
      const report = c.report ?? {};
      for (const k of NAME_REPORT) if (report[k] !== undefined) name(report[k], `${where}.kernelNames.report.${k}`);
      const range = { ...(c.min !== undefined ? { min: c.min } : {}), ...(c.max !== undefined ? { max: c.max } : {}) };
      return { kind: 'kernelNames', names: c.kind, range, report, metric: a.metric };
    }
    if ('ff7Text' in a) {
      // An ff7Text check (#391) decodes game text from main RAM inside the
      // run; only pass or fail leaves it.
      const t = a.ff7Text;
      if (!(Number.isInteger(t.bytes) && t.bytes >= 1 && t.bytes <= 64)) fail(`${where}.ff7Text.bytes: an integer 1-64`);
      const from = Number.parseInt(t.from, 16);
      try {
        ramOffset(from, t.bytes);
      } catch (e) {
        fail(`${where}.ff7Text: ${e.message}`);
      }
      return { kind: 'ff7Text', from, bytes: t.bytes, metric: a.metric };
    }
    if ('card' in a) {
      // A card check (#226) reads the slot 1 card the scenario's own boot
      // point puts in (card "blank"), so it can't start from a named
      // snapshot, whose card is not known here.
      if (bootPoint === null || bootPoint.card !== 'blank') {
        fail(`${where}.card: the scenario must start from a boot point with a memory card (card "blank"), not ${named ? `snapshot "${fromSnapshot}"` : `"${doc.boot.from ?? SAVE_BOOT_POINT}"`}`);
      }
      const c = a.card;
      const report = c.report ?? {};
      for (const k of CARD_REPORT) if (report[k] !== undefined) name(report[k], `${where}.card.report.${k}`);
      return { kind: 'card', ...(c.module !== undefined ? { module: c.module } : {}), report, metric: a.metric };
    }
    return { kind: 'sameState', how: a.sameState, metric: a.metric };
  });
  // #391: ff7Text ranges in one scenario must not overlap, so several checks
  // with different byte counts cannot tell a text's length.
  const texts = asserts.filter((a) => a.kind === 'ff7Text').sort((x, y) => x.from - y.from);
  for (let i = 1; i < texts.length; i++) {
    if (texts[i].from < texts[i - 1].from + texts[i - 1].bytes) fail('assert: two ff7Text checks read overlapping bytes');
  }

  const metrics = [...(doc.metrics ?? [])];
  metrics.forEach((k, i) => {
    const where = `metrics[${i}]`;
    const builtin = BUILTIN_METRICS_2.includes(k);
    const loc = memory[k];
    const isNamed = declared.has(k);
    if (builtin && loc) fail(`${where}: "${k}" is both a built-in metric and a memory name`);
    if (isNamed && (builtin || loc)) fail(`${where}: "${k}" is named by ${declared.get(k)} and is also a ${builtin ? 'built-in metric' : 'memory name'}`);
    if (!builtin && !loc && !isNamed) {
      fail(`${where}: "${k}" is neither a built-in metric (${BUILTIN_METRICS_2.join(', ')}), a memory name, nor a wait's or check's metric`);
    }
    if (loc && !NUMERIC.has(loc.type)) fail(`${where}: memory "${k}" has type bytes; a metric must be a number (u8, u16 or u32)`);
  });
  for (const [k, where] of declared) {
    if (!metrics.includes(k)) fail(`${where}: metric "${k}" is not listed in metrics`);
  }
  const parts = metrics.filter((k) => PART_METRICS.includes(k)).map((k) => k.slice('same_'.length));
  if (parts.length && !asserts.some((a) => a.kind === 'sameState' && a.how === 'boot')) {
    fail(`metrics: ${parts.map((p) => `same_${p}`).join(', ')} compare with the "boot" replay; add a { "sameState": "boot" } check`);
  }

  return {
    format: 2,
    name: doc.name,
    fixture: source?.fixture ?? null,
    disc: source && source.disc !== undefined ? `disc-${source.disc}` : null,
    bootPoint,
    save,
    fromSnapshot,
    snapshotName,
    memory,
    steps,
    asserts,
    metrics,
    parts,
  };
}

/**
 * Where a track check may search (#221), as main-RAM offsets. A search must
 * lie inside one window, so a scenario cannot sweep arbitrary game memory.
 *   overlay   0x801D0000 to the end of RAM: the menu overlays load here
 *             (#135), and #216 found the Equip cursors in it.
 *   pad-echo  0x800F0000, 256 bytes: the homebrew fixture's counter. Only
 *             for scenarios that boot a fixture, where no game is in memory.
 * Add a window only with a reason recorded here and in the issue.
 */
export const TRACK_WINDOWS = Object.freeze([
  Object.freeze({ name: 'overlay', from: 0x1d0000, bytes: 0x30000, fixtureOnly: false }),
  Object.freeze({ name: 'pad-echo', from: 0x0f0000, bytes: 0x100, fixtureOnly: true }),
]);

/** The windows open to a scenario: fixture-only windows need a fixture boot. */
export function trackWindows(fixtureBoot) {
  return TRACK_WINDOWS.filter((w) => fixtureBoot || !w.fixtureOnly);
}

/**
 * A track check reports at most this many matches as its count (#221), so
 * the count can't serve as a histogram of a range: 0 to 4 exactly, then 5
 * for "5 or more".
 */
export const TRACK_COUNT_CAP = 5;

/**
 * A track check (#216): narrow its candidates with the bytes read at one of
 * its marks. cand is null before the first mark (every offset a candidate)
 * and a Uint8Array of 0/1 flags after; returns the new flags. Only offsets
 * whose byte equals value stay candidates.
 */
export function trackNarrow(cand, bytes, value) {
  const out = cand ?? new Uint8Array(bytes.length).fill(1);
  for (let i = 0; i < bytes.length; i++) if (out[i] && bytes[i] !== value) out[i] = 0;
  return out;
}

/**
 * The offsets still flagged, in order: { count, first: the first n offsets }.
 * count is capped at TRACK_COUNT_CAP (#221); first is not affected.
 */
export function trackMatches(cand, n) {
  let count = 0;
  const first = [];
  if (cand) {
    for (let i = 0; i < cand.length; i++) {
      if (!cand[i]) continue;
      count += 1;
      if (first.length < n) first.push(i);
    }
  }
  return { count: Math.min(count, TRACK_COUNT_CAP), first };
}

/** Stops a run at its current stage. */
class StopRun extends Error {
  constructor(cause) {
    super('run stopped', { cause });
  }
}

/** The press a wait holds on its i-th frame (from 1): { mask, port }. */
const pressAt = (press, i) => (press && (i - 1) % press.every < press.hold ? press : null);

/** The value of every u8/u16/u32 location now: Map(name -> value). */
function readAll(backend, memory) {
  const out = new Map();
  for (const [k, loc] of Object.entries(memory)) if (NUMERIC.has(loc.type)) out.set(k, readLoc(backend, loc));
  return out;
}

/**
 * Play script steps on a backend. Returns { frames, waits: Map(step ->
 * frames waited, 0 = timed out), marks: Map(mark name -> Map(memory name ->
 * value)), routes: Map(route step -> runRoute result), timedOut }. A
 * timed-out wait stops the script; marks after it
 * are not reached. restartState: the boot point's state bytes, which a
 * restart step loads again (#228); a restart without it throws.
 */
export function playScript(backend, steps, memory, onMark = null, restartState = null) {
  let frames = 0;
  const waits = new Map();
  const marks = new Map();
  const routes = new Map(); // route step -> runRoute result (#120)
  const frame = (mask = 0, port = 0) => {
    backend.setPad(port === 0 ? mask : 0, 0);
    backend.setPad(port === 1 ? mask : 0, 1);
    backend.stepFrame();
    frames += 1;
  };
  const framePress = (press, i) => {
    const p = pressAt(press, i);
    frame(p ? p.mask : 0, p ? p.port : 0);
  };
  for (const s of steps) {
    if (s.kind === 'mark') {
      marks.set(s.name, readAll(backend, memory));
      if (onMark) onMark(s.name, backend);
    } else if (s.kind === 'restart') {
      // As a save boot puts its card in (#38): the card, then the state at
      // T loaded again, which flags the card as new so the game reads it.
      // Here the card is the one the script left; save states do not hold
      // it (notes/31-card-and-snapshots.md). Takes no frames.
      if (!restartState) throw new Error('a restart step needs the boot point state');
      const card = backend.getCard();
      backend.setCard(card);
      backend.loadState(restartState);
    } else if (s.kind === 'route') {
      routes.set(s, runRoute(backend, s, (mask) => frame(mask, 0)));
    } else if (s.kind === 'press') {
      for (let i = 0; i < s.frames; i++) frame(s.mask, s.port);
    } else if (s.kind === 'wait') {
      for (let i = 0; i < s.frames; i++) frame();
    } else if (s.kind === 'until') {
      const loc = memory[s.cond.mem];
      let waited = 0;
      for (let i = 1; i <= s.timeout; i++) {
        framePress(s.press, i);
        if (conditionHolds(s.cond, readLoc(backend, loc))) {
          waited = i;
          break;
        }
      }
      waits.set(s, waited);
      if (!waited) return { frames, waits, marks, routes, timedOut: true };
    } else {
      // still: the same picture, not one colour, for stillFrames frames in a row.
      let waited = 0;
      let last = null;
      let start = 0;
      let uniform = null; // whether `last` is one colour, once asked
      for (let i = 1; i <= s.timeout; i++) {
        framePress(s.press, i);
        const h = backend.frameHash();
        if (h !== last) {
          last = h;
          start = i;
          uniform = null;
        }
        if (i - start + 1 >= s.stillFrames) {
          if (uniform === null) uniform = backend.frameIsUniform();
          if (!uniform) {
            waited = i;
            break;
          }
        }
      }
      waits.set(s, waited);
      if (!waited) return { frames, waits, marks, routes, timedOut: true };
    }
  }
  return { frames, waits, marks, routes, timedOut: false };
}

/**
 * SHA-256 over main RAM and the last picture: compared inside the run, never
 * reported. With picture false, a fixed marker stands for the picture.
 */
export function stateDigest(backend, { picture = true } = {}) {
  const pic = picture ? Buffer.from(backend.frameHash(), 'hex') : Buffer.from('no new picture');
  return sha256(Buffer.concat([Buffer.from(backend.readMem(0x80000000, RAM_SIZE)), pic]));
}

/**
 * Whether the core delivered a new picture in the frames since `dupesBefore`
 * (backend.stats().duplicateFrames). The last picture is host-side and not
 * part of a snapshot: an instance that restored one has no picture until the
 * core sends a new frame, while an instance that ran on still holds an older
 * one. So a state comparison takes the picture into account only when one
 * was delivered during the script; both sides of the comparison play the
 * same frames, so they agree on that (#74).
 */
const newPicture = (backend, dupesBefore, frames) => backend.stats().duplicateFrames - dupesBefore < frames;

/**
 * Resolve what a scenario or boot point boots: { program, discFile, cleanup }.
 * Throws ScenarioError ("no disc") when a disc boot has no disc.
 */
async function resolveSource({ fixture, disc }, opts) {
  if (fixture) {
    const fx = await resolveFixture(fixture, opts.fixturesDir);
    const dir = mkdtempSync(path.join(tmpdir(), 'ff7-scenario-'));
    const program = path.join(dir, `${fx.name}.exe`);
    writeFileSync(program, fx.bytes);
    return { program, discFile: null, fixture: fx, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  }
  const { file } = resolveDisc(disc, opts.disc);
  return { program: file, discFile: file, fixture: null, cleanup: () => {} };
}

/**
 * The bytes a boot point's verify expects, read before boot. Throws
 * DiscError if the disc can't be read (stage tells how far it got).
 */
function verifyBytes(bp, discFile, setStage) {
  const v = bp?.verify;
  if (!v) return null;
  if (v.equals !== null) return Buffer.from(v.equals, 'hex');
  if (!discFile) throw new ScenarioError(`boot point "${bp.name}" verifies against a disc file but boots no disc`);
  let disc;
  try {
    disc = openDisc(discFile);
  } catch (e) {
    if (e instanceof DiscError && e.step === 'volume') setStage(BOOT_STAGES.image);
    throw e;
  }
  setStage(BOOT_STAGES.volume);
  try {
    const p = v.equalsDiscFile.path;
    let data;
    try {
      data = disc.read(p.endsWith(':BOOT') ? disc.bootPath() : p);
    } catch (e) {
      if (!(e instanceof DiscError)) throw e;
      return false; // missing file: the boot point can't be verified, so it isn't reached
    }
    const { offset } = v.equalsDiscFile;
    return offset + v.len <= data.length ? Buffer.from(data.subarray(offset, offset + v.len)) : false;
  } finally {
    disc.close();
  }
}

/**
 * Power on, play a boot point's script and check its verify (bp null:
 * power-on, nothing to play). Returns { backend, reached, bootMs }. The
 * caller closes the backend.
 */
async function bootThrough(bp, program, want, { verbose } = {}) {
  const t0 = performance.now();
  const backend = await newBackend(bp, { verbose });
  try {
    backend.loadProgram(program);
    if (bp === null) return { backend, reached: true, bootMs: performance.now() - t0 };
    playScript(backend, bp.steps, {});
    const reached = want === null || (want !== false && Buffer.from(backend.readMem(bp.verify.addr, bp.verify.len)).equals(want));
    return { backend, reached, bootMs: performance.now() - t0 };
  } catch (e) {
    try {
      backend.close();
    } catch {
      // a crashed core may not close cleanly
    }
    throw e;
  }
}

const closeQuietly = (b) => {
  try {
    b?.close();
  } catch {
    // a crashed core may not close cleanly
  }
};

/**
 * Boot a boot point and snapshot it, for runner/tier2.js to share between
 * scenarios. Returns { ok, bytes, frames, bootMs } (ok false: not reached,
 * or the disc could not be read). Throws ScenarioError ("no disc").
 */
export async function makeSnapshot(name, opts = {}) {
  const points = opts.bootPoints ?? BOOT_POINTS;
  if (!Object.hasOwn(points, name)) throw new ScenarioError(`no boot point named "${name}"`);
  const { source } = points[name];
  const bp = loadBootPoint(name, source, points);
  const src = await resolveSource({ fixture: source.fixture ?? null, disc: source.disc !== undefined ? `disc-${source.disc}` : null }, opts);
  let backend = null;
  try {
    let want;
    try {
      want = verifyBytes(bp, src.discFile, () => {});
    } catch (e) {
      if (e instanceof DiscError) return { ok: false };
      throw e;
    }
    const r = await bootThrough(bp, src.program, want, opts);
    backend = r.backend;
    if (!r.reached) return { ok: false };
    return { ok: true, bytes: backend.saveState(), frames: bp.frames, bootMs: r.bootMs };
  } finally {
    closeQuietly(backend);
    src.cleanup();
  }
}

/**
 * Check that `chain` (loaded scenarios, root first) leads to the snapshot
 * `sc` starts from: the root starts from a boot point or power-on, each
 * later one from the snapshot the one before kept, and the last keeps
 * sc.fromSnapshot. Throws ScenarioError.
 */
export function checkChain(sc, chain) {
  const bad = (why) => {
    throw new ScenarioError(`snapshot "${sc.fromSnapshot}": ${why}`);
  };
  if (!Array.isArray(chain) || !chain.length) bad('no chain of scenarios that kept it');
  if (chain[0].fromSnapshot !== null) bad(`the chain's first scenario "${chain[0].name}" starts from another snapshot`);
  chain.forEach((c, i) => {
    if (i > 0 && c.fromSnapshot !== chain[i - 1].snapshotName) bad(`"${c.name}" does not start from what "${chain[i - 1].name}" kept`);
  });
  if (chain.at(-1).snapshotName !== sc.fromSnapshot) bad(`the chain's last scenario "${chain.at(-1).name}" does not keep it`);
}

/**
 * Run a loaded format 2 scenario. Options:
 *   disc, fixturesDir, verbose  as for format 1
 *   snapshot   for a boot point: { bytes, frames, bootMs } from makeSnapshot,
 *              restored instead of booting (runner/tier2.js). For a named
 *              snapshot (boot: { from: NAME }): { bytes, frames, bootMs,
 *              chain }, where chain is the loaded scenarios that led to it,
 *              root first (checkChain); required
 *   fresh      boot through the boot point (and the chain's scripts) and
 *              play the script on, with no snapshot at all (for tests)
 *   onSnapshot called with { bytes, frames, bootMs } when the scenario keeps
 *              a snapshot ("snapshot": NAME) and passes
 * Returns the result object (status pass or fail). Throws ScenarioError
 * ("no disc", or "no snapshot" for a named snapshot it was not given)
 * before anything runs.
 */
export async function runScenario2(sc, opts = {}) {
  let chain = [];
  if (sc.fromSnapshot !== null) {
    if (!opts.snapshot) throw new ScenarioError(`no snapshot: "${sc.fromSnapshot}" was not kept by an earlier scenario in this run`);
    chain = opts.snapshot.chain;
    checkChain(sc, chain);
  }
  // Where the chain starts: its root's source and boot point.
  const root = chain.length ? chain[0] : sc;
  const src = await resolveSource({ fixture: root.fixture, disc: root.disc }, opts);
  const bp = root.bootPoint;
  const named = sc.fromSnapshot !== null;
  let stage = BOOT_STAGES.found;
  let discError = 0;
  let stopped = false;
  let reached = bp === null;
  let snapshotFrames = 0;
  let savedMs = 0;
  let run = null; // playScript result of the main run
  let runMs = 0;
  let digest = null;
  let kept = null; // { bytes, frames, bootMs } at the end of the main run, for "snapshot"
  let card = null; // a generated card for a save boot (#38), in memory only
  const finalMem = new Map();
  const sameStates = new Map(); // check -> boolean
  const actual = new Map(); // expect or change check -> value at the end of the script; compare -> [a, b]; near -> values in names order
  const startValues = new Map(); // change check -> value at the start of the script
  const live = new Set();
  const track = (b) => {
    live.add(b);
    return b;
  };
  const release = (b) => {
    live.delete(b);
    closeQuietly(b);
  };
  // track checks (#216): candidate flags per check, narrowed at each of its
  // marks in the main run only; seen counts the marks reached.
  const tracks = new Map(sc.asserts.filter((a) => a.kind === 'track').map((a) => [a, { cand: null, seen: 0 }]));
  const onMark = tracks.size
    ? (mark, backend) => {
        for (const [a, st] of tracks) {
          const i = a.marks.indexOf(mark);
          if (i < 0) continue;
          st.cand = trackNarrow(st.cand, backend.readMem(a.from, a.bytes), a.values[i]);
          st.seen += 1;
        }
      }
    : null;
  const needDigest = sc.asserts.some((a) => a.kind === 'sameState');
  const hasRestart = sc.steps.some((s) => s.kind === 'restart'); // #228: only from a boot point with a card (loadScenario2)
  const cardChecks = sc.asserts.filter((a) => a.kind === 'card');
  const nameChecks = sc.asserts.filter((a) => a.kind === 'kernelNames');
  let kernel = null; // INIT/KERNEL.BIN's bytes for kernelNames checks (#260), in memory only
  let cardBefore = null; // the slot 1 card at the start and end of the main run (#226), in memory only
  let cardAfter = null;
  const wantParts = (sc.parts ?? []).length > 0;
  let mainParts = null; // part -> hash at the end of the main run, for same_PART
  const partsSame = new Map(); // part -> boolean, against the "boot" replay

  /**
   * Play the script from a started backend; returns { run, ms, digest,
   * parts }. parts (with same_PART metrics) hashes each part of a state
   * saved at the end, after the digest.
   */
  const play = (backend, onMark = null, restartState = null) => {
    const dupes = needDigest ? backend.stats().duplicateFrames : 0;
    const t0 = performance.now();
    const r = playScript(backend, sc.steps, sc.memory, onMark, restartState);
    const ms = performance.now() - t0;
    const digest = needDigest ? stateDigest(backend, { picture: newPicture(backend, dupes, r.frames) }) : null;
    return { run: r, ms, digest, parts: wantParts ? partDigests(backend.saveState()) : null };
  };
  /** A backend at the start point (power-on or boot point), plus the snapshot used. */
  const restoreInto = async (bytes) => {
    const t0 = performance.now();
    const b = track(await newBackend(bp, { verbose: opts.verbose }, card));
    b.loadProgram(src.program);
    if (bytes) b.loadState(bytes);
    return { backend: b, ms: performance.now() - t0 };
  };
  /**
   * Get to the start point with no snapshot: boot through the boot point,
   * then play the chain's scripts. Returns { backend, reached, ms, frames,
   * state }: state is the boot point's state (after a save boot's card is
   * in), for a restart step (#228); null when the script has none.
   */
  const fromScratch = async (want) => {
    const r = await bootThrough(bp, src.program, want, opts);
    track(r.backend);
    let reachedHere = r.reached;
    let frames = bp ? bp.frames : 0;
    const t0 = performance.now();
    // Taken even when T was not reached, so a restart step can still run;
    // such a replay's result is discarded (ok false).
    let state = null;
    if ((card && reachedHere) || hasRestart) state = r.backend.saveState();
    if (card && reachedHere) {
      // As a restore does: the generated card in place of the blank one,
      // then the state at T loaded again (which flags the card as new).
      r.backend.setCard(card);
      r.backend.loadState(state);
    }
    if (!hasRestart) state = null;
    for (const c of chain) {
      if (!reachedHere) break;
      const p = playScript(r.backend, c.steps, c.memory);
      frames += p.frames;
      if (p.timedOut) reachedHere = false;
    }
    return { backend: r.backend, reached: reachedHere, ms: r.bootMs + (performance.now() - t0), frames, state };
  };

  try {
    let want = null;
    try {
      want = verifyBytes(bp, src.discFile, (n) => {
        stage = n;
      });
      if (root.save) card = saveBootCard(root.save, src.discFile);
      if (nameChecks.length && src.discFile) kernel = kernelFromDisc(src.discFile);
      stage = BOOT_STAGES.checks;
    } catch (e) {
      // A disc that can't be read, or (save boot) a kernel archive that is
      // not as documented: stop before booting.
      if (e instanceof BaselineError) throw new StopRun(e);
      if (!(e instanceof DiscError)) throw e;
      discError = e.reason;
      throw new StopRun();
    }

    let snapshot = null; // what "rerun" restores
    let main;
    let startMs = 0; // wall time to get to the start point without the snapshot used
    let mainRestart = null; // the boot point state a restart step loads (#228)
    try {
      if (opts.fresh) {
        const r = await fromScratch(want);
        main = { backend: r.backend };
        mainRestart = r.state;
        reached = r.reached;
        snapshotFrames = r.frames;
        startMs = r.ms;
      } else if (named || (bp !== null && opts.snapshot)) {
        snapshot = opts.snapshot;
        main = await restoreInto(snapshot.bytes);
        reached = true;
        snapshotFrames = snapshot.frames;
        startMs = snapshot.bootMs;
        savedMs = Math.max(0, snapshot.bootMs - main.ms);
      } else if (bp === null) {
        main = await restoreInto(null);
        startMs = main.ms;
      } else {
        const r = await bootThrough(bp, src.program, want, opts);
        track(r.backend);
        reached = r.reached;
        if (reached) {
          snapshot = { bytes: r.backend.saveState(), frames: bp.frames, bootMs: r.bootMs };
          release(r.backend);
          main = await restoreInto(snapshot.bytes);
          snapshotFrames = bp.frames;
          startMs = snapshot.bootMs;
          savedMs = Math.max(0, snapshot.bootMs - main.ms);
        } else {
          main = { backend: r.backend };
        }
      }
    } catch (e) {
      // The core refused the program or crashed booting it.
      if (e instanceof ScenarioError) throw e;
      throw new StopRun();
    }
    stage = BOOT_STAGES.loaded;
    if (!reached) {
      snapshotFrames = 0;
      throw new StopRun();
    }
    if (hasRestart && !opts.fresh) mainRestart = snapshot.bytes; // the boot point's state (named snapshots are refused at load)

    try {
      for (const a of sc.asserts) {
        if (a.kind !== 'change' || a.since !== undefined) continue;
        const loc = sc.memory[a.mem];
        startValues.set(a, readLoc(main.backend, loc));
      }
      if (cardChecks.length) cardBefore = main.backend.getCard();
      const p = play(main.backend, onMark, mainRestart);
      if (cardChecks.length) cardAfter = main.backend.getCard();
      ({ run, digest } = p);
      for (const a of sc.asserts) {
        // "since": the value at the mark step, if the script reached it.
        if (a.kind === 'change' && a.since !== undefined && run.marks.has(a.since)) startValues.set(a, run.marks.get(a.since).get(a.mem));
      }
      mainParts = p.parts;
      runMs = p.ms;
      if (sc.snapshotName !== null && !run.timedOut) {
        kept = { bytes: main.backend.saveState(), frames: snapshotFrames + run.frames, bootMs: startMs + p.ms };
      }
      for (const k of sc.metrics) {
        const loc = sc.memory[k];
        if (loc) finalMem.set(k, readLoc(main.backend, loc));
      }
      for (const a of sc.asserts) {
        if (a.kind === 'ff7Text') {
          // Decoded here; only the boolean is kept (#391).
          actual.set(a, textHolds(Uint8Array.from(main.backend.readMem(a.from, a.bytes))));
          continue;
        }
        if (a.kind === 'compare') {
          actual.set(a, [readLoc(main.backend, sc.memory[a.mem]), readLoc(main.backend, sc.memory[a.with])]);
          continue;
        }
        if (a.kind === 'near') {
          actual.set(a, a.names.map((k) => readLoc(main.backend, sc.memory[k])));
          continue;
        }
        if (a.kind !== 'expect' && a.kind !== 'change') continue;
        const loc = sc.memory[a.kind === 'expect' ? a.cond.mem : a.mem];
        actual.set(a, readLoc(main.backend, loc));
      }
      release(main.backend);

      // Play the script again from another start, in a new core instance.
      for (const a of sc.asserts) {
        if (a.kind !== 'sameState') continue;
        // rerun: the same kind of start as the main run; boot: no snapshot.
        let again;
        let ok = true;
        let againRestart = null;
        if (a.how === 'rerun' && snapshot) {
          again = (await restoreInto(snapshot.bytes)).backend;
          againRestart = hasRestart ? snapshot.bytes : null;
        } else if (bp === null && !named) {
          again = (await restoreInto(null)).backend;
        } else {
          const r = await fromScratch(want);
          again = r.backend;
          ok = r.reached;
          againRestart = r.state;
        }
        const p = play(again, null, againRestart);
        sameStates.set(a, ok && p.digest === digest);
        if (a.how === 'boot' && mainParts && !partsSame.size) {
          for (const part of sc.parts) partsSame.set(part, ok && p.parts[part] === mainParts[part]);
        }
        release(again);
      }
    } catch (e) {
      // A core crash part-way: stop with what ran.
      throw new StopRun(e);
    }
    stage = BOOT_STAGES.done;
  } catch (e) {
    if (!(e instanceof StopRun)) throw e;
    stopped = true;
  } finally {
    for (const b of live) closeQuietly(b);
    src.cleanup();
  }

  const timedOut = run?.timedOut ?? false;
  // A stopped run or a timed-out wait fails every check: the state at the
  // end of the script is not the one the scenario describes.
  const ok = (v) => !stopped && !timedOut && v;
  const assertions = sc.asserts.map((a) => {
    if (a.kind === 'expect') {
      const c = a.cond;
      const loc = sc.memory[c.mem];
      const cond = c.op === 'in' ? { mem: c.mem, in: [fmtValue(loc, c.lo), fmtValue(loc, c.hi)] } : { mem: c.mem, [c.op]: fmtValue(loc, c.value) };
      return { expect: cond, pass: ok(actual.has(a) && conditionHolds(c, actual.get(a))) };
    }
    if (a.kind === 'change') {
      const have = startValues.has(a) && actual.has(a);
      const out = have ? changeOutcome(a, sc.memory[a.mem], startValues.get(a), actual.get(a)) : { sign: 0, holds: false };
      return {
        change: { mem: a.mem, is: a.is, ...(a.signed ? { signed: true } : {}), ...(a.since !== undefined ? { since: a.since } : {}) },
        pass: ok(out.holds),
        sign: ok(have) ? out.sign : 0,
      };
    }
    if (a.kind === 'compare') {
      const have = actual.has(a);
      const out = have ? compareOutcome(a, sc.memory[a.mem], sc.memory[a.with], ...actual.get(a)) : { sign: 0, holds: false };
      return {
        compare: { mem: a.mem, with: a.with, ...(a.shift ? { shift: a.shift } : {}), is: a.is, ...(a.signed ? { signed: true } : {}) },
        pass: ok(out.holds),
        sign: ok(have) ? out.sign : 0,
      };
    }
    if (a.kind === 'near') {
      const have = actual.has(a);
      const out = have ? nearOutcome(a, a.names.map((k) => sc.memory[k]), actual.get(a)) : { sign: 0, holds: false };
      const [x, y, toX, toY, ...range] = a.names;
      return {
        near: { x, y, toX, toY, range, ...(a.shift ? { shift: a.shift } : {}), ...(a.plus ? { plus: a.plus } : {}), is: a.is },
        pass: ok(out.holds),
        sign: ok(have) ? out.sign : 0,
      };
    }
    if (a.kind === 'track') {
      const st = tracks.get(a);
      const m = ok(st.seen === a.marks.length) ? trackMatches(st.cand, a.found.length) : { count: 0, first: [] };
      return {
        track: { from: `0x${(a.from >>> 0).toString(16).padStart(8, '0')}`, bytes: a.bytes, marks: a.marks, values: a.values },
        // mayMiss (#221): no match is a passing record, not a failure. A
        // stopped run or a missed mark still fails.
        pass: m.count > 0 || (a.mayMiss && ok(st.seen === a.marks.length)),
        count: m.count,
        found: a.found.map((_, j) => (j < m.first.length ? a.from + m.first[j] : 0)),
      };
    }
    if (a.kind === 'kernelNames') {
      // Read from the disc, not from the run: only these numbers leave.
      const counts = nameCounts(kernel, a.names);
      return { kernelNames: { kind: a.names, ...a.range }, pass: ok(namesHold(counts, a.names, a.range)), ...counts };
    }
    if (a.kind === 'ff7Text') {
      return { ff7Text: { from: `0x${(a.from >>> 0).toString(16).padStart(8, '0')}`, bytes: a.bytes }, pass: ok(actual.get(a) === true) };
    }
    if (a.kind === 'card') {
      const have = cardBefore !== null && cardAfter !== null;
      const out = have ? cardOutcome(cardBefore, cardAfter, { module: a.module }) : null;
      const zero = Object.fromEntries(CARD_REPORT.map((k) => [k, 0]));
      return {
        card: a.module !== undefined ? { module: a.module } : {},
        pass: ok(have && out.holds),
        ...(ok(have) ? Object.fromEntries(CARD_REPORT.map((k) => [k, out[k]])) : zero),
      };
    }
    return { sameState: a.how, pass: ok(sameStates.get(a) === true) };
  });
  const isWait = (s) => s.kind === 'until' || s.kind === 'still';
  const waits = sc.steps
    .filter(isWait)
    .map((s) => ({ step: s.index, frames: run?.waits.get(s) ?? 0, pass: (run?.waits.get(s) ?? 0) > 0 }));
  const failed = assertions.filter((a) => !a.pass).length + waits.filter((w) => !w.pass).length;
  const pass = failed === 0 && !stopped;
  if (pass && kept && opts.onSnapshot) opts.onSnapshot(kept);

  const namedMetrics = new Map();
  sc.steps.forEach((s) => isWait(s) && s.metric !== undefined && namedMetrics.set(s.metric, run?.waits.get(s) ?? 0));
  for (const s of sc.steps) {
    if (s.kind !== 'route') continue;
    // A stopped run reports nothing done (outcome 0), as a timed-out wait does.
    for (const [k, v] of routeMetrics(s, stopped ? null : run?.routes.get(s))) namedMetrics.set(k, v);
  }
  sc.asserts.forEach((a, i) => {
    if (a.kind === 'track') {
      // metric: the number of matches; found: their addresses (0 past the last).
      a.found.forEach((k, j) => namedMetrics.set(k, assertions[i].found[j]));
      namedMetrics.set(a.metric, assertions[i].count);
      return;
    }
    if (a.kind === 'kernelNames') {
      for (const k of NAME_REPORT) if (a.report[k] !== undefined) namedMetrics.set(a.report[k], assertions[i][k]);
    }
    if (a.kind === 'card') {
      for (const k of CARD_REPORT) if (a.report[k] !== undefined) namedMetrics.set(a.report[k], assertions[i][k]);
    }
    if (a.metric === undefined) return;
    namedMetrics.set(a.metric, a.kind === 'change' || a.kind === 'compare' || a.kind === 'near' ? assertions[i].sign : assertions[i].pass ? 1 : 0);
  });
  const framesRun = run?.frames ?? 0;
  const builtin = {
    frames: framesRun,
    failed_assertions: failed,
    run_ms: Math.round(runMs),
    fps: runMs > 0 ? Math.min(Math.round((framesRun * 1e6) / runMs) / 1000, 999999) : 999999,
    boot_stage: stage,
    disc_error: discError,
    snapshot_frames: snapshotFrames,
    saved_ms: Math.round(savedMs),
    ...Object.fromEntries(PARTS.map((part) => [`same_${part}`, ok(partsSame.get(part) === true) ? 1 : 0])),
  };

  const build = readBuildInfo();
  const core = build && { pcsx_rearmed_commit: build.pcsx_rearmed_commit, emsdk_version: build.emsdk_version, wasm_sha256: build.wasm_sha256 };
  const from = named
    ? { snapshot: sc.fromSnapshot, chain: chain.map((c) => c.name), frames: snapshotFrames }
    : bp ? { boot_point: bp.name, frames: bp.frames, reached, ...(sc.save ? { save: sc.save.name, checksum: sc.save.checksum } : {}) } : { boot_point: 'power-on' };
  const result = {
    runner: 'ff7-web/scenario',
    format: 2,
    scenario: sc.name,
    status: pass ? 'pass' : 'fail',
    core,
    ...(src.fixture ? { fixture: { name: src.fixture.name, sha256: src.fixture.sha256, licence: src.fixture.licence } } : { disc: { name: root.disc } }),
    from,
    frames: framesRun,
    boot_stage: stage,
    ...(stopped ? { stopped: true } : {}),
    ...(waits.length ? { waits } : {}),
    assertions,
    ...(sc.snapshotName !== null ? { snapshot: { name: sc.snapshotName, kept: Boolean(pass && kept) } } : {}),
  };
  if (sc.metrics.length) {
    result.metrics = Object.fromEntries(sc.metrics.map((k) => [k, sc.memory[k] ? finalMem.get(k) ?? 0 : namedMetrics.has(k) ? namedMetrics.get(k) : builtin[k]]));
  }
  return result;
}

/**
 * Run loaded scenarios in order in this process, keeping named snapshots in
 * memory between them (as runner/tier2.js does across processes). A
 * scenario from a snapshot that does not exist (yet) is not run: its entry
 * is { scenario, status: 'error', error: 'no snapshot' }. Returns the
 * results, in order. Snapshots are dropped when this returns.
 */
export async function runSequence(scenarios, opts = {}) {
  const kept = new Map(); // name -> { bytes, frames, bootMs, chain }
  const results = [];
  for (const sc of scenarios) {
    // Boot point scenarios boot their own boot point here.
    const snapshot = sc.fromSnapshot !== null ? kept.get(sc.fromSnapshot) : undefined;
    if (sc.fromSnapshot !== null && !snapshot) {
      results.push({ scenario: sc.name, status: 'error', error: 'no snapshot' });
      continue;
    }
    const chain = snapshot?.chain ?? [];
    const onSnapshot = (s) => kept.set(sc.snapshotName, { ...s, chain: [...chain, sc] });
    results.push(await runScenario2(sc, { ...opts, snapshot, onSnapshot }));
  }
  return results;
}
