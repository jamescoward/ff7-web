// Native Status screen (#354), behind the Labs flag `native-status` (off by
// default). While the game's Status screen is open (semantic statusScreen():
// a confirmed menu mode and the Status overlay, #353), a read-only native
// panel covers the picture with the values of the member the screen is on
// (statusMember, read back): HP and MP with maxima and the limit bar
// (partyStatus), equipment and materia (equipment). Only confirmed values are
// shown; an unconfirmed or failed read is left out (statusPanelLines). Names
// appear only with the `game-names` flag (tables built on the device).
//
// Prev and Next press L1 and R1, the only presses #353 confirmed on this
// screen; the panel does not predict the member, it shows the one read back.
// Hide uncovers the picture until the Status screen closes. Facts and
// buttons come from semantic/; this file only draws, reads and presses.
// Input only: no game memory is written. Leaving the screen, the flag or the
// gate releases everything.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { createSemantic } from './semantic/layer.js';
import { STATUS_SCREEN_ACTIONS, statusMemberTitle, statusPanelLines } from './semantic/status-screen.js';
import { PAD } from './pad.js';

export const STATUS_FLAG = 'native-status';
export const STATUS_HZ = 4;
export const PRESS_MS = 100;
/** Released time after a press before the next one, so the game sees the release (a held button is not a new press). */
export const GAP_MS = 100;
const SOURCE = 'native-status';

/** Build the panel's fixed parts once: a header, the value list, then Prev, Next and Hide. */
export function buildStatusScreen(root) {
  const doc = root.ownerDocument;
  if (root.querySelector('.nst-lines')) return;
  const el = (tag, cls, text) => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const head = el('div', 'nst-head');
  head.append(el('span', 'nst-title', 'Status'));
  const lines = el('dl', 'nst-lines');
  const nav = el('div', 'nst-nav');
  for (const a of [STATUS_SCREEN_ACTIONS.prev, STATUS_SCREEN_ACTIONS.next]) {
    const b = el('button', `btn nst-${a.id}`, a.label);
    b.type = 'button';
    b.dataset.action = a.id;
    nav.append(b);
  }
  const hide = el('button', 'btn nst-hide', 'Hide');
  hide.type = 'button';
  hide.dataset.action = 'hide';
  nav.append(hide);
  root.append(head, lines, nav);
}

export function createStatusScreen({ root, mixer, labs, timers = globalThis, hz = STATUS_HZ, semanticFor = createSemantic, names = () => null }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { statusScreen(), party(), partyStatus(slot), equipment(slot) }
  let semantic = null;
  let handle = null;
  let busy = false;
  let view = null; // the last confirmed open statusScreen() value
  let lines = [];
  let character = null;
  let peek = false;
  let pressing = null;
  let pressed = 0; // presses sent this session (tests)

  const doc = root.ownerDocument;
  const flagOn = () => labs.isOn(STATUS_FLAG);
  const reader = () => {
    if (source) return source;
    if (!gateActive || !backend) return null;
    semantic ??= semanticFor({
      backend: { readMem: (a, l) => backend.readMem(a, l), get frame() { return backend.frame; } },
      exeSha1: ADDRESS_TABLE.exe,
    });
    return semantic;
  };
  const shouldRun = () => flagOn() && gateActive && (source !== null || backend !== null);

  function show(on) {
    root.hidden = !on;
    doc.documentElement.toggleAttribute('data-native-status-on', on);
  }
  function release() {
    if (pressing !== null) timers.clearTimeout(pressing);
    pressing = null;
    mixer.set(SOURCE, 0);
  }
  function reset() {
    release();
    view = null;
    lines = [];
    character = null;
    peek = false;
  }

  function render() {
    const member = view?.member ?? null;
    root.dataset.member = member === null ? '' : String(member);
    root.querySelector('.nst-title').textContent = statusMemberTitle(member, character);
    const box = root.querySelector('.nst-lines');
    box.replaceChildren(...lines.flatMap((l) => {
      const dt = doc.createElement('dt');
      dt.textContent = l.label;
      dt.dataset.key = l.key;
      const dd = doc.createElement('dd');
      dd.textContent = l.text;
      dd.dataset.key = l.key;
      return [dt, dd];
    }));
    const can = view !== null && pressing === null;
    for (const b of root.querySelectorAll('.nst-nav [data-action]')) {
      if (b.dataset.action !== 'hide') b.disabled = !can;
    }
  }

  const value = async (f) => {
    // Only a confirmed read counts; an unconfirmed or failed one is left out.
    try { const r = await f(); return r?.confirmed === true ? (r.value ?? null) : null; } catch { return null; }
  };

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem) return;
      let s;
      try { s = await sem.statusScreen(); } catch { s = null; }
      if (handle === null || !shouldRun()) return;
      if (!s || s.value === null || s.value === undefined) return; // a failed read changes nothing
      if (!(s.confirmed === true && s.value.open === true)) {
        if (view || !root.hidden) { reset(); show(false); }
        return;
      }
      view = s.value;
      const member = Number.isInteger(view.member) ? view.member : null;
      if (member === null) {
        lines = [];
        character = null;
      } else {
        const ids = await value(() => sem.party());
        character = Array.isArray(ids) && Number.isInteger(ids[member]) ? ids[member] : null;
        const status = await value(() => sem.partyStatus(member));
        const equip = await value(() => sem.equipment(member));
        lines = statusPanelLines(status, equip, names());
      }
      if (handle === null || !shouldRun()) return;
      render();
      show(!peek);
    } finally {
      busy = false;
    }
  }

  function tapAction(id) {
    if (id === 'hide') {
      if (!view) return;
      peek = true;
      show(false);
      return;
    }
    const a = STATUS_SCREEN_ACTIONS[id];
    if (!a || !shouldRun() || !view || pressing !== null) return;
    pressed += 1;
    mixer.set(SOURCE, PAD[a.button]);
    pressing = timers.setTimeout(() => {
      mixer.set(SOURCE, 0);
      tick();
      pressing = timers.setTimeout(() => { pressing = null; render(); }, GAP_MS);
    }, PRESS_MS);
    render();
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

  buildStatusScreen(root);
  root.addEventListener('click', (e) => {
    const b = e.target?.closest?.('button');
    if (!b || !root.contains(b) || b.disabled) return;
    if (b.dataset.action) tapAction(b.dataset.action);
  });
  labs.onChange((name) => { if (name === STATUS_FLAG) sync(); });
  show(false);
  return {
    tick,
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
    /** The member shown (party slot), or null when closed or unread. */
    get member() { return view?.member ?? null; },
    get pressed() { return pressed; },
  };
}
