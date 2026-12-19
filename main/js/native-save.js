// Native Save screen (#257 part 2), behind the Labs flag `native-save` (off
// by default). While the game's Save screen is open (semantic saveScreen():
// a confirmed world or menu gameState, the Save overlay, a known screen
// state), a native panel covers the picture: the memory card's 15 FF7 files,
// each marked used or empty from the card bytes the page holds
// (cardSaveFiles over the card's directory: names only, no game text) and
// from the game's own file mask once it has read the card.
//
// On the file page, a tap on a file runs saveFilePlan from the game's file
// cursor (row and offset) to that file, one game frame at a time; every step
// checks both, and a mismatch stops the plan. A press that scrolls the list
// is followed by a wait for the scroll to end (saveFileScrolling 0) before
// the next press. Then Circle opens the game's Yes/No prompt; only when it
// reads open with the cursor on Yes does the panel press Circle again. It
// then reads the file mask and the card until the save shows ("Saved to
// file N") or gives up ("No change seen"). A tap on a used file first asks,
// in the panel, whether to overwrite it; nothing is pressed until Overwrite.
// On the card page, "Use card 1" presses Circle while the game's card cursor
// reads slot 1. Back presses Cross. Hide uncovers the picture until the Save
// screen closes. Facts, buttons and plans come from semantic/; this file
// only draws, reads and presses. Input only: no game memory or card bytes
// are written by the page.
//
// Stop rules (as the native Item screen, #135): any stop releases everything
// and sends nothing more, Circle included. Taps are ignored while a plan or
// a press runs. Leaving the Save screen, the flag or the gate cancels and
// releases.
// Original project code, GPL-2.0-or-later.

import { cardDigest } from './memcard.js';
import { ADDRESS_TABLE } from './semantic/addresses.js';
import { SAVE_SCREEN_ACTIONS } from './semantic/controls.js';
import { createSemantic } from './semantic/layer.js';
import { createPlanExecutor } from './semantic/planner.js';
import { SAVE_CONFIRM, SAVE_FILES, cardSaveFiles, saveFileCursor, saveFileIndex, saveFilePlan, saveFilesUsed, saveOutcome } from './semantic/save-screen.js';
import { PAD } from './pad.js';

export const SAVE_FLAG = 'native-save';
export const SAVE_HZ = 4;
/** Plan loop period: about one game frame (60 Hz). */
export const LOOP_MS = 16;
export const PRESS_MS = 100;
/** Polls (at SAVE_HZ) to wait for the Yes/No prompt after the first Circle. */
export const PROMPT_POLLS = 8;
/** Polls (at SAVE_HZ) to wait for the save to show in the mask and the card. */
export const CHECK_POLLS = 16;
/**
 * Game frames with nothing held between the plan's Circle and the Yes press,
 * so the game sees two presses, not one long hold.
 */
export const RELEASE_FRAMES = 6;
/** Plan-loop turns to wait for a scroll to end before giving up. */
export const SCROLL_TURNS = 120;
const SOURCE = 'native-save';

/** Build the panel's fixed parts once: a header, 15 file buttons, the overwrite prompt, and Card 1 / Back / Hide. */
export function buildSaveScreen(root) {
  const doc = root.ownerDocument;
  if (root.querySelector('.ns-files')) return;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (cls, text, data) => {
    const b = el('button', `btn ${cls}`, text);
    b.type = 'button';
    Object.assign(b.dataset, data);
    return b;
  };
  const head = el('div', 'ns-head');
  head.append(el('span', 'ns-title', 'Save'), el('span', 'ns-msg'));
  const files = el('div', 'ns-files');
  for (let file = 0; file < SAVE_FILES; file++) files.append(button('ns-file', `File ${file + 1}`, { file: String(file) }));
  const ask = el('div', 'ns-ask');
  ask.hidden = true;
  ask.append(el('span', 'ns-ask-text'), button('ns-overwrite', 'Overwrite', { action: 'overwrite' }), button('ns-cancel', 'Cancel', { action: 'cancel' }));
  const nav = el('div', 'ns-nav');
  nav.append(
    button('ns-card', SAVE_SCREEN_ACTIONS.select.label, { action: 'card' }),
    button('ns-back', SAVE_SCREEN_ACTIONS.back.label, { action: 'back' }),
    button('ns-hide', 'Hide', { action: 'hide' }),
  );
  root.append(head, files, ask, nav);
}

/** A file button's text: its number and whether it is used. `used` is true, false or null (unknown). */
export function fileLabel(file, used) {
  return `File ${file + 1}  ${used === true ? 'used' : used === false ? 'empty' : '?'}`;
}

/**
 * `getCard`: async () => the slot 1 card bytes the page holds now (a raw
 * 128 KiB image) or null. Tests pass it in the source instead.
 */
export function createSaveScreen({ root, mixer, labs, timers = globalThis, hz = SAVE_HZ, semanticFor = createSemantic, getCard = async () => null }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { saveScreen(), getCard(), frame }
  let semantic = null;
  let handle = null; // poll
  let busy = false;
  let view = null; // the last saveScreen() value with a page, or null
  let cardFiles = null; // cardSaveFiles() of the last card read, or null
  let cardHash = null; // cardDigest() of that card, or null
  let peek = false; // Hide: uncovered until the Save screen closes
  let asking = null; // file index awaiting the overwrite answer
  let run = null; // { exec, plan, to, loop, busy, lastFrame, waitTurns } while a plan runs
  let pressing = null;
  let releasedAt = null; // the frame the last press was released on
  let starting = false;
  let flow = null; // { phase: 'prompt' | 'check', file, before, polls } after the plan
  let last = null; // last outcome, for tests and debugging

  const doc = root.ownerDocument;
  const msg = () => root.querySelector('.ns-msg');
  const flagOn = () => labs.isOn(SAVE_FLAG);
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
  const idle = () => run === null && pressing === null && !starting && flow === null;
  const setMsg = (text) => { const m = msg(); if (m) m.textContent = text; };

  /** Used, empty or unknown (null) for each file: the card's directory, or the game's mask once read. */
  function usedFiles() {
    const fromMask = saveFilesUsed(view?.mask ?? null);
    return Array.from({ length: SAVE_FILES }, (_, i) => {
      const c = cardFiles ? cardFiles[i] : null;
      const m = fromMask ? fromMask[i] : null;
      if (c === true || m === true) return true;
      if (c === false || m === false) return false;
      return null;
    });
  }

  function show(on) {
    root.hidden = !on;
    doc.documentElement.toggleAttribute('data-native-save-on', on);
  }
  function release() {
    if (run) { timers.clearInterval(run.loop); run = null; }
    if (pressing !== null) timers.clearTimeout(pressing);
    pressing = null;
    mixer.set(SOURCE, 0);
  }
  function pressFor(button) {
    mixer.set(SOURCE, PAD[button]);
    pressing = timers.setTimeout(() => { pressing = null; releasedAt = frameNow() ?? null; mixer.set(SOURCE, 0); render(); }, PRESS_MS);
    render();
  }
  /** Stop with a message: release everything and send nothing more. */
  function halt(text, error) {
    release();
    flow = null;
    last = { ok: false, ...error };
    setMsg(text);
    render();
  }

  function render() {
    const page = view?.page ?? null;
    const ready = idle() && asking === null;
    const fileReady = ready && page === 'file' && view.scrolling === 0 && saveFileIndex(view.fileRow, view.fileOffset) !== null;
    const cursor = page === 'file' || page === 'confirm' ? saveFileIndex(view.fileRow, view.fileOffset) : null;
    const used = usedFiles();
    root.dataset.page = page ?? '';
    for (const b of root.querySelectorAll('.ns-file')) {
      const file = Number(b.dataset.file);
      b.textContent = fileLabel(file, used[file]);
      b.disabled = !(fileReady && used[file] !== null);
      b.toggleAttribute('data-used', used[file] === true);
      b.toggleAttribute('data-cursor', cursor === file);
      b.toggleAttribute('data-chosen', (asking ?? run?.to ?? flow?.file ?? null) === file);
    }
    const ask = root.querySelector('.ns-ask');
    if (ask) {
      ask.hidden = asking === null;
      const t = ask.querySelector('.ns-ask-text');
      if (t) t.textContent = asking === null ? '' : `Overwrite file ${asking + 1}?`;
    }
    const card = root.querySelector('.ns-card');
    if (card) card.disabled = !(ready && page === 'card' && view.cardRow === 0);
    const back = root.querySelector('.ns-back');
    if (back) back.disabled = !(ready && page !== null);
  }

  async function readCard(sem) {
    let bytes;
    try { bytes = sem === source ? await source.getCard?.() : await getCard(); } catch { bytes = null; }
    const files = cardSaveFiles(bytes);
    return files ? { files, digest: cardDigest(bytes) } : null;
  }

  /** After the plan's Circle: wait for the prompt on Yes, then press Yes; then wait for the save to show. */
  async function advance(sem, card) {
    const f = flow;
    f.polls += 1;
    if (f.phase === 'prompt') {
      if (view?.page === 'confirm') {
        const frame = frameNow();
        if (Number.isInteger(frame) && Number.isInteger(releasedAt) && frame - releasedAt < RELEASE_FRAMES) { f.polls -= 1; return; }
        if (view.confirmRow !== SAVE_CONFIRM.yes) { halt('Stopped: the prompt is not on Yes', { file: f.file, error: { reason: 'prompt row', actual: view.confirmRow } }); return; }
        flow = { ...f, phase: 'check', polls: 0 };
        setMsg('Saving…');
        pressFor(SAVE_SCREEN_ACTIONS.select.button);
        return;
      }
      if (f.polls >= PROMPT_POLLS) halt('Stopped: the Yes/No prompt did not open', { file: f.file, error: { reason: 'no prompt', actual: view?.page ?? null } });
      return;
    }
    const after = { mask: view?.mask ?? null, files: card?.files ?? null, digest: card?.digest ?? null };
    const out = saveOutcome(f.before, after, f.file);
    if (out.saved) {
      flow = null;
      last = { ok: true, saved: true, file: f.file, outcome: out };
      setMsg(`Saved to file ${f.file + 1}`);
    } else if (f.polls >= CHECK_POLLS) {
      flow = null;
      last = { ok: false, saved: false, file: f.file, outcome: out, error: { reason: 'no change' } };
      setMsg('No change seen');
    }
  }

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem) return;
      let s;
      try { s = await sem.saveScreen(); } catch { s = null; }
      if (handle === null || !shouldRun()) return;
      if (!s || s.value === null || s.value === undefined) return; // a failed read changes nothing
      const page = s.confirmed === true ? s.value.page : null;
      if (!page) {
        release();
        view = null;
        peek = false;
        asking = null;
        flow = null;
        show(false);
        return;
      }
      view = s.value;
      const card = await readCard(sem);
      if (card) { cardFiles = card.files; cardHash = card.digest; }
      if (flow && pressing === null) await advance(sem, card);
      render();
      show(!peek);
    } finally {
      busy = false;
    }
  }

  /** The confirmed Save screen value now, or null. */
  async function readView() {
    let s;
    try { s = await reader()?.saveScreen(); } catch { s = null; }
    return s?.confirmed === true && s.value?.page ? s.value : null;
  }

  /** One turn of the plan loop: read frame and cursors, step the executor, hold its mask. */
  async function turn() {
    const r = run;
    if (!r || r.busy) return;
    const frame = frameNow();
    if (frame === r.lastFrame) return;
    r.busy = true;
    const v = await readView();
    r.busy = false;
    if (run !== r) return;
    r.lastFrame = frame;
    if (v?.page !== 'file') { halt('Stopped: the file list closed', { to: r.to, error: { reason: 'page', actual: v?.page ?? null } }); return; }
    // A scroll animates; the game ignores presses until it ends. Between
    // presses (nothing held), wait for it instead of stepping the executor.
    if (v.scrolling !== 0 && r.mask === 0) {
      if (++r.waitTurns > SCROLL_TURNS) halt('Stopped: the list did not stop scrolling', { to: r.to, error: { reason: 'scroll' } });
      return;
    }
    r.waitTurns = 0;
    const cursor = saveFileCursor(r.plan, { row: v.fileRow, offset: v.fileOffset });
    const out = r.exec.step(frame, cursor);
    r.mask = out.mask;
    mixer.set(SOURCE, out.mask);
    if (out.state === 'running') return;
    if (out.state !== 'done') { halt('Stopped: the cursor did not move as planned', { to: r.to, error: out.error }); return; }
    release();
    flow = { phase: 'prompt', file: r.to, before: r.before, polls: 0 };
    last = { ok: true, planned: true, to: r.to };
    setMsg('Opening the prompt…');
    pressFor(SAVE_SCREEN_ACTIONS.select.button);
  }

  async function startPlan(file) {
    if (!shouldRun() || view?.page !== 'file' || !idle()) return;
    starting = true;
    const v = await readView();
    const sem = reader();
    const card = sem ? await readCard(sem) : null;
    starting = false;
    if (!shouldRun() || !idle() || v?.page !== 'file') return;
    if (saveFileIndex(v.fileRow, v.fileOffset) === null || v.scrolling !== 0) { last = { ok: false, to: file, error: { reason: 'unread' } }; render(); return; }
    let plan;
    try { plan = saveFilePlan({ row: v.fileRow, offset: v.fileOffset }, file); } catch { last = { ok: false, to: file, error: { reason: 'range' } }; render(); return; }
    last = null;
    setMsg('');
    const before = { mask: v.mask ?? null, files: card?.files ?? cardFiles, digest: card?.digest ?? cardHash };
    run = { exec: createPlanExecutor(plan), plan, to: file, before, busy: false, lastFrame: null, loop: null, mask: 0, waitTurns: 0 };
    run.loop = timers.setInterval(turn, LOOP_MS);
    render();
    turn();
  }

  /** A tap on file `file` (file page only): ask first when it is used, otherwise plan to it. */
  function tapFile(file) {
    if (!shouldRun() || view?.page !== 'file' || !idle() || asking !== null) return Promise.resolve();
    const used = usedFiles()[file];
    if (used === null) return Promise.resolve();
    if (used) { asking = file; setMsg(''); render(); return Promise.resolve(); }
    return startPlan(file);
  }
  function tapAction(id) {
    if (id === 'cancel') { asking = null; render(); return; }
    if (id === 'overwrite') {
      const file = asking;
      asking = null;
      if (file !== null) startPlan(file);
      render();
      return;
    }
    if (id === 'hide') {
      if (!view) return;
      peek = true;
      show(false);
      return;
    }
    if (!shouldRun() || !view || !idle() || asking !== null) return;
    if (id === 'card') {
      if (view.page !== 'card' || view.cardRow !== 0) return;
      setMsg('');
      pressFor(SAVE_SCREEN_ACTIONS.select.button);
      return;
    }
    if (id === 'back') {
      setMsg('');
      pressFor(SAVE_SCREEN_ACTIONS.back.button);
    }
  }

  function stop() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    release();
    view = null;
    peek = false;
    asking = null;
    flow = null;
    show(false);
  }
  function sync() {
    if (!shouldRun()) { stop(); return; }
    if (handle !== null) return;
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  buildSaveScreen(root);
  root.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button');
    if (!b || !root.contains(b) || b.disabled) return;
    if (b.dataset.file !== undefined) tapFile(Number(b.dataset.file));
    else if (b.dataset.action) tapAction(b.dataset.action);
  });
  labs.onChange((name) => { if (name === SAVE_FLAG) sync(); });
  show(false);
  return {
    tick,
    turn,
    tapFile,
    tapAction,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      sync();
    },
    setBackend(b) { backend = b; sync(); },
    /** Tests: read from `fake` instead of game memory and the card. Flag and gate still apply. */
    setSource(fake) { source = fake; sync(); },
    stop,
    get running() { return handle !== null; },
    get planning() { return run !== null; },
    get page() { return view?.page ?? null; },
    get asking() { return asking; },
    get last() { return last; },
  };
}
