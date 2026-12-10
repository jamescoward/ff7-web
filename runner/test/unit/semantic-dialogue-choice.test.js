// Unit: the dialogue choice panel's FF7 knowledge in semantic/controls.js
// (#177): which options a choice window has, what a tap plans, which button
// picks. Synthetic dialogue() samples; no game data.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { DIALOGUE_ACTIONS, DIALOGUE_CHOICE, dialogueChoice, dialogueChoiceMove, dialogueChoiceRows } from '../../../semantic/controls.js';
import { createPlanExecutor, planCursorMove } from '../../../semantic/planner.js';
import { PAD } from '../../pad.js';

const ask = (row, first, last, confirmed = true) => ({ value: { open: true, waiting: true, choice: { row, first, last } }, confirmed });

describe('DIALOGUE_ACTIONS.choose and DIALOGUE_CHOICE', () => {
  test('frozen data: Circle picks, no wrap, vertical', () => {
    assert.ok(Object.isFrozen(DIALOGUE_ACTIONS.choose) && Object.isFrozen(DIALOGUE_CHOICE));
    assert.deepEqual(DIALOGUE_ACTIONS.choose, { id: 'choose', button: 'circle', when: 'choice' });
    assert.ok(DIALOGUE_ACTIONS.choose.button in PAD);
    assert.equal(DIALOGUE_CHOICE.wraps, false);
    assert.equal(DIALOGUE_CHOICE.axis, 'vertical');
  });
});

describe('dialogueChoice', () => {
  test('the measured Yes/No shape (#328: first 1, last 2)', () => {
    assert.deepEqual(dialogueChoice(ask(1, 1, 2)), { options: 2, option: 0 });
    assert.deepEqual(dialogueChoice(ask(2, 1, 2)), { options: 2, option: 1 });
  });
  test('options are lines first..last; the option is row - first', () => {
    assert.deepEqual(dialogueChoice(ask(5, 3, 6)), { options: 4, option: 2 });
  });
  test('no choice, unconfirmed, failed, missing range, pointer outside, bad range: null', () => {
    for (const s of [
      { value: { open: true, waiting: true, choice: null }, confirmed: true },
      ask(1, 1, 2, false),
      { value: null, confirmed: false, reason: 'read failed' },
      null, undefined,
      ask(1, null, null),
      ask(0, 1, 2), ask(3, 1, 2),
      ask(1, 2, 1), ask(-1, -1, 0),
      ask(1, 1, 1 + DIALOGUE_CHOICE.optionsMax),
      ask(1.5, 1, 2),
    ]) assert.equal(dialogueChoice(s), null, JSON.stringify(s));
  });
});

describe('dialogueChoiceRows', () => {
  test('one generic label per option, in order', () => {
    assert.deepEqual(dialogueChoiceRows(ask(1, 1, 2)), [{ option: 0, label: 'Choice 1' }, { option: 1, label: 'Choice 2' }]);
    assert.equal(dialogueChoiceRows(ask(4, 4, 4)).length, 1);
    assert.deepEqual(dialogueChoiceRows(ask(1, 1, 2, false)), []);
    assert.deepEqual(dialogueChoiceRows(null), []);
  });
});

describe('dialogueChoiceMove', () => {
  test('planner arguments in option numbers, never wrapping', () => {
    assert.deepEqual(dialogueChoiceMove(ask(1, 1, 3), 2), { from: 0, to: 2, rows: 3, wraps: false, axis: 'vertical' });
    assert.deepEqual(dialogueChoiceMove(ask(3, 1, 3), 0), { from: 2, to: 0, rows: 3, wraps: false, axis: 'vertical' });
  });
  test('the plan for choice 2 of 3 from choice 1 is Down, Down; choice 3 to 1 is Up, Up (no wrap)', () => {
    assert.deepEqual(planCursorMove(dialogueChoiceMove(ask(1, 1, 3), 2)).steps.map((s) => [s.button, s.expect]), [['down', 1], ['down', 2]]);
    assert.deepEqual(planCursorMove(dialogueChoiceMove(ask(3, 1, 3), 0)).steps.map((s) => s.button), ['up', 'up']);
    assert.deepEqual(planCursorMove(dialogueChoiceMove(ask(2, 1, 2), 1)).steps, []);
  });
  test('out of range or no choice: null', () => {
    assert.equal(dialogueChoiceMove(ask(1, 1, 2), 2), null);
    assert.equal(dialogueChoiceMove(ask(1, 1, 2), -1), null);
    assert.equal(dialogueChoiceMove(ask(1, 1, 2), 0.5), null);
    assert.equal(dialogueChoiceMove(ask(1, 1, 2, false), 0), null);
  });
  test('against a clamping pointer (no wrap) the plan runs to done', () => {
    // Synthetic game: Down/Up move the pointer one line on the press edge and stop at the ends.
    function play(sample, option, wrapsInGame) {
      const c = { ...sample.value.choice };
      const exec = createPlanExecutor(planCursorMove(dialogueChoiceMove(sample, option)));
      let held = 0;
      for (let frame = 1; frame < 400; frame++) {
        const out = exec.step(frame, dialogueChoice({ value: { choice: c }, confirmed: true })?.option ?? null);
        if (out.state !== 'running') return out.state;
        const edge = out.mask & ~held;
        held = out.mask;
        const n = c.last - c.first + 1;
        const step = edge & PAD.down ? 1 : edge & PAD.up ? -1 : 0;
        if (step) {
          const o = c.row - c.first + step;
          c.row = c.first + (wrapsInGame ? (o + n) % n : Math.min(n - 1, Math.max(0, o)));
        }
      }
      return 'timeout';
    }
    assert.equal(play(ask(1, 1, 3), 2, false), 'done');
    assert.equal(play(ask(3, 1, 3), 0, false), 'done');
    assert.equal(play(ask(2, 1, 2), 0, false), 'done');
  });
});
