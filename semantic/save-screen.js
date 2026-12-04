// Native Save screen facts (#257): the game's file list as cursor positions,
// and the pad plan that moves its cursor to a file. Pure functions over plain
// data; platform-neutral (no DOM, Worker, Node or timers).
//
// Source claims (Xeeynamo/ff7-decomp@33ce78c, reference only, no code):
// src/menu/savemenu.c SAVEMENU_HandleSave and src/menu/title.c
// SaveHandleScrollCursor. The file list is MenuTable menus.D_801E379C[1]:
// 15 files, 3 rows a page, wrapModeY 0, so Down at row 2 scrolls one file
// (rowOffset + 1) until the last page, Up at row 0 scrolls back, and it never
// wraps. The file a Circle picks is rowOffset + row. The addresses are in
// semantic/addresses.js (SAVE_MENU_ENTRIES).
// Original project code, GPL-2.0-or-later.

import { planCursorMove } from './planner.js';

/** FF7 files on one memory card (NUM_SAVE_FILES_PER_CARD). */
export const SAVE_FILES = 15;
/** File rows shown on one page of the Save screen's list. */
export const SAVE_PAGE_ROWS = 3;
/** The highest scroll offset: the top file index on the last page. */
export const SAVE_MAX_OFFSET = SAVE_FILES - SAVE_PAGE_ROWS;

/**
 * Save screen states (saveScreenState), a source claim: SAVEMENU_HandleSave.
 * Reading the card (2, 3) takes 60 frames plus one per file.
 */
export const SAVE_SCREEN = Object.freeze({
  card: 0,
  file: 1,
  checking: 2,
  checked: 3,
  saving: 4,
  format: 6,
  confirm: 7,
});

/** The Yes/No prompt's rows (saveConfirmRow): Yes is row 0 and the default. */
export const SAVE_CONFIRM = Object.freeze({ yes: 0, no: 1 });

/**
 * The file index (0-14; file number = index + 1) under the cursor:
 * offset + row. null unless both are integers in range.
 */
export function saveFileIndex(row, offset) {
  if (!Number.isInteger(row) || row < 0 || row >= SAVE_PAGE_ROWS) return null;
  if (!Number.isInteger(offset) || offset < 0 || offset > SAVE_MAX_OFFSET) return null;
  return offset + row;
}

/**
 * Where one press leaves the file cursors { row, offset }: Down moves the
 * row until row 2, then scrolls one file; Up moves the row until row 0, then
 * scrolls back. At the list ends the press does nothing (no wrap). A scroll
 * animates first; the game ignores presses until saveFileScrolling reads 0.
 */
export function saveListStep({ row, offset }, button) {
  if (button === 'down') {
    if (row < SAVE_PAGE_ROWS - 1) return { row: row + 1, offset };
    return { row, offset: Math.min(offset + 1, SAVE_MAX_OFFSET) };
  }
  if (button === 'up') {
    if (row > 0) return { row: row - 1, offset };
    return { row, offset: Math.max(offset - 1, 0) };
  }
  throw new RangeError(`button must be "up" or "down", got ${button}`);
}

/**
 * The file-cursor plan from `from` = { row, offset } (saveFileRow and
 * saveFileOffset) to file index `toFile` (0-14; file number toFile + 1).
 * A planCursorMove plan over the file index (15 rows, no wrap), where each
 * step also carries the { row, offset } it should leave and `scrolls`
 * (true when the press scrolls the list instead of moving the row, so an
 * executor waits for saveFileScrolling to read 0 before the next press).
 * `start` holds `from`. Bad input throws RangeError.
 */
export function saveFilePlan(from, toFile, timing) {
  const index = saveFileIndex(from?.row, from?.offset);
  if (index === null) throw new RangeError(`from must be { row: 0..${SAVE_PAGE_ROWS - 1}, offset: 0..${SAVE_MAX_OFFSET} }, got ${JSON.stringify(from)}`);
  if (!Number.isInteger(toFile) || toFile < 0 || toFile >= SAVE_FILES) throw new RangeError(`toFile must be a file index 0..${SAVE_FILES - 1}, got ${toFile}`);
  const plan = planCursorMove({ from: index, to: toFile, rows: SAVE_FILES, wraps: false, timing });
  let pos = { row: from.row, offset: from.offset };
  const steps = plan.steps.map((s) => {
    const next = saveListStep(pos, s.button);
    const scrolls = next.row === pos.row;
    pos = next;
    return Object.freeze({ ...s, row: pos.row, offset: pos.offset, scrolls });
  });
  return Object.freeze({ ...plan, start: Object.freeze({ row: from.row, offset: from.offset }), steps: Object.freeze(steps) });
}

/**
 * Files the Save screen found on the card, from saveSlotMask: an array of
 * 15 booleans (index i = file i + 1). null unless the mask is a u16.
 */
export function saveFilesUsed(mask) {
  if (!Number.isInteger(mask) || mask < 0 || mask > 0xffff) return null;
  return Array.from({ length: SAVE_FILES }, (_, i) => ((mask >> i) & 1) === 1);
}

// ---------------------------------------------------------------------------
// #257 part 2: what the native Save panel (Labs flag `native-save`) needs.

/**
 * saveScreenState values as page names (a source claim, each value seen in
 * Tier 2 except format): 'card' choosing a card, 'checking' reading it,
 * 'file' choosing a file, 'confirm' the Yes/No prompt, 'saving' writing.
 * Any other value is no known page.
 */
export const SAVE_PAGES = Object.freeze({
  [SAVE_SCREEN.card]: 'card',
  [SAVE_SCREEN.file]: 'file',
  [SAVE_SCREEN.checking]: 'checking',
  [SAVE_SCREEN.checked]: 'checking',
  [SAVE_SCREEN.saving]: 'saving',
  [SAVE_SCREEN.format]: 'format',
  [SAVE_SCREEN.confirm]: 'confirm',
});

/**
 * The cursor a plan executor should see for a saveFilePlan: the file index
 * offset + row when the read pair is the one the plan expects at that index
 * (or is not a planned index at all), -1 when the index is planned but the
 * pair is not (so the executor stops), null when the pair is unread or out
 * of range. As itemSlotCursor does for the Item list (#256).
 */
export function saveFileCursor(plan, read) {
  const index = saveFileIndex(read?.row, read?.offset);
  if (index === null) return null;
  const want = new Map();
  if (plan?.start) want.set(plan.from, plan.start);
  for (const s of plan?.steps ?? []) want.set(s.expect, { row: s.row, offset: s.offset });
  const w = want.get(index);
  if (w && (w.row !== read.row || w.offset !== read.offset)) return -1;
  return index;
}

/**
 * FF7 (USA) save files on a memory card are named BASCUS-94163FF7-S01 to
 * -S15, one per FF7 file number (the PS1 card directory's file name; the
 * project's generated saves use the same names, runner/test/unit/savegen.test.js).
 */
export const SAVE_FILE_NAME_PREFIX = 'BASCUS-94163FF7-S';

/**
 * The generic PS1 memory card layout cardSaveFiles() reads: a 128 KiB image
 * of 128-byte frames; directory frames 1-15, one per block; a directory
 * entry's state byte 0x51 marks the first block of a file in use, and its
 * ASCII file name (up to 20 bytes, NUL-ended) starts at +0x0A. The image
 * starts with the ASCII header "MC" (`magic`).
 */
export const MEMORY_CARD = Object.freeze({
  bytes: 128 * 1024,
  frameBytes: 128,
  blocks: 15,
  dirInUseFirst: 0x51,
  dirNameAt: 0x0a,
  dirNameMax: 20,
  magic: Object.freeze([0x4d, 0x43]),
});

/**
 * Which FF7 files a raw 128 KiB PS1 memory card image holds, from its
 * directory frames 1-15 (generic PS1 card layout: state byte 0x51 is the first
 * block of a file in use, the file name is ASCII at +0x0A). Returns 15
 * booleans (index i = file i + 1), or null unless `bytes` looks like a card
 * ("MC" header, 128 KiB). Reads names only, never save contents.
 */
export function cardSaveFiles(bytes) {
  if (!bytes || typeof bytes.length !== 'number' || bytes.length !== MEMORY_CARD.bytes) return null;
  if (bytes[0] !== MEMORY_CARD.magic[0] || bytes[1] !== MEMORY_CARD.magic[1]) return null;
  const used = new Array(SAVE_FILES).fill(false);
  for (let block = 1; block <= MEMORY_CARD.blocks; block++) {
    const at = block * MEMORY_CARD.frameBytes;
    if (bytes[at] !== MEMORY_CARD.dirInUseFirst) continue;
    let name = '';
    for (let i = 0; i < MEMORY_CARD.dirNameMax; i++) {
      const c = bytes[at + MEMORY_CARD.dirNameAt + i];
      if (c === 0) break;
      name += String.fromCharCode(c);
    }
    if (!name.startsWith(SAVE_FILE_NAME_PREFIX)) continue;
    const digits = name.slice(SAVE_FILE_NAME_PREFIX.length);
    if (!/^\d\d$/.test(digits)) continue;
    const n = Number(digits);
    if (n >= 1 && n <= SAVE_FILES) used[n - 1] = true;
  }
  return used;
}

/**
 * Did a save to file index `file` (0-14) take effect? `before` and `after`
 * are { mask, files, digest }: saveSlotMask (or null), cardSaveFiles() (or
 * null) and any change-detection number for the whole card (or null).
 * saved is true only when the game's mask has the file's bit, the card's
 * directory holds that file, and the card bytes changed. Each part is also
 * reported, so a caller can say what was and was not seen.
 */
export function saveOutcome(before, after, file) {
  if (!Number.isInteger(file) || file < 0 || file >= SAVE_FILES) throw new RangeError(`file must be a file index 0..${SAVE_FILES - 1}, got ${file}`);
  const bit = 1 << file;
  const maskHas = Number.isInteger(after?.mask) && (after.mask & bit) !== 0;
  const cardHas = Array.isArray(after?.files) && after.files[file] === true;
  const cardChanged = Number.isInteger(before?.digest) && Number.isInteger(after?.digest) && before.digest !== after.digest;
  const wasUsed = Array.isArray(before?.files) ? before.files[file] === true : null;
  return Object.freeze({ saved: maskHas && cardHas && cardChanged, maskHas, cardHas, cardChanged, wasUsed });
}
