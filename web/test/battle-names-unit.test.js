// Unit (no browser): #391 part 2, names in battle under `game-names`.
// partyLabels() (web/js/game-names.js) and the battle panel's command labels,
// with fake sources and author-made names only (no game text). Flag off: no
// name is read and the labels are the generic ones.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createBattlePanel, BATTLE_PANEL_FLAG, renderCommandLabels } from '../js/battle-panel.js';
import { partyLabels } from '../js/game-names.js';
import { createInputMixer } from '../js/pad.js';

const enc = (s) => Uint8Array.from([...[...s].map((c) => c.charCodeAt(0) - 0x20), 0xff]);
const fallback = (slot) => `Slot ${slot + 1}`;
const TABLES = { command: Object.assign(Array(32).fill(''), { 1: 'Poke', 2: 'Spark', 4: 'Snack' }) };

describe('partyLabels (#391 part 2)', () => {
  const sem = (names) => ({
    reads: 0,
    async partyName(slot) {
      this.reads++;
      const n = names[slot];
      if (n instanceof Error) throw n;
      return n === null ? { value: null, confirmed: true, reason: 'empty slot' } : { value: enc(n), confirmed: true };
    },
  });
  test('off: nothing is read, every label is the fallback', async () => {
    const s = sem(['Nib', 'Quillon', 'Ash']);
    assert.deepEqual(await partyLabels(s, false, fallback), ['Slot 1', 'Slot 2', 'Slot 3']);
    assert.equal(s.reads, 0);
  });
  test('on: decoded names; an empty slot, a failed read or no reader keeps the fallback', async () => {
    const s = sem(['Nib', null, new Error('read failed')]);
    assert.deepEqual(await partyLabels(s, true, fallback), ['Nib', 'Slot 2', 'Slot 3']);
    assert.equal(s.reads, 3);
    assert.deepEqual(await partyLabels({}, true, fallback), ['Slot 1', 'Slot 2', 'Slot 3']);
    assert.deepEqual(await partyLabels(null, true, fallback), ['Slot 1', 'Slot 2', 'Slot 3']);
  });
});

function fakeRoot() {
  const rowButtons = [0, 1, 2, 3].map((row) => ({ disabled: false, dataset: { row: String(row) }, textContent: `Command ${row + 1}`, writes: 0 }));
  for (const b of rowButtons) {
    let t = b.textContent;
    Object.defineProperty(b, 'textContent', { get: () => t, set: (v) => { t = v; b.writes++; } });
  }
  const doc = {
    documentElement: { toggleAttribute() {} },
    createElement() { return { dataset: {}, append() {}, className: '' }; },
  };
  return {
    hidden: true, dataset: {}, ownerDocument: doc, rowButtons,
    querySelector: () => true,
    querySelectorAll: () => rowButtons,
    addEventListener() {},
    contains: () => true,
  };
}

async function setup({ tables = TABLES, cells = [1, 2, null, 4], confirmed = true } = {}) {
  const timers = { setInterval: () => ({}), clearInterval() {}, setTimeout: () => ({}), clearTimeout() {} };
  const labs = { isOn: (n) => n === BATTLE_PANEL_FLAG, onChange() {} };
  const root = fakeRoot();
  const state = { tables, cells, confirmed, commandReads: 0, actor: 0 };
  const sim = {
    frame: 100,
    async battleInput() { return { value: { actor: state.actor, row: 0, targeting: null }, confirmed: true }; },
    async battleCommands(slot) {
      state.commandReads++;
      state.slot = slot;
      return { value: [...state.cells, ...Array(16 - state.cells.length).fill(null)], confirmed: state.confirmed };
    },
  };
  const panel = createBattlePanel({ root, mixer: createInputMixer(() => {}), labs, timers, names: () => state.tables });
  panel.setSource(sim);
  panel.setGate({ active: true });
  await new Promise((r) => setImmediate(r));
  const labels = () => root.rowButtons.map((b) => b.textContent);
  return { panel, root, state, labels };
}

describe('battle panel command labels (#391 part 2)', () => {
  test('tables and a confirmed read: each row shows its command name', async () => {
    const s = await setup();
    await s.panel.tick();
    assert.deepEqual(s.labels(), ['Poke', 'Spark', 'Command 3', 'Snack']);
    assert.equal(s.state.slot, 0);
  });
  test('a row with no command is marked empty, and follows the acting slot (#403)', async () => {
    const s = await setup();
    const empty = () => s.root.rowButtons.map((b) => b.dataset.empty !== undefined);
    await s.panel.tick();
    assert.deepEqual(empty(), [false, false, true, false]);
    s.state.cells = [1, null, 3, 4];
    await s.panel.tick();
    assert.deepEqual(empty(), [false, true, false, false]);
    s.state.confirmed = false;
    await s.panel.tick();
    assert.deepEqual(empty(), [false, false, false, false]);
  });
  test('names follow the acting slot', async () => {
    const s = await setup();
    s.state.actor = 2;
    s.state.cells = [1, null, null, 4];
    await s.panel.tick();
    assert.equal(s.state.slot, 2);
    assert.deepEqual(s.labels(), ['Poke', 'Command 2', 'Command 3', 'Snack']);
  });
  test('no tables (flag off or not read): no command read, the rows are never touched', async () => {
    const s = await setup({ tables: null });
    await s.panel.tick();
    await s.panel.tick();
    assert.equal(s.state.commandReads, 0);
    assert.deepEqual(s.labels(), ['Command 1', 'Command 2', 'Command 3', 'Command 4']);
    assert.deepEqual(s.root.rowButtons.map((b) => b.writes), [0, 0, 0, 0]);
  });
  test('an unconfirmed read keeps "Command N"; names going away puts it back', async () => {
    const s = await setup({ confirmed: false });
    await s.panel.tick();
    assert.deepEqual(s.labels(), ['Command 1', 'Command 2', 'Command 3', 'Command 4']);
    s.state.confirmed = true;
    await s.panel.tick();
    assert.deepEqual(s.labels(), ['Poke', 'Spark', 'Command 3', 'Snack']);
    s.state.tables = null;
    await s.panel.tick();
    assert.deepEqual(s.labels(), ['Command 1', 'Command 2', 'Command 3', 'Command 4']);
    const reads = s.state.commandReads;
    await s.panel.tick();
    assert.equal(s.state.commandReads, reads, 'once restored, no more reads');
  });
  test('renderCommandLabels writes only the labels that changed', () => {
    const root = fakeRoot();
    renderCommandLabels(root, ['Command 1', 'Poke', 'Command 3', 'Command 4']);
    assert.deepEqual(root.rowButtons.map((b) => b.writes), [0, 1, 0, 0]);
  });
});
