// Native Magic screen (#352), behind the Labs flag `native-magic` (off by
// default). While the game's Magic screen is open on a known page (semantic
// magicScreen(): a confirmed menu mode, the Magic overlay, page 'category',
// 'list' or 'target'), a native panel covers the picture: the spells of the
// member the screen is for (spell ids from magicSpells(); no names) and the
// party's HP/MP (partyStatus()).
//
// A tap on a spell: on the category page with the category cursor on the
// first row (the one #351 opened), Circle opens the list first; on the list
// page, magicSpellPlan runs from the game's spell cursor (row, offset and
// column all checked after every press; a mismatch stops it), then Circle
// picks the spell (the game moves to the target page). On the target page, a
// tap on a party slot runs magicTargetPlan from the game's target cursor,
// then Circle casts; the panel reads the party's MP before and after and says
// "Cast" when some MP fell, or that no change was seen. Back presses Cross.
// Hide uncovers the picture until the Magic screen closes. Facts, buttons and
// plans come from semantic/; this file only draws, reads and presses. Input
// only: no game memory is written.
//
// Stop rules (as the other native panels): any executor stop releases
// everything and sends nothing more, Circle included. Taps are ignored while
// a plan or a press runs. Leaving the Magic screen, the flag or the gate
// cancels and releases.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { MAGIC_SCREEN_ACTIONS, MAGIC_TARGET_ROWS, magicSpellCursor, magicSpellEntries, magicSpellLabel, magicSpellPlan, magicTargetPlan } from './semantic/magic-screen.js';
import { createSemantic } from './semantic/layer.js';
import { createPlanExecutor } from './semantic/planner.js';
import { PAD } from './pad.js';
import { memberLabel } from './native-item.js';

export const MAGIC_FLAG = 'native-magic';
export const MAGIC_HZ = 4;
/** Plan loop period: about one game frame (60 Hz). */
export const LOOP_MS = 16;
export const PRESS_MS = 100;
/** Polls (at MAGIC_HZ) to wait for a cast to show in memory, or for the list to open, before giving up. */
export const CONFIRM_POLLS = 8;
/** The category row the panel opens the list from (the only one #351 opened). */
export const MAGIC_CATEGORY_ROW = 0;
const SOURCE = 'native-magic';

/** Build the panel's fixed parts once: a header, the spell grid, three party rows, Back and Hide. */
export function buildMagicScreen(root) {
  const doc = root.ownerDocument;
  if (root.querySelector('.nmg-spells')) return;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const head = el('div', 'nmg-head');
  head.append(el('span', 'nmg-title', 'Magic'), el('span', 'nmg-msg'));
  const spells = el('div', 'nmg-spells');
  const party = el('div', 'nmg-party');
  for (let slot = 0; slot < MAGIC_TARGET_ROWS; slot++) {
    const b = el('button', 'btn nmg-member', '');
    b.type = 'button';
    b.dataset.slot = String(slot);
    party.append(b);
  }
  const nav = el('div', 'nmg-nav');
  const back = el('button', 'btn nmg-back', MAGIC_SCREEN_ACTIONS.back.label);
  back.type = 'button';
  back.dataset.action = 'back';
  const hide = el('button', 'btn nmg-hide', 'Hide');
  hide.type = 'button';
  hide.dataset.action = 'hide';
  nav.append(back, hide);
  root.append(head, spells, party, nav);
}

const intOrNull = (v) => (Number.isInteger(v) ? v : null);

export function createMagicScreen({ root, mixer, labs, timers = globalThis, hz = MAGIC_HZ, semanticFor = createSemantic, names = () => null }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { magicScreen(), magicSpells(), partyStatus(slot), frame }
  let semantic = null;
  let handle = null;
  let busy = false;
  let view = null; // the last confirmed magicScreen() value with a page
  let entries = []; // magicSpellEntries() of the last read
  let party = [null, null, null];
  let peek = false;
  let run = null; // { exec, loop, kind, ... } while a plan runs
  let pressing = null;
  let starting = false;
  let chosen = null; // { index, id } of the spell tapped
  let opening = null; // { index, polls } after Circle on the category, until the list shows
  let check = null; // { before: mp[], polls } while confirming a cast
  let last = null;

  const doc = root.ownerDocument;
  const flagOn = () => labs.isOn(MAGIC_FLAG);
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
  const idle = () => run === null && pressing === null && !starting;
  const setMsg = (text) => { const m = root.querySelector('.nmg-msg'); if (m) m.textContent = text; };

  function show(on) {
    root.hidden = !on;
    doc.documentElement.toggleAttribute('data-native-magic-on', on);
  }
  function release() {
    if (run) { timers.clearInterval(run.loop); run = null; }
    if (pressing !== null) timers.clearTimeout(pressing);
    pressing = null;
    mixer.set(SOURCE, 0);
  }
  function pressFor(button) {
    mixer.set(SOURCE, PAD[button]);
    pressing = timers.setTimeout(() => { pressing = null; mixer.set(SOURCE, 0); render(); }, PRESS_MS);
    render();
  }
  const cursorIndex = () => (view?.page === 'list' && [view.spellRow, view.spellOffset, view.spellColumn].every(Number.isInteger)
    ? (view.spellOffset + view.spellRow) * 3 + view.spellColumn : null);

  function drawSpells() {
    const box = root.querySelector('.nmg-spells');
    const have = [...box.querySelectorAll('.nmg-spell')];
    if (have.length !== entries.length || have.some((b, i) => Number(b.dataset.index) !== entries[i].index)) {
      box.replaceChildren(...entries.map((e) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'btn nmg-spell';
        b.dataset.index = String(e.index);
        return b;
      }));
    }
  }

  function render() {
    const page = view?.page ?? null;
    const ready = idle() && opening === null;
    root.dataset.page = page ?? '';
    drawSpells();
    const cur = cursorIndex();
    const canPick = ready && (page === 'list' || (page === 'category' && view.category === MAGIC_CATEGORY_ROW));
    for (const b of root.querySelectorAll('.nmg-spell')) {
      const index = Number(b.dataset.index);
      const e = entries.find((x) => x.index === index);
      b.textContent = e ? magicSpellLabel(e, names()) : '—';
      b.disabled = !(canPick && e);
      b.toggleAttribute('data-cursor', cur !== null && index === cur);
      b.toggleAttribute('data-chosen', page === 'target' && chosen?.index === index);
    }
    for (const b of root.querySelectorAll('.nmg-member')) {
      const slot = Number(b.dataset.slot);
      b.textContent = memberLabel(slot, party[slot]);
      b.disabled = !(ready && page === 'target' && party[slot]);
      b.toggleAttribute('data-cursor', page === 'target' && view.target === slot);
    }
  }

  async function readParty(sem) {
    const out = [];
    for (let slot = 0; slot < MAGIC_TARGET_ROWS; slot++) {
      let r;
      try { r = await sem.partyStatus(slot); } catch { r = null; }
      out.push(r?.value ?? null);
    }
    return out;
  }
  async function readScreen(sem) {
    let s;
    try { s = await sem?.magicScreen(); } catch { s = null; }
    return s;
  }

  async function confirmCast() {
    const c = check;
    c.polls += 1;
    const fell = party.some((m, i) => Number.isInteger(m?.mp) && Number.isInteger(c.before[i]) && m.mp < c.before[i]);
    if (fell) {
      check = null;
      last = { ok: true, cast: true, to: c.to };
      const hp = c.hpBefore !== null && Number.isInteger(party[c.to]?.hp) ? `, slot ${c.to + 1} HP ${c.hpBefore} → ${party[c.to].hp}` : '';
      setMsg(`Cast${hp}`);
    } else if (c.polls >= CONFIRM_POLLS) {
      check = null;
      last = { ok: false, cast: false, to: c.to, error: { reason: 'no change' } };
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
      const page = s.confirmed === true ? s.value.page : null;
      if (!page) {
        release();
        view = null;
        peek = false;
        chosen = null;
        opening = null;
        check = null;
        show(false);
        return;
      }
      view = s.value;
      let ids;
      try { ids = await sem.magicSpells(); } catch { ids = null; }
      if (ids?.confirmed === true) entries = magicSpellEntries(ids.value);
      party = await readParty(sem);
      if (check) await confirmCast();
      if (opening) {
        if (page === 'list') { const o = opening; opening = null; render(); startPlan('list', o.index); }
        else if (++opening.polls >= CONFIRM_POLLS) { opening = null; last = { ok: false, kind: 'open', error: { reason: 'list did not open' } }; setMsg('Stopped: the list did not open'); }
      }
      render();
      show(!peek);
    } finally {
      busy = false;
    }
  }

  /** Fresh cursor for a plan of `kind`: { row, offset, column } for the list, the party slot for the target, or null. */
  async function cursorFor(kind) {
    const s = await readScreen(reader());
    if (s?.confirmed !== true || s.value?.page !== kind) return null;
    if (kind === 'list') return { row: intOrNull(s.value.spellRow), offset: intOrNull(s.value.spellOffset), column: intOrNull(s.value.spellColumn) };
    return intOrNull(s.value.target);
  }

  async function turn() {
    const r = run;
    if (!r || r.busy) return;
    const frame = frameNow();
    if (frame === r.lastFrame) return;
    r.busy = true;
    const read = await cursorFor(r.kind);
    r.busy = false;
    if (run !== r) return;
    r.lastFrame = frame;
    const cursor = r.kind === 'list' ? magicSpellCursor(r.plan, read) : read;
    const out = r.exec.step(frame, cursor);
    mixer.set(SOURCE, out.mask);
    if (out.state === 'running') return;
    release();
    if (out.state !== 'done') {
      last = { ok: false, kind: r.kind, to: r.to, error: out.error };
      setMsg('Stopped: the cursor did not move as planned');
      return;
    }
    if (r.kind === 'list') {
      chosen = entries.find((e) => e.index === r.to) ?? { index: r.to, id: null };
      last = { ok: true, kind: 'list', to: r.to };
      setMsg('Choose the target');
      pressFor(MAGIC_SCREEN_ACTIONS.select.button);
      return;
    }
    // Target: read the party's MP just before the cast, then press.
    const sem = reader();
    const before = sem ? await readParty(sem) : [null, null, null];
    if (!shouldRun() || view?.page !== 'target') return;
    check = { before: before.map((m) => intOrNull(m?.mp)), hpBefore: intOrNull(before[r.to]?.hp), to: r.to, polls: 0 };
    last = { ok: true, kind: 'target', to: r.to };
    setMsg('Checking…');
    pressFor(MAGIC_SCREEN_ACTIONS.select.button);
  }

  async function startPlan(kind, to) {
    if (!shouldRun() || !view || view.page !== kind || !idle()) return;
    starting = true;
    const from = await cursorFor(kind);
    starting = false;
    if (!shouldRun() || !view || view.page !== kind || !idle()) return;
    if (from === null || (kind === 'list' && [from.row, from.offset, from.column].some((v) => v === null))) { last = { ok: false, kind, to, error: { reason: 'unread' } }; return; }
    let plan;
    try { plan = kind === 'list' ? magicSpellPlan(from, to) : magicTargetPlan(from, to); } catch { last = { ok: false, kind, to, error: { reason: 'range' } }; return; }
    last = null;
    check = null;
    run = { exec: createPlanExecutor(plan), plan, kind, to, busy: false, lastFrame: null, loop: null };
    run.loop = timers.setInterval(turn, LOOP_MS);
    render();
    turn();
  }

  /** A tap on the spell at list index `index`. */
  function tapSpell(index) {
    if (!entries.some((e) => e.index === index) || !shouldRun() || !view || !idle() || opening) return Promise.resolve();
    if (view.page === 'category') {
      if (view.category !== MAGIC_CATEGORY_ROW) return Promise.resolve();
      opening = { index, polls: 0 };
      setMsg('');
      pressFor(MAGIC_SCREEN_ACTIONS.select.button);
      return Promise.resolve();
    }
    return startPlan('list', index);
  }
  /** A tap on party slot `slot` (target page only). */
  function tapMember(slot) {
    if (!party[slot]) return Promise.resolve();
    return startPlan('target', slot);
  }
  function tapAction(id) {
    if (id === 'hide') {
      if (!view) return;
      peek = true;
      show(false);
      return;
    }
    const a = MAGIC_SCREEN_ACTIONS[id];
    if (!a || !shouldRun() || !view || !idle()) return;
    check = null;
    opening = null;
    setMsg('');
    pressFor(a.button);
  }

  function stop() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    release();
    view = null;
    peek = false;
    chosen = null;
    opening = null;
    check = null;
    show(false);
  }
  function sync() {
    if (!shouldRun()) { stop(); return; }
    if (handle !== null) return;
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  buildMagicScreen(root);
  root.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button');
    if (!b || !root.contains(b) || b.disabled) return;
    if (b.dataset.index !== undefined) tapSpell(Number(b.dataset.index));
    else if (b.dataset.slot !== undefined) tapMember(Number(b.dataset.slot));
    else if (b.dataset.action) tapAction(b.dataset.action);
  });
  labs.onChange((name) => { if (name === MAGIC_FLAG) sync(); });
  show(false);
  return {
    tick,
    turn,
    tapSpell,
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
    get page() { return view?.page ?? null; },
    get last() { return last; },
  };
}
