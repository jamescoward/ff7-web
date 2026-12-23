// Drag-to-run guard (#403). A long drag holds Cross to run, but in the menus and
// in battle Cross is cancel, so a drag there backed out of the screen. While
// drag-to-walk is shown and the hash gate is open, this polls mode() and stops
// the drag from holding Cross in a confirmed menu or battle; directions still
// work. It is not behind a flag: it only ever removes a press. Which modes
// allow running is semantic/controls.js dragMayRun. Reads only.
// The world map's menu keeps gameState at world (#226), so it is not covered.
// Original project code, GPL-2.0-or-later.

import { ADDRESS_TABLE } from './semantic/addresses.js';
import { dragMayRun } from './semantic/controls.js';
import { createSemantic } from './semantic/layer.js';

export const RUN_HZ = 4;

export function createDragRun({ controls, timers = globalThis, hz = RUN_HZ, semanticFor = createSemantic }) {
  let gateActive = false;
  let backend = null;
  let source = null; // tests: { mode() }
  let semantic = null;
  let handle = null;
  let busy = false;

  const reader = () => {
    if (source) return source;
    if (!backend) return null;
    semantic ??= semanticFor({
      backend: { readMem: (a, l) => backend.readMem(a, l), get frame() { return backend.frame; } },
      exeSha1: ADDRESS_TABLE.exe,
    });
    return semantic;
  };

  async function tick() {
    if (busy || handle === null || controls.mode !== 'field') return;
    busy = true;
    try {
      let sample;
      try { sample = await reader()?.mode(); } catch { sample = null; }
      if (handle === null || !sample?.value) return; // a failed read says nothing
      controls.setRun(dragMayRun(sample));
    } finally {
      busy = false;
    }
  }
  function sync() {
    const on = gateActive && (source !== null || backend !== null);
    if (on && handle === null) {
      handle = timers.setInterval(tick, Math.round(1000 / hz));
      tick();
    } else if (!on && handle !== null) {
      timers.clearInterval(handle);
      handle = null;
      controls.setRun(true);
    }
  }
  return {
    tick,
    setGate(gate) {
      gateActive = Boolean(gate?.active);
      if (!gateActive) semantic = null;
      sync();
    },
    setBackend(b) { backend = b; sync(); },
    /** Tests: read modes from `fake`. The gate still applies. */
    setSource(fake) { source = fake; sync(); },
    get running() { return handle !== null; },
  };
}
