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
