// Native Order screen (#376), behind the Labs flag `native-order` (off by
// default). While the game's Order screen has the party column (semantic
// orderScreen(): a confirmed menu mode, no overlay, the main-menu cursor on
// the Order row; the focus followed by orderFocusAfter), a native panel
// covers the picture with one row per party member and that member's battle
// row (characterRow, front or back). A tap on a member moves the Order
// cursor there with the menu planner (orderCursorPlan, orderCursor checked
// after every press), then presses Circle, Circle: pick the member, and the
// same member again toggles the row (#355 44b, #376 45b). The panel confirms
// by the member's characterRow changing.
//
// No byte says whether the party column has the focus (notes/376-native-
// order.md, agent default): the panel follows the presses it sees. Circle on
// the Order row enters (by the main-menu panel, the pad or anything else),
// Cross leaves, directions keep it, and other input it cannot follow makes
// the focus unknown: taps are then off until the main-menu cursor leaves the
// Order row. Facts, buttons and plans come from semantic/; this file only
// draws, reads and presses. Input only: no game memory is written. Leaving
// the screen, the flag or the gate releases everything.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { createSemantic } from './semantic/layer.js';
import { ORDER_FOCUS, ORDER_SCREEN_ACTIONS, orderCursorPlan, orderFocusAfter, orderMemberLabel, orderMembers, orderRowLabel, orderToggled } from './semantic/order-screen.js';
import { createPlanExecutor } from './semantic/planner.js';
import { PAD } from './pad.js';

export const ORDER_FLAG = 'native-order';
export const ORDER_HZ = 4;
/** Plan loop period: about one game frame (60 Hz). */
export const LOOP_MS = 16;
export const PRESS_MS = 100;
/** Released time before each Circle of a toggle: Tier 2 proved the toggle with 60 frames between presses (44b, 45b). */
export const STEP_MS = 1000;
/** Polls (at ORDER_HZ) to wait for the row to change before saying no change was seen. */
export const CONFIRM_POLLS = 8;
const SOURCE = 'native-order';
const BUTTONS = Object.keys(PAD);

/** Build the panel's fixed parts once: a header, the member list, a message line, Back and Hide. */
export function buildOrderScreen(root) {
  const doc = root.ownerDocument;
  if (root.querySelector('.nor-members')) return;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const head = el('div', 'nor-head');
  head.append(el('span', 'nor-title', 'Order'), el('span', 'nor-hint', 'Tap a member to switch front/back row'));
  const members = el('div', 'nor-members');
  const msg = el('p', 'nor-msg');
  msg.setAttribute('aria-live', 'polite');
  const nav = el('div', 'nor-nav');
  for (const [id, label] of [['back', 'Back'], ['hide', 'Hide']]) {
    const b = el('button', `btn nor-${id}`, label);
    b.type = 'button';
    b.dataset.action = id;
    nav.append(b);
  }
  root.append(head, members, msg, nav);
}

export function createOrderScreen({ root, mixer, labs, timers = globalThis, hz = ORDER_HZ, semanticFor = createSemantic }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { frame, orderScreen(), party() }
  let semantic = null;
  let handle = null;
  let busy = false;
  let view = null; // the last confirmed orderScreen() value on the Order row
  let ids = [null, null, null];
  let focus = ORDER_FOCUS.main;
  let peek = false;
  let ours = 0;
  let prevOthers = 0;
  let run = null; // { exec, to, busy, lastFrame, loop } while a cursor plan runs
  let pressing = null; // timer of a press or a toggle's sequence
  let starting = false;
  let check = null; // { id, before, polls } while confirming a toggle
  let last = null;
  let sent = 0; // presses sent (tests)

  const doc = root.ownerDocument;
  const canWatch = typeof mixer.onChange === 'function';
  const flagOn = () => labs.isOn(ORDER_FLAG);
  const reader = () => {
    if (source) return source;
    if (!gateActive || !backend) return null;
    semantic ??= semanticFor({
      backend: { readMem: (a, l) => backend.readMem(a, l), get frame() { return backend.frame; } },
      exeSha1: ADDRESS_TABLE.exe,
    });
    return semantic;
  };
  const frameNow = () => (source ? source.frame : backend?.frame);
  const shouldRun = () => flagOn() && gateActive && (source !== null || backend !== null);
  const idle = () => run === null && pressing === null && !starting && check === null;
  const setMsg = (text) => { const m = root.querySelector('.nor-msg'); if (m) m.textContent = text; };

  function show(on) {
    root.hidden = !on;
    doc.documentElement.toggleAttribute('data-native-order-on', on);
  }
  function hold(mask) {
    ours = mask;
    mixer.set(SOURCE, mask);
  }
  function release() {
    if (run) { timers.clearInterval(run.loop); run = null; }
    if (pressing !== null) timers.clearTimeout(pressing);
    pressing = null;
    hold(0);
  }
  function reset() {
    release();
    view = null;
    ids = [null, null, null];
    focus = ORDER_FOCUS.main;
    peek = false;
    starting = false;
    check = null;
  }

  /** Press edges from other sources (pad, keyboard, the main-menu panel) move the tracked focus. */
  function onPad(mask) {
    const others = mask & ~ours;
    const down = others & ~prevOthers;
    prevOthers = others;
    if (!down) return;
    const before = focus;
    for (const b of BUTTONS) if (down & PAD[b]) focus = orderFocusAfter(focus, b);
    if (focus === before) return;
    if (run || pressing !== null || check) {
      // Other input while the panel was acting: stop, and don't trust the focus.
      release();
      check = null;
      focus = ORDER_FOCUS.unknown;
    }
    if (focus === ORDER_FOCUS.unknown) setMsg('Pad used: move off Order and back to tap');
    if (focus === ORDER_FOCUS.main) peek = false;
    render();
    sync();
    tick();
  }

  /** Press `button` once, then call `then` once it is released and `gapMs` has passed. */
  function pressThen(button, gapMs, then) {
    sent += 1;
    hold(PAD[button]);
    pressing = timers.setTimeout(() => {
      hold(0);
      pressing = timers.setTimeout(() => { pressing = null; then(); }, gapMs);
    }, PRESS_MS);
    render();
  }

  function render() {
    const members = orderMembers(ids, view?.rows ?? null);
    const box = root.querySelector('.nor-members');
    const have = [...box.querySelectorAll('.nor-member')];
    if (have.length !== members.length || have.some((b, i) => Number(b.dataset.slot) !== members[i].slot)) {
      box.replaceChildren(...members.map((m) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'btn nor-member';
        b.dataset.slot = String(m.slot);
        return b;
      }));
    }
    const ready = idle() && focus === ORDER_FOCUS.party && Number.isInteger(view?.cursor);
    for (const b of box.querySelectorAll('.nor-member')) {
      const m = members.find((x) => x.slot === Number(b.dataset.slot));
      // Character names are not in the game-names tables (#260), so the id is shown.
      b.textContent = m ? orderMemberLabel(m) : '—';
      b.dataset.row = m?.row ?? '';
      b.disabled = !(ready && m && m.row !== null);
      b.toggleAttribute('data-cursor', view?.cursor === m?.slot);
    }
    const back = root.querySelector('.nor-back');
    if (back) back.disabled = !(idle() && focus === ORDER_FOCUS.party);
    root.dataset.focus = focus;
  }

  async function readScreen(sem) {
    let s;
    try { s = await sem?.orderScreen(); } catch { s = null; }
    return s;
  }

  function confirmToggle() {
    const c = check;
    c.polls += 1;
    const now = view?.rows?.[c.id];
    if (orderToggled(c.before, now)) {
      check = null;
      last = { ok: true, toggled: true, id: c.id };
      setMsg(`Now in the ${orderRowLabel(now).toLowerCase()} row`);
    } else if (c.polls >= CONFIRM_POLLS) {
      check = null;
      last = { ok: false, toggled: false, id: c.id, error: { reason: 'no change' } };
      setMsg('No change seen');
    }
  }

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem) return;
      const s = await readScreen(sem);
      if (handle === null || !shouldRun()) return;
      if (!s || s.value === null || s.value === undefined) return; // a failed read changes nothing
      if (!(s.confirmed === true && s.value.onOrderRow === true)) {
        // Off the Order row (or out of the menu): the focus is the main column.
        if (view || !root.hidden || focus !== ORDER_FOCUS.main) { reset(); last = null; setMsg(''); show(false); }
        return;
      }
      view = s.value;
      let p;
      try { p = await sem.party(); } catch { p = null; }
      if (p?.confirmed === true && Array.isArray(p.value)) ids = p.value;
      if (check) confirmToggle();
      if (focus === ORDER_FOCUS.main) { show(false); return; }
      render();
      show(!peek);
    } finally {
      busy = false;
    }
  }

  async function cursorNow() {
    const s = await readScreen(reader());
    if (s?.confirmed !== true || s.value?.onOrderRow !== true) return null;
    return Number.isInteger(s.value.cursor) ? s.value.cursor : null;
  }

  function toggleNow(r) {
    const id = ids[r.to];
    const before = view?.rows?.[id];
    const [first, second] = ORDER_SCREEN_ACTIONS.toggle;
    pressing = timers.setTimeout(() => {
      pressing = null;
      if (!shouldRun() || focus !== ORDER_FOCUS.party) return;
      pressThen(first, STEP_MS, () => {
        if (!shouldRun() || focus !== ORDER_FOCUS.party) return;
        pressThen(second, 0, () => {
          check = { id, before, polls: 0 };
          setMsg('Checking…');
          render();
        });
      });
    }, STEP_MS);
    render();
  }

  async function turn() {
    const r = run;
    if (!r || r.busy) return;
    const frame = frameNow();
    if (frame === r.lastFrame) return;
    r.busy = true;
    const cursor = await cursorNow();
    r.busy = false;
    if (run !== r) return;
    r.lastFrame = frame;
    const out = r.exec.step(frame, cursor);
    hold(out.mask);
    if (out.state === 'running') return;
    timers.clearInterval(r.loop);
    run = null;
    hold(0);
    if (out.state !== 'done') {
      last = { ok: false, to: r.to, error: out.error };
      setMsg('Stopped: the cursor did not move as planned');
      render();
      return;
    }
    last = { ok: true, to: r.to };
    setMsg('Switching row…');
    toggleNow(r);
  }

  /** A tap on party slot `slot`: move the Order cursor there, then Circle, Circle. */
  async function tapMember(slot) {
    if (!shouldRun() || !view || focus !== ORDER_FOCUS.party || !idle()) return;
    const id = ids[slot];
    if (!Number.isInteger(id) || orderMembers(ids, view.rows).every((m) => m.slot !== slot || m.row === null)) return;
    starting = true;
    const from = await cursorNow();
    starting = false;
    if (!shouldRun() || !view || focus !== ORDER_FOCUS.party || !idle()) return;
    if (from === null) { last = { ok: false, to: slot, error: { reason: 'unread' } }; render(); return; }
    let plan;
    try { plan = orderCursorPlan(from, slot); } catch { last = { ok: false, to: slot, error: { reason: 'range' } }; render(); return; }
    last = null;
    setMsg('');
    run = { exec: createPlanExecutor(plan), to: slot, busy: false, lastFrame: null, loop: null };
    run.loop = timers.setInterval(turn, LOOP_MS);
    render();
    turn();
  }

  function tapAction(id) {
    if (id === 'hide') {
      if (!view) return;
      peek = true;
      show(false);
      return;
    }
    if (id === 'back') {
      if (!shouldRun() || !view || focus !== ORDER_FOCUS.party || !idle()) return;
      // Cross returns to the main column (orderFocusAfter); the panel then hides.
      pressThen('cross', 0, () => { focus = orderFocusAfter(focus, 'cross'); peek = false; render(); show(false); });
    }
  }

  function stop() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    reset();
    show(false);
  }
  function sync() {
    if (!shouldRun()) { stop(); return; }
    if (handle !== null) return;
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  buildOrderScreen(root);
  root.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button');
    if (!b || !root.contains(b) || b.disabled) return;
    if (b.dataset.slot !== undefined) tapMember(Number(b.dataset.slot));
    else if (b.dataset.action) tapAction(b.dataset.action);
  });
  if (canWatch) mixer.onChange(onPad);
  labs.onChange((name) => { if (name === ORDER_FLAG) sync(); });
  show(false);
  return {
    tick,
    turn,
    tapMember,
    tapAction,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      sync();
    },
    setBackend(b) { backend = b; sync(); },
    /** Tests: read from `fake` instead of game memory. Flag and gate still apply. */
    setSource(fake) { source = fake; sync(); },
    stop,
    get running() { return handle !== null; },
    get planning() { return run !== null; },
    /** The tracked focus: 'main', 'party' or 'unknown'. */
    get focus() { return focus; },
    get last() { return last; },
    get sent() { return sent; },
  };
}
