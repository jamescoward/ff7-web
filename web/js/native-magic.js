// Native Magic screen (#352), behind the Labs flag `native-magic` (off by
// default). While the game's Magic screen is open (semantic magicScreen(): a
// confirmed menu mode and the Magic overlay), a native panel covers the
// picture: the spells of the member the screen was opened for (spell ids
// from magicSpells(member), the member's enabledMagic list; no names) and
// the party's HP/MP (partyStatus()).
//
// No page variable is read (#352 save-boot-42a), so, as the Equip panel does
// (#121), the panel tracks the page: the screen opens on the category page,
// the panel's own Circle and Cross move it (magicPageAfter, checked in Tier 2
// by save-boot-42e), and any input from another source makes it unknown:
// spell and member taps then stay off until the screen is reopened.
//
// Only spells Tier 2 has cast from this screen are offered
// (magicSpellOffered); the others are shown greyed out.
//
// A tap on a spell: on the category page with the category cursor on row 0,
// Circle opens the list; on the list page, magicSpellPlan runs from the
// game's spell cursor (row, offset and column all checked after every press;
// a mismatch stops it), then Circle picks the spell (the target page). On the
// target page, a tap on a party slot runs magicTargetPlan from the game's
// target cursor, then Circle casts; the panel reads the party's MP before and
// after and says "Cast" when some MP fell, or that no change was seen. Each
// page change waits MAGIC_PAGE_FRAMES game frames before the next step. Back
// presses Cross. Hide uncovers the picture until the Magic screen closes.
// Facts, buttons and plans come from semantic/; this file only draws, reads
// and presses. Input only: no game memory is written.
//
// Stop rules (as the other native panels): any executor stop releases
// everything and sends nothing more, Circle included. Taps are ignored while
// a plan or a press runs. Leaving the Magic screen, the flag or the gate
// cancels and releases.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { MAGIC_LIST_CATEGORY, MAGIC_OPEN_PAGE, MAGIC_PAGE_FRAMES, MAGIC_SCREEN_ACTIONS, MAGIC_TARGET_ROWS, magicPageAfter, magicSpellCursor, magicSpellEntries, magicSpellIndex, magicSpellLabel, magicSpellOffered, magicSpellPlan, magicTargetPlan } from './semantic/magic-screen.js';
import { createSemantic } from './semantic/layer.js';
import { createPlanExecutor } from './semantic/planner.js';
import { PAD } from './pad.js';
import { memberLabel } from './native-item.js';

export const MAGIC_FLAG = 'native-magic';
export const MAGIC_HZ = 4;
/** Plan loop period: about one game frame (60 Hz). */
export const LOOP_MS = 16;
export const PRESS_MS = 100;
/** Polls (at MAGIC_HZ) to wait for a cast to show in memory before saying no change was seen. */
export const CONFIRM_POLLS = 8;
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
  let source = null; // tests: { magicScreen(), magicSpells(member), partyStatus(slot), frame }
  let semantic = null;
  let handle = null;
  let busy = false;
  let view = null; // the last confirmed open magicScreen() value
  let page = null; // the tracked page ('category', 'list', 'target'), or null when unknown
  let waitUntil = null; // game frame before which a new page is not used (MAGIC_PAGE_FRAMES)
  let armed = false; // the opening press has been released, so later input counts
  let ours = 0; // the mask this screen holds in the mixer
  let entries = []; // magicSpellEntries() of the member's list
  let party = [null, null, null];
  let peek = false;
  let run = null; // { exec, loop, kind, ... } while a plan runs
  let pressing = null;
  let starting = false;
  let chosen = null; // { index, id } of the spell picked
  let pendingSpell = null; // list index to plan to once the list page settles
  let check = null; // { before: mp[], hpBefore, to, polls } while confirming a cast
  let last = null;

  const doc = root.ownerDocument;
  const canWatch = typeof mixer.onChange === 'function';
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
  const settled = () => waitUntil === null || (Number.isInteger(frameNow()) && frameNow() >= waitUntil);
  const idle = () => run === null && pressing === null && !starting && pendingSpell === null && settled();
  const setMsg = (text) => { const m = root.querySelector('.nmg-msg'); if (m) m.textContent = text; };

  function show(on) {
    root.hidden = !on;
    doc.documentElement.toggleAttribute('data-native-magic-on', on);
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
  /** Press `button` once; the tracked page moves as magicPageAfter says. */
  function pressFor(button, ctx) {
    const next = magicPageAfter(page, button, ctx);
    if (next !== page) waitUntil = Number.isInteger(frameNow()) ? frameNow() + MAGIC_PAGE_FRAMES : null;
    page = next;
    hold(PAD[button]);
    pressing = timers.setTimeout(() => { pressing = null; hold(0); render(); }, PRESS_MS);
    render();
  }
  /** Input from another source (after the opening press is released) makes the page unknown. */
  function onPad(mask) {
    if (!view || page === null) return;
    const others = mask & ~ours;
    if (!armed) { if (others === 0) armed = true; return; }
    if (others !== 0) {
      page = null;
      pendingSpell = null;
      setMsg('Pad used: reopen Magic to tap');
      render();
    }
  }
  function reset() {
    release();
    view = null;
    page = null;
    waitUntil = null;
    armed = false;
    peek = false;
    chosen = null;
    pendingSpell = null;
    check = null;
  }

  const cursorIndex = () => (page === 'list' && view ? magicSpellIndex({ row: view.spellRow, offset: view.spellOffset, column: view.spellColumn }) : null);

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
    const ready = idle();
    root.dataset.page = page ?? '';
    drawSpells();
    const cur = cursorIndex();
    const canPick = ready && (page === 'list' || (page === 'category' && view?.category === MAGIC_LIST_CATEGORY));
    for (const b of root.querySelectorAll('.nmg-spell')) {
      const index = Number(b.dataset.index);
      const e = entries.find((x) => x.index === index);
      b.textContent = e ? magicSpellLabel(e, names()) : '—';
      b.disabled = !(canPick && e && magicSpellOffered(e));
      b.toggleAttribute('data-cursor', cur !== null && index === cur);
      b.toggleAttribute('data-chosen', page === 'target' && chosen?.index === index);
    }
    for (const b of root.querySelectorAll('.nmg-member')) {
      const slot = Number(b.dataset.slot);
      b.textContent = memberLabel(slot, party[slot]);
      b.disabled = !(ready && page === 'target' && party[slot]);
      b.toggleAttribute('data-cursor', page === 'target' && view?.target === slot);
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

  function confirmCast() {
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
      if (!(s.confirmed === true && s.value.open === true)) {
        if (view || !root.hidden) { reset(); last = null; setMsg(''); show(false); }
        return;
      }
      if (!view) {
        // The screen opens on the category page (#348, #351 41a).
        page = MAGIC_OPEN_PAGE;
        waitUntil = null;
        armed = (mixer.mask & ~ours) === 0;
        last = null;
        setMsg('');
      }
      view = s.value;
      let ids;
      try { ids = Number.isInteger(view.member) ? await sem.magicSpells(view.member) : null; } catch { ids = null; }
      entries = ids?.confirmed === true ? magicSpellEntries(ids.value) : [];
      party = await readParty(sem);
      if (check) confirmCast();
      if (pendingSpell !== null && page === 'list' && settled() && run === null && pressing === null) {
        const index = pendingSpell;
        pendingSpell = null;
        startPlan('list', index);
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
    if (s?.confirmed !== true || s.value?.open !== true || page !== kind) return null;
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
    hold(out.mask);
    if (out.state === 'running') return;
    release();
    if (out.state !== 'done') {
      last = { ok: false, kind: r.kind, to: r.to, error: out.error };
      setMsg('Stopped: the cursor did not move as planned');
      return;
    }
    if (page !== r.kind) return; // other input while the plan ran
    if (r.kind === 'list') {
      chosen = entries.find((e) => e.index === r.to) ?? null;
      last = { ok: true, kind: 'list', to: r.to };
      setMsg('Choose the target');
      pressFor(MAGIC_SCREEN_ACTIONS.select.button, { filled: chosen !== null });
      return;
    }
    // Target: read the party's MP just before the cast, then press.
    const sem = reader();
    const before = sem ? await readParty(sem) : [null, null, null];
    if (!shouldRun() || page !== 'target') return;
    check = { before: before.map((m) => intOrNull(m?.mp)), hpBefore: intOrNull(before[r.to]?.hp), to: r.to, polls: 0 };
    last = { ok: true, kind: 'target', to: r.to };
    setMsg('Checking…');
    pressFor(MAGIC_SCREEN_ACTIONS.select.button);
  }

  async function startPlan(kind, to) {
    if (!shouldRun() || !view || page !== kind || !idle()) return;
    starting = true;
    const from = await cursorFor(kind);
    starting = false;
    if (!shouldRun() || !view || page !== kind || !idle()) return;
    if (from === null || (kind === 'list' && [from.row, from.offset, from.column].some((v) => v === null))) { last = { ok: false, kind, to, error: { reason: 'unread' } }; render(); return; }
    let plan;
    try { plan = kind === 'list' ? magicSpellPlan(from, to) : magicTargetPlan(from, to); } catch { last = { ok: false, kind, to, error: { reason: 'range' } }; render(); return; }
    last = null;
    check = null;
    run = { exec: createPlanExecutor(plan), plan, kind, to, busy: false, lastFrame: null, loop: null };
    run.loop = timers.setInterval(turn, LOOP_MS);
    render();
    turn();
  }

  /** A tap on the spell at list index `index`. */
  function tapSpell(index) {
    if (!entries.some((e) => e.index === index && magicSpellOffered(e)) || !shouldRun() || !view || !idle()) return Promise.resolve();
    if (page === 'category') {
      if (view.category !== MAGIC_LIST_CATEGORY) return Promise.resolve();
      pendingSpell = index;
      setMsg('');
      pressFor(MAGIC_SCREEN_ACTIONS.select.button, { category: view.category });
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
    if (!a || !shouldRun() || !view || run !== null || pressing !== null || starting) return;
    check = null;
    pendingSpell = null;
    setMsg('');
    pressFor(a.button);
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

  buildMagicScreen(root);
  root.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button');
    if (!b || !root.contains(b) || b.disabled) return;
    if (b.dataset.index !== undefined) tapSpell(Number(b.dataset.index));
    else if (b.dataset.slot !== undefined) tapMember(Number(b.dataset.slot));
    else if (b.dataset.action) tapAction(b.dataset.action);
  });
  if (canWatch) mixer.onChange(onPad);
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
    /** The tracked page ('category', 'list', 'target'), or null when closed or unknown. */
    get page() { return page; },
    get last() { return last; },
  };
}
