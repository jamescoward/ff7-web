// Tap to advance dialogue (#114), behind the Labs flag `dialogue-taps` (off by
// default). When the game's message window waits for Circle, a tap on the
// picture presses Circle once. The meaning (which button, in which state)
// comes from semantic/controls.js; this file only listens, reads and presses.
//
// Taps are heard on the picture canvas only. Drag-to-walk, the pad and the
// status message sit on their own elements, so they never reach this
// listener and dragging is unchanged. A tap is a pointerup close to its
// pointerdown (little movement, short time). A fresh dialogue() read is made
// at tap time; a failed or unconfirmed read sends nothing. Input only.
//
// Choice panel (#177, same flag): while a confirmed choice window is open, a
// panel (`root`) shows one 44 px row per option ("Choice 1", ...; no game
// text). A row tap plans the pointer from its option to the tapped one with
// the menu planner (semantic/planner.js), one game frame at a time, checking
// the pointer read from dialogue() after every press, then presses Circle.
// Which options, how to move and which button come from semantic/controls.js.
// Stop rules (as the main-menu panel, #115): any executor stop reason
// releases everything and sends nothing more, not even Circle. Taps on the
// panel or the picture are ignored while a plan or a press runs.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { DIALOGUE_ACTIONS, dialogueChoice, dialogueChoiceMove, dialogueChoiceRows, dialogueTapButton } from './semantic/controls.js';
import { createSemantic } from './semantic/layer.js';
import { createPlanExecutor, planCursorMove } from './semantic/planner.js';
import { PAD } from './pad.js';

export const TAPS_FLAG = 'dialogue-taps';
export const TAPS_HZ = 4;
export const PRESS_MS = 100;
export const TAP_SLOP_PX = 12;
export const TAP_MAX_MS = 500;
/** Choice plan loop period: about one game frame (60 Hz). */
export const LOOP_MS = 16;
const SOURCE = 'dialogue-taps';

/**
 * Show the choice panel's rows (from dialogueChoiceRows) in `root`, rebuilding
 * the buttons only when the option count changes. [] empties it.
 */
export function renderChoices(root, rows) {
  const doc = root.ownerDocument;
  const have = root.querySelectorAll('.dc-row');
  if (have.length === rows.length) return;
  root.replaceChildren();
  for (const { option, label } of rows) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'btn dc-row';
    b.dataset.option = String(option);
    b.textContent = label;
    root.append(b);
  }
}

export function createDialogueTaps({ target, root = null, mixer, labs, timers = globalThis, hz = TAPS_HZ, semanticFor = createSemantic, now = () => Date.now() }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: an object with dialogue() (and frame, for the choice plan)
  let semantic = null;
  let handle = null;
  let pressing = null; // timeout handle while Circle is held
  let reading = false;
  let busy = false;
  let latest = null; // last polled sample (for tests and debugging; a tap reads afresh)
  let down = null;
  let shown = false; // the choice panel
  let run = null; // { exec, option, busy, lastFrame, loop } while a choice plan runs
  let last = null; // last choice outcome, for tests and debugging

  const flagOn = () => labs.isOn(TAPS_FLAG);
  const reader = () => {
    if (source) return source;
    if (!gateActive || !backend) return null;
    // Read-only view: readMem plus the last frame the worker posted, so mode()'s
    // movie window counts game frames, whatever the polling rate (#146, #181).
    semantic ??= semanticFor({
      backend: { readMem: (a, l) => backend.readMem(a, l), get frame() { return backend.frame; } },
      exeSha1: ADDRESS_TABLE.exe,
    });
    return semantic;
  };
  const shouldRun = () => flagOn() && gateActive && (source !== null || backend !== null);
  const frameNow = () => (source ? source.frame : backend?.frame);
  const idle = () => run === null && pressing === null && !reading;

  function show(rows) {
    shown = rows.length > 0;
    if (!root) return;
    if (shown) renderChoices(root, rows);
    root.hidden = !shown;
    root.ownerDocument.documentElement.toggleAttribute('data-dialogue-choice-on', shown);
  }

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem) return;
      try { latest = await sem.dialogue(); } catch { latest = null; }
      if (handle === null || !shouldRun()) return;
      if (latest?.value == null) return; // a failed read says nothing about the window
      show(dialogueChoiceRows(latest)); // unconfirmed or no choice: hidden
    } finally {
      busy = false;
    }
  }

  function release() {
    if (run) { timers.clearInterval(run.loop); run = null; }
    if (pressing !== null) timers.clearTimeout(pressing);
    pressing = null;
    mixer.set(SOURCE, 0);
  }
  function press(button) {
    mixer.set(SOURCE, PAD[button]);
    pressing = timers.setTimeout(() => { pressing = null; mixer.set(SOURCE, 0); }, PRESS_MS);
  }

  /** One turn of the choice plan loop: read frame and pointer, step the executor, hold its mask. */
  async function turn() {
    const r = run;
    if (!r || r.busy) return;
    const frame = frameNow();
    if (frame === r.lastFrame) return; // the same game frame: nothing new to step
    r.busy = true;
    let cursor = null;
    try { cursor = dialogueChoice(await reader()?.dialogue())?.option ?? null; } catch { /* unread: the executor counts it */ }
    r.busy = false;
    if (run !== r) return; // cancelled while reading
    r.lastFrame = frame;
    const out = r.exec.step(frame, cursor);
    mixer.set(SOURCE, out.mask);
    if (out.state === 'running') return;
    release();
    if (out.state === 'done') {
      last = { ok: true, option: r.option };
      press(DIALOGUE_ACTIONS.choose.button);
    } else {
      last = { ok: false, option: r.option, error: out.error };
    }
  }

  /** A tap on choice row `option` (0-based). Resolves once the plan has started (or been refused). */
  async function tapChoice(option) {
    if (!shouldRun() || !shown || !idle()) return;
    const sem = reader();
    if (!sem) return;
    reading = true;
    let sample;
    try { sample = await sem.dialogue(); } catch { sample = null; }
    reading = false;
    if (!shouldRun() || !shown || !idle()) return;
    const move = dialogueChoiceMove(sample, option);
    if (!move) { last = { ok: false, option, error: { reason: 'unread' } }; return; }
    let plan;
    try { plan = planCursorMove(move); } catch { last = { ok: false, option, error: { reason: 'range' } }; return; }
    last = null;
    run = { exec: createPlanExecutor(plan), option, busy: false, lastFrame: null, loop: null };
    run.loop = timers.setInterval(turn, LOOP_MS);
    turn();
  }

  async function onTap() {
    if (!shouldRun() || !idle()) return;
    const sem = reader();
    if (!sem) return;
    reading = true;
    let sample;
    try { sample = await sem.dialogue(); } catch { sample = null; }
    reading = false;
    latest = sample;
    if (!shouldRun() || !idle()) return;
    const button = dialogueTapButton(sample);
    if (!button || !(button in PAD)) return;
    press(button);
  }

  const onDown = (e) => { down = { x: e.clientX, y: e.clientY, t: now(), id: e.pointerId }; };
  const onUp = (e) => {
    const d = down;
    down = null;
    if (!d || d.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP_PX || now() - d.t > TAP_MAX_MS) return;
    onTap();
  };
  const onCancel = () => { down = null; };
  target.addEventListener('pointerdown', onDown);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);

  function stop() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    latest = null;
    if (run) last = { ok: false, option: run.option, error: { reason: 'stopped' } };
    release();
    show([]);
  }
  function sync() {
    if (!shouldRun()) { stop(); return; }
    if (handle !== null) return;
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  if (root) {
    root.addEventListener('click', (e) => {
      const b = e.target?.closest?.('button');
      if (b && root.contains(b) && b.dataset.option !== undefined) tapChoice(Number(b.dataset.option));
    });
    show([]);
  }
  labs.onChange((name) => { if (name === TAPS_FLAG) sync(); });
  return {
    tick,
    turn,
    /** Tests: a tap, as if the picture had been pressed and released. */
    tap: onTap,
    tapChoice,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      sync();
    },
    setBackend(b) { backend = b; sync(); },
    /** Tests: read from `fake` ({ dialogue(), frame }) instead of game memory. Flag and gate still apply. */
    setSource(fake) { source = fake; sync(); },
    stop,
    get running() { return handle !== null; },
    get latest() { return latest; },
    get shown() { return shown; },
    get planning() { return run !== null; },
    get last() { return last; },
  };
}
