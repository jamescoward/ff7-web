// Battle status in the command panel (#392), behind the Labs flag
// `battle-status-panel` (off by default; it needs `battle-panel`, as
// `battle-crop` does). In a confirmed battle the party's status sits at the top
// of the battle command panel (#116) instead of a separate strip (#133):
//   - the acting member (the panel's open menu, list or target selection) gets
//     a header line: label, HP and MP as current/max numbers, an ATB bar (no
//     number) and a thin limit bar, marked full when ready;
//   - every other member gets one compact line: label, HP and MP numbers, the
//     ATB bar and the limit bar (MP on compact lines: agent default);
//   - between menus every member gets a compact line, and the panel stays up
//     showing only these lines (battlePanel.setHold).
// While the flag is on, the `battle-hud` strip is not shown (CSS, through
// <html data-battle-status-on>); the strip's own module and output are
// unchanged. Values come from partyStatus(slot) through
// semantic/party-gauges.js battleStatusLines(): a value that is not confirmed
// is left out, not guessed. Labels are "Slot 1/2/3"; with `game-names` on,
// the character's name, read and decoded on the device (#391 part 2).
// Read-only: it never takes a touch and sends nothing.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { createSemantic } from './semantic/layer.js';
import { battleStatusLines } from './semantic/party-gauges.js';
import { partyLabels } from './game-names.js';

export const BATTLE_STATUS_FLAG = 'battle-status-panel';
export const NEEDS_FLAG = 'battle-panel';
export const STATUS_HZ = 4;
const SLOTS = [0, 1, 2];

const pct = (f) => `${Math.round(f * 100)}%`;
export const slotLabel = (slot) => `Slot ${slot + 1}`;

/** UI policy over a mode() result: status lines only in a confirmed battle. */
export const statusForMode = (sample) => sample?.value?.mode === 'battle' && sample.confirmed === true;

/** The acting slot for a battle panel view ({ view, actor }), or null. */
export const actingSlot = (v) => (v && v.view !== 'hidden' && Number.isInteger(v.actor) ? v.actor : null);

function line(doc, cls) {
  const el = doc.createElement('div');
  el.className = cls;
  el.setAttribute('role', 'group');
  const label = doc.createElement('span');
  label.className = 'bps-label';
  el.append(label);
  for (const key of ['hp', 'mp']) {
    const n = doc.createElement('span');
    n.className = 'bps-num';
    n.dataset.key = key;
    const k = doc.createElement('span');
    k.className = 'bps-key';
    k.textContent = key.toUpperCase();
    const v = doc.createElement('span');
    v.className = 'bps-val';
    n.append(k, ' ', v);
    el.append(n);
  }
  const bars = doc.createElement('span');
  bars.className = 'bps-bars';
  for (const key of ['atb', 'limit']) {
    const bar = doc.createElement('span');
    bar.className = 'bps-bar';
    bar.dataset.key = key;
    const fill = doc.createElement('span');
    fill.className = 'bps-fill';
    bar.append(fill);
    bars.append(bar);
  }
  el.append(bars);
  return el;
}

function fill(el, l, label) {
  el.hidden = !l;
  if (!l) return;
  el.dataset.slot = String(l.slot);
  el.querySelector('.bps-label').textContent = label(l.slot);
  const parts = [label(l.slot)];
  for (const key of ['hp', 'mp']) {
    const n = el.querySelector(`.bps-num[data-key="${key}"]`);
    n.hidden = !l[key];
    n.querySelector('.bps-val').textContent = l[key] ? l[key].text : '';
    if (l[key]) parts.push(`${key.toUpperCase()} ${l[key].text}`);
  }
  for (const key of ['atb', 'limit']) {
    const bar = el.querySelector(`.bps-bar[data-key="${key}"]`);
    const g = l[key];
    bar.hidden = !g;
    bar.querySelector('.bps-fill').style.width = g ? pct(g.fraction) : '0%';
    bar.toggleAttribute('data-full', Boolean(g?.full));
    if (g?.full) parts.push(key === 'atb' ? 'ATB ready' : 'Limit ready');
  }
  el.setAttribute('aria-label', parts.join(', '));
}

/** Build the status block once, as the panel's first child. */
export function buildStatus(panelRoot) {
  let root = panelRoot.querySelector('.bp-status');
  if (root) return root;
  const doc = panelRoot.ownerDocument;
  root = doc.createElement('div');
  root.className = 'bp-status';
  root.setAttribute('aria-label', 'Party status');
  root.hidden = true;
  root.append(line(doc, 'bps-line bps-header'));
  for (let i = 0; i < SLOTS.length; i++) root.append(line(doc, 'bps-line bps-compact'));
  panelRoot.prepend(root);
  return root;
}

/** Draw `lines` (battleStatusLines) into the status block. */
export function renderStatus(root, { header, lines }, label = slotLabel) {
  fill(root.querySelector('.bps-header'), header, label);
  const compact = [...root.querySelectorAll('.bps-compact')];
  compact.forEach((el, i) => fill(el, lines[i] ?? null, label));
  root.hidden = !header && lines.length === 0;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.panelRoot   the battle command panel's root
 * @param {object} o.panel            the battle panel (view, setHold)
 * @param {object} o.labs             labs.js
 * @param {() => boolean} [o.namesOn] #391: show character names (game-names)
 */
export function createBattleStatusPanel({ panelRoot, panel, labs, timers = globalThis, hz = STATUS_HZ, semanticFor = createSemantic, label = slotLabel, namesOn = () => false }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { mode(), partyStatus(slot) }
  let semantic = null;
  let handle = null;
  let busy = false;
  let root = null; // the status block, only while the flags are on (flag off: the panel is as before)
  const html = panelRoot.ownerDocument.documentElement;

  const flagOn = () => labs.isOn(BATTLE_STATUS_FLAG) && labs.isOn(NEEDS_FLAG);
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
  const hide = () => {
    if (root) root.hidden = true;
    panelRoot.toggleAttribute('data-status', false);
    panelRoot.toggleAttribute('data-status-header', false);
    panel.setHold(false);
  };

  async function tick() {
    if (busy || handle === null) return;
    busy = true;
    try {
      const sem = reader();
      if (!sem) return;
      let mode;
      try { mode = await sem.mode(); } catch { mode = null; }
      if (handle === null || !shouldRun()) return;
      if (!mode?.value) return; // a failed read says nothing: keep what is shown
      if (!statusForMode(mode)) { hide(); return; }
      const results = [];
      for (const slot of SLOTS) {
        try { results.push(await sem.partyStatus(slot)); } catch { results.push(null); }
      }
      if (handle === null || !shouldRun() || !root) return;
      const lines = battleStatusLines(results, actingSlot(panel.view));
      const on = namesOn() && (lines.header !== null || lines.lines.length > 0);
      const names = await partyLabels(sem, on, label, SLOTS);
      if (handle === null || !shouldRun() || !root) return;
      renderStatus(root, lines, (slot) => names[slot] ?? label(slot));
      panelRoot.toggleAttribute('data-status', !root.hidden);
      panelRoot.toggleAttribute('data-status-header', Boolean(lines.header));
      panel.setHold(!root.hidden);
    } finally {
      busy = false;
    }
  }

  function stop() {
    if (handle !== null) timers.clearInterval(handle);
    handle = null;
    hide();
  }
  function sync() {
    html.toggleAttribute('data-battle-status-on', flagOn());
    if (flagOn()) root ??= buildStatus(panelRoot);
    else if (root) { stop(); root.remove(); root = null; }
    if (!shouldRun()) { stop(); return; }
    if (handle !== null) return;
    semantic?.clearMovieWindow?.();
    handle = timers.setInterval(tick, Math.round(1000 / hz));
    tick();
  }

  labs.onChange((name) => { if (name === BATTLE_STATUS_FLAG || name === NEEDS_FLAG) sync(); });
  sync();
  return {
    tick,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      sync();
    },
    setBackend(b) { backend = b; sync(); },
    /** Tests: read from `fake` ({ mode(), partyStatus(slot), partyName(slot)? }) instead of game memory. Flags and gate still apply. */
    setSource(fake) { source = fake; sync(); },
    stop,
    get running() { return handle !== null; },
  };
}
