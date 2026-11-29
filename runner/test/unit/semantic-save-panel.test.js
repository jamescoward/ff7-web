// Unit: what the native Save panel (#257 part 2, Labs flag `native-save`)
// reads: the saveScreen() reader, saveFileCursor, cardSaveFiles and
// saveOutcome. Synthetic memory and synthetic card images only.
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE, EXE_USA_SHA1, MENU_OVERLAY_SAVE } from '../../../semantic/addresses.js';
import { SAVE_SCREEN_ACTIONS } from '../../../semantic/controls.js';
import { createSemantic } from '../../../semantic/layer.js';
import { SAVE_FILE_NAME_PREFIX, SAVE_PAGES, cardSaveFiles, saveFileCursor, saveFilePlan, saveOutcome } from '../../../semantic/save-screen.js';

const at = (name) => ADDRESS_TABLE.entries.find((e) => e.name === name).address & 0x1fffff;
const GAME_STATE = at('gameState');
const OVERLAY = at('menuOverlay');
const STATE = at('saveScreenState');
const CARD_ROW = at('saveCardRow');
const FILE_ROW = at('saveFileRow');
const FILE_OFF = at('saveFileOffset');
const SCROLL = at('saveFileScrolling');
const YES_ROW = at('saveConfirmRow');
const MASK = at('saveSlotMask');

function setup({ gameState = 3, overlay = MENU_OVERLAY_SAVE, state = 1, cardRow = 0, row = 1, offset = 2, scrolling = 0, yes = 0, mask = 3 } = {}) {
  const bytes = new Uint8Array(0x200000);
  const v = new DataView(bytes.buffer);
  v.setInt16(GAME_STATE, gameState, true);
  v.setUint32(OVERLAY, overlay, true);
  v.setInt32(STATE, state, true);
  bytes[CARD_ROW] = cardRow;
  bytes[FILE_ROW] = row;
  v.setUint16(FILE_OFF, offset, true);
  v.setInt16(SCROLL, scrolling, true);
  bytes[YES_ROW] = yes;
  v.setUint16(MASK, mask, true);
  const reads = [];
  const backend = { readMem: (a, l) => { reads.push(a & 0x1fffff); return bytes.subarray(a & 0x1fffff, (a & 0x1fffff) + l); } };
  return { s: createSemantic({ backend, exeSha1: EXE_USA_SHA1 }), reads };
}
const NONE = { page: null, state: null, cardRow: null, fileRow: null, fileOffset: null, scrolling: null, confirmRow: null, mask: null };

describe('saveScreen reader', () => {
  test('every entry it reads is confirmed in the shipped table', () => {
    for (const n of ['gameState', 'menuOverlay', 'saveScreenState', 'saveCardRow', 'saveFileRow', 'saveFileOffset', 'saveFileScrolling', 'saveConfirmRow', 'saveSlotMask']) {
      assert.equal(ADDRESS_TABLE.entries.find((e) => e.name === n).status, 'confirmed', n);
    }
    assert.equal(MENU_OVERLAY_SAVE, 10);
  });

  test('file page on the world map: cursors, scroll flag and mask; the card and Yes/No rows are not read', async () => {
    const { s, reads } = setup();
    const r = await s.saveScreen();
    assert.deepEqual(r, { value: { ...NONE, page: 'file', state: 1, fileRow: 1, fileOffset: 2, scrolling: 0, mask: 3 }, confirmed: true });
    assert.ok(!reads.includes(CARD_ROW));
    assert.ok(!reads.includes(YES_ROW));
  });

  test('field menu (gameState 5) is accepted too', async () => {
    const r = await setup({ gameState: 5 }).s.saveScreen();
    assert.equal(r.value.page, 'file');
  });

  test('card page: the card row', async () => {
    const r = await setup({ state: 0, cardRow: 0 }).s.saveScreen();
    assert.deepEqual(r.value, { ...NONE, page: 'card', state: 0, cardRow: 0, mask: 3 });
  });

  test('confirm page: the file cursors and the Yes/No row', async () => {
    const r = await setup({ state: 7, yes: 1 }).s.saveScreen();
    assert.equal(r.value.page, 'confirm');
    assert.equal(r.value.confirmRow, 1);
    assert.equal(r.value.fileRow, 1);
  });

  test('reading and saving states are pages with no cursors', async () => {
    for (const [state, page] of [[2, 'checking'], [3, 'checking'], [4, 'saving']]) {
      const r = await setup({ state }).s.saveScreen();
      assert.deepEqual(r.value, { ...NONE, page, state, mask: 3 }, `state ${state}`);
    }
  });

  test('out-of-range file cursors read as null', async () => {
    const r = await setup({ row: 3, offset: 0 }).s.saveScreen();
    assert.equal(r.value.fileRow, null);
    assert.equal(r.value.fileOffset, null);
    const r2 = await setup({ row: 0, offset: 13 }).s.saveScreen();
    assert.equal(r2.value.fileOffset, null);
  });

  test('not world or menu: nothing, and only gameState is read', async () => {
    const { s, reads } = setup({ gameState: 1 });
    const r = await s.saveScreen();
    assert.deepEqual(r.value, NONE);
    assert.deepEqual(reads, [GAME_STATE]);
  });

  test('another overlay: nothing, and no Save overlay variable is read', async () => {
    const { s, reads } = setup({ overlay: 1 });
    const r = await s.saveScreen();
    assert.deepEqual(r, { value: NONE, confirmed: true, reason: 'not the Save screen' });
    assert.ok(!reads.includes(STATE));
  });

  test('an unknown state is no page', async () => {
    const r = await setup({ state: 99 }).s.saveScreen();
    assert.equal(r.value.page, null);
    assert.equal(r.value.state, 99);
  });

  test('pages map every source state', () => {
    assert.deepEqual(Object.values(SAVE_PAGES).sort(), ['card', 'checking', 'checking', 'confirm', 'file', 'format', 'saving']);
    assert.equal(SAVE_SCREEN_ACTIONS.select.button, 'circle');
    assert.equal(SAVE_SCREEN_ACTIONS.back.button, 'cross');
  });
});

describe('saveFileCursor', () => {
  const plan = saveFilePlan({ row: 0, offset: 0 }, 4); // rows 1, 2, then scrolls to offsets 1, 2
  test('the planned pairs read as their file index', () => {
    assert.equal(saveFileCursor(plan, { row: 0, offset: 0 }), 0);
    assert.equal(saveFileCursor(plan, { row: 2, offset: 0 }), 2);
    assert.equal(saveFileCursor(plan, { row: 2, offset: 1 }), 3);
    assert.equal(saveFileCursor(plan, { row: 2, offset: 2 }), 4);
  });
  test('a planned index with the wrong pair reads -1 (the executor stops)', () => {
    assert.equal(saveFileCursor(plan, { row: 1, offset: 2 }), -1); // index 3 by row, planned as row 2 offset 1
    assert.equal(saveFileCursor(plan, { row: 0, offset: 4 }), -1);
  });
  test('unread or out of range reads null; an unplanned index reads as itself', () => {
    assert.equal(saveFileCursor(plan, null), null);
    assert.equal(saveFileCursor(plan, { row: null, offset: 0 }), null);
    assert.equal(saveFileCursor(plan, { row: 3, offset: 0 }), null);
    assert.equal(saveFileCursor(plan, { row: 2, offset: 9 }), 11);
  });
});

/** A synthetic formatted card with FF7 files at the given (file number, block) pairs. */
function card(files = [], { badHeader = false, extra = [] } = {}) {
  const c = new Uint8Array(128 * 1024);
  if (!badHeader) { c[0] = 0x4d; c[1] = 0x43; }
  for (let b = 1; b <= 15; b++) c[b * 128] = 0xa0;
  const put = (block, state, name) => {
    c[block * 128] = state;
    for (let i = 0; i < name.length; i++) c[block * 128 + 0x0a + i] = name.charCodeAt(i);
  };
  for (const [n, block] of files) put(block, 0x51, `${SAVE_FILE_NAME_PREFIX}${String(n).padStart(2, '0')}`);
  for (const [block, state, name] of extra) put(block, state, name);
  return c;
}

describe('cardSaveFiles', () => {
  test('marks FF7 files by their file number, not their block', () => {
    const used = cardSaveFiles(card([[1, 1], [5, 2], [15, 3]]));
    assert.equal(used.length, 15);
    assert.deepEqual(used.flatMap((u, i) => (u ? [i + 1] : [])), [1, 5, 15]);
  });
  test('a blank card has no files', () => {
    assert.deepEqual(cardSaveFiles(card()), new Array(15).fill(false));
  });
  test('ignores other games, deleted entries, middle blocks and bad numbers', () => {
    const used = cardSaveFiles(card([], { extra: [
      [1, 0x51, 'BESLES-00000OTHER'],
      [2, 0xa1, `${SAVE_FILE_NAME_PREFIX}02`],
      [3, 0x52, `${SAVE_FILE_NAME_PREFIX}03`],
      [4, 0x51, `${SAVE_FILE_NAME_PREFIX}16`],
      [5, 0x51, `${SAVE_FILE_NAME_PREFIX}00`],
      [6, 0x51, `${SAVE_FILE_NAME_PREFIX}4`],
    ] }));
    assert.deepEqual(used, new Array(15).fill(false));
  });
  test('null unless it is a 128 KiB card image', () => {
    assert.equal(cardSaveFiles(null), null);
    assert.equal(cardSaveFiles(new Uint8Array(10)), null);
    assert.equal(cardSaveFiles(card([], { badHeader: true })), null);
  });
});

describe('saveOutcome', () => {
  const files = (...ns) => Array.from({ length: 15 }, (_, i) => ns.includes(i + 1));
  const before = { mask: 1, files: files(1), digest: 10 };
  test('saved when the mask has the bit, the card has the file, and the card changed', () => {
    const o = saveOutcome(before, { mask: 3, files: files(1, 2), digest: 11 }, 1);
    assert.deepEqual({ ...o }, { saved: true, maskHas: true, cardHas: true, cardChanged: true, wasUsed: false });
  });
  test('an overwrite: the file was used already, so the card change decides', () => {
    assert.equal(saveOutcome(before, { mask: 1, files: files(1), digest: 10 }, 0).saved, false);
    const o = saveOutcome(before, { mask: 1, files: files(1), digest: 12 }, 0);
    assert.equal(o.saved, true);
    assert.equal(o.wasUsed, true);
  });
  test('not saved when any part is missing', () => {
    assert.equal(saveOutcome(before, { mask: 1, files: files(1, 2), digest: 11 }, 1).saved, false);
    assert.equal(saveOutcome(before, { mask: 3, files: files(1), digest: 11 }, 1).saved, false);
    assert.equal(saveOutcome(before, { mask: 3, files: null, digest: null }, 1).saved, false);
    assert.equal(saveOutcome({ mask: 1, files: null, digest: null }, { mask: 3, files: files(1, 2), digest: 11 }, 1).saved, false);
  });
  test('a bad file index throws', () => {
    assert.throws(() => saveOutcome(before, before, 15), RangeError);
    assert.throws(() => saveOutcome(before, before, -1), RangeError);
  });
});
