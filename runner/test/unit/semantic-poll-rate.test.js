// Unit (#319): semantic/ helpers that look back over time count game frames,
// not calls or wall time, so their answer does not depend on how often the
// caller polls (docs/ARCHITECTURE_SURVEY.md §8; notes/319-frame-audit.md).
// The same synthetic frames are sampled every frame, every 4 and every 15
// frames. mode()'s movie window has its own rate test (#146,
// semantic-movie-frames.test.js); this file covers the rest of the audit.
// Synthetic values only; no core, no game data.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DEFAULT_TIMING, createPlanExecutor, planCursorMove } from '../../../semantic/planner.js';
import { NAMING_ACTIONS, namingPressAt } from '../../../semantic/controls.js';

const RATES = [1, 4, 15];
const { settle } = DEFAULT_TIMING;

/**
 * Step an executor every `every` frames from frame 1, with the cursor given
 * by cursorAt(frame). Returns the frame and result it stopped with, or the
 * last result after `end`.
 */
function drive(plan, cursorAt, every, end = 600) {
  const run = createPlanExecutor(plan);
  for (let f = 1; f <= end; f += every) {
    const r = run.step(f, cursorAt(f));
    if (r.state !== 'running') return { frame: f, state: r.state, reason: r.error?.reason ?? null };
  }
  return { frame: null, state: 'running', reason: null };
}

/** The first frame a caller polling every `every` frames from frame 1 sees at or after `f`. */
const firstPollAtOrAfter = (f, every) => 1 + Math.ceil((f - 1) / every) * every;

describe('plan executor timeouts count frames, not calls', () => {
  const plan = planCursorMove({ from: 0, to: 3, rows: 8 });

  test('a cursor that never reads: "unread" after settle frames, at every rate', () => {
    const want = settle; // unread on frames 1..settle
    for (const every of RATES) {
      const got = drive(plan, () => null, every);
      assert.equal(got.state, 'failed', `every ${every}`);
      assert.equal(got.reason, 'unread', `every ${every}`);
      assert.equal(got.frame, firstPollAtOrAfter(want, every), `every ${every}: stopped on frame ${got.frame}`);
    }
  });

  test('the cursor stops reading mid-plan: "unread" settle frames later, at every rate', () => {
    // Reads row 0 up to frame 5 (the first press starts on frame 1 and is
    // released by frame 5 at every rate up to 4; at 15 by frame 16), then
    // nothing, so the cursor goes unread while the executor settles.
    const lost = 6;
    for (const every of RATES) {
      const got = drive(plan, (f) => (f < lost ? 0 : null), every);
      assert.equal(got.reason, 'unread', `every ${every}`);
      // Polled sparsely, the settle phase's own frame bound can fire first;
      // either way it stops no later than settle frames after the last read.
      assert.ok(got.frame >= lost && got.frame <= firstPollAtOrAfter(lost + settle - 1, every), `every ${every}: frame ${got.frame}`);
    }
  });

  test('a cursor that never moves: "stuck" at the same frame, at every rate that sees it', () => {
    const stops = RATES.map((every) => drive(plan, () => 0, every));
    for (const [i, got] of stops.entries()) assert.equal(got.reason, 'stuck', `every ${RATES[i]}`);
    // Every frame: held frames 2..5 (hold 4), released at 5, stuck settle frames later.
    const perFrame = stops[0].frame;
    for (const [i, got] of stops.entries()) {
      // A sparser caller sees the press start and the release later, but by
      // frame count; it stops within one poll interval per phase boundary.
      assert.ok(got.frame >= perFrame && got.frame <= perFrame + 2 * RATES[i], `every ${RATES[i]}: ${got.frame} vs ${perFrame}`);
    }
  });

  test('stepped every frame, the unread timeout is unchanged from the call-counting version', () => {
    // Before #319 the executor counted settle unread calls; stepped every
    // frame that is settle frames, so the per-frame result must be the same.
    const got = drive(plan, () => null, 1);
    assert.deepEqual(got, { frame: settle, state: 'failed', reason: 'unread' });
  });

  test('an unread cursor before a press or in the gap is not counted (as before)', () => {
    // Reads fine except for frames inside the first gap; the plan still finishes.
    const timing = { hold: 2, settle: 5, gap: 10 };
    const p = planCursorMove({ from: 0, to: 2, rows: 4, timing });
    const run = createPlanExecutor(p);
    let row = 0;
    let held = 0;
    let r;
    for (let f = 1; f <= 200; f++) {
      // The synthetic game: a press of Down moves the row one frame after it starts.
      if (held && r?.mask === 0) row += 1;
      held = r?.mask ?? 0;
      const inGap = f > 10 && f < 18;
      r = run.step(f, inGap ? null : row);
      if (r.state !== 'running') break;
    }
    assert.equal(r.state, 'done', JSON.stringify(r));
  });
});

describe('naming plan is a pure function of the frame', () => {
  test('the press held on a frame is the same whoever asks and how often', () => {
    const perFrame = [];
    for (let f = 0; f <= 600; f++) perFrame.push(JSON.stringify(namingPressAt(f, NAMING_ACTIONS.useDefault)));
    for (const every of [4, 15]) {
      for (let f = 0; f <= 600; f += every) assert.equal(JSON.stringify(namingPressAt(f, NAMING_ACTIONS.useDefault)), perFrame[f], `frame ${f}`);
    }
  });
});
