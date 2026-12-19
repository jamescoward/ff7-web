// Unit (no browser): the dialogue choice panel (#177) in dialogue-taps.js,
// against a synthetic choice window: a row tap replays the planner's presses,
// checking the pointer after each, then presses Circle.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createDialogueTaps, TAPS_FLAG } from '../js/dialogue-taps.js';
import { PAD, createInputMixer } from '../js/pad.js';

const sampleOf = (c) => ({ value: { open: true, waiting: true, choice: c ? { ...c } : null }, confirmed: true });

function setup({ flag = true, choice = { row: 1, first: 1, last: 3 }, clamps = true, moves = true } = {}) {
  const intervals = new Set();
  const timeouts = new Set();
  const timers = {
    setInterval(fn) { const h = { fn }; intervals.add(h); return h; },
    clearInterval(h) { intervals.delete(h); },
    setTimeout(fn) { const h = { fn }; timeouts.add(h); return h; },
    clearTimeout(h) { timeouts.delete(h); },
  };
  let on = flag;
  const listeners = [];
  const labs = { isOn: (n) => n === TAPS_FLAG && on, onChange: (cb) => listeners.push(cb), set(v) { on = v; for (const cb of listeners) cb(TAPS_FLAG, v); } };
  const masks = [];
  let held = 0;
  const game = { choice, frame: 0 };
  const mixer = createInputMixer((m) => {
    masks.push(m);
    // The synthetic game moves the pointer on a press edge and stops at the ends.
    const edge = m & ~held;
    held = m;
    const c = game.choice;
    if (!c || !moves) return;
    const step = edge & PAD.down ? 1 : edge & PAD.up ? -1 : 0;
    if (step) c.row = clamps ? Math.min(c.last, Math.max(c.first, c.row + step)) : c.row + step;
  });
  const taps = createDialogueTaps({ target: { addEventListener() {} }, mixer, labs, timers });
  taps.setSource({ async dialogue() { return sampleOf(game.choice); }, get frame() { return game.frame; } });
  taps.setGate({ active: true });
  // Run the plan loop one game frame per turn until it stops.
  async function play(max = 400) {
    for (let i = 0; i < max && taps.planning; i++) { game.frame++; await taps.turn(); }
  }
  const release = () => { for (const h of [...timeouts]) { timeouts.delete(h); h.fn(); } };
  return { taps, masks, game, labs, play, release, timeouts };
}

describe('dialogue choice panel', () => {
  test('shown only while a confirmed choice is open', async () => {
    const s = setup();
    await s.taps.tick();
    assert.equal(s.taps.shown, true);
    s.game.choice = null;
    await s.taps.tick();
    assert.equal(s.taps.shown, false);
  });

  test('tapping choice 2 of 3 replays the planner (Down) and then Circle', async () => {
    const s = setup();
    await s.taps.tick();
    await s.taps.tapChoice(1);
    await s.play();
    assert.deepEqual(s.taps.last, { ok: true, option: 1 });
    assert.equal(s.game.choice.row, 2);
    const presses = s.masks.filter((m, i) => m !== 0 && m !== s.masks[i - 1]);
    assert.deepEqual(presses, [PAD.down, PAD.circle]);
    s.release();
    assert.equal(s.masks.at(-1), 0);
  });

  test('choice 3 from 1: two Downs, then Circle; choice 1 from 3: two Ups', async () => {
    for (const [from, to, button] of [[1, 2, PAD.down], [3, 0, PAD.up]]) {
      const s = setup({ choice: { row: from, first: 1, last: 3 } });
      await s.taps.tick();
      await s.taps.tapChoice(to);
      await s.play();
      assert.equal(s.taps.last.ok, true);
      const presses = s.masks.filter((m, i) => m !== 0 && m !== s.masks[i - 1]);
      assert.deepEqual(presses, [button, button, PAD.circle]);
    }
  });

  test('already on the option: Circle at once', async () => {
    const s = setup({ choice: { row: 2, first: 1, last: 2 } });
    await s.taps.tick();
    await s.taps.tapChoice(1);
    await s.play();
    assert.deepEqual(s.masks.filter((m) => m !== 0), [PAD.circle]);
  });

  test('a pointer that does not move: the plan stops (stuck) and no Circle is sent', async () => {
    const s = setup({ moves: false });
    await s.taps.tick();
    await s.taps.tapChoice(2);
    await s.play();
    assert.equal(s.taps.last.ok, false);
    assert.equal(s.taps.last.error.reason, 'stuck');
    assert.ok(!s.masks.some((m) => m & PAD.circle));
    assert.equal(s.masks.at(-1), 0);
  });

  test('the choice closing mid-plan: the plan stops (unread), no Circle', async () => {
    const s = setup();
    await s.taps.tick();
    await s.taps.tapChoice(2);
    s.game.choice = null;
    await s.play();
    assert.equal(s.taps.last.error.reason, 'unread');
    assert.ok(!s.masks.some((m) => m & PAD.circle));
  });

  test('out-of-range option, a tap while a plan runs, and a picture tap while a plan runs send nothing extra', async () => {
    const s = setup();
    await s.taps.tick();
    await s.taps.tapChoice(5);
    assert.equal(s.taps.last.error.reason, 'unread');
    assert.deepEqual(s.masks, []);
    await s.taps.tapChoice(2);
    assert.equal(s.taps.planning, true);
    const before = s.masks.length;
    await s.taps.tapChoice(0);
    await s.taps.tap(); // picture tap: would be Circle while waiting
    assert.equal(s.masks.length, before);
  });

  test('flag off: no panel and no input; switching it off mid-plan releases', async () => {
    const off = setup({ flag: false });
    await off.taps.tick();
    await off.taps.tapChoice(1);
    assert.equal(off.taps.shown, false);
    assert.deepEqual(off.masks, []);

    const s = setup();
    await s.taps.tick();
    await s.taps.tapChoice(2);
    s.game.frame++; await s.taps.turn();
    s.labs.set(false);
    assert.equal(s.taps.planning, false);
    assert.equal(s.taps.shown, false);
    assert.equal(s.masks.at(-1), 0);
    assert.equal(s.taps.last.error.reason, 'stopped');
  });
});
