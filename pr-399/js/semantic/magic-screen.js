// The field menu's Magic screen (#352): the spell grid, the pad plans a
// native panel sends to pick a spell and a target, and the spell list it
// offers. Pure functions over plain data; platform-neutral (no DOM, Worker,
// Node or timers).
//
// What Tier 2 has shown (notes/351-magic-cursors.md, notes/352-native-magic.md):
//   - the spell list is a grid of 3 columns, 7 rows a page, scrolling by one
//     row at the bottom (#351: magicSpellColumn, magicSpellRow,
//     magicSpellOffset); the grid row under the cursor is offset + row;
//   - the target cursor is the party slot (0-2), no wrap (#351 41b);
//   - the screen opens on the category cursor, the next Circle opens the
//     spell list, the next picks the spell under the cursor, the next casts
//     on the target under the cursor (#348, #351).
// The list's length (18 rows of 3 = 54 entries) is a hypothesis taken from
// the battle Magic list (#253: g_ActiveCharacters[n].enabledMagic, 54
// entries); #351 scrolled to grid row 9 only.
// Original project code, GPL-2.0-or-later.

import { nameFor } from './game-text.js';
import { planCursorMove } from './planner.js';

/** The spell grid: columns, visible rows a page, total rows (hypothesis), entries = columns × rows. */
export const MAGIC_GRID = Object.freeze({ columns: 3, pageRows: 7, rows: 18, entries: 54 });
/** Party slots the target cursor moves over (#351 40e: 0, 1, 2). */
export const MAGIC_TARGET_ROWS = 3;
/**
 * Spell ids Tier 2 has cast from the Magic screen (#352 save-boot-42b: id 0
 * at entry 0; 42c: id 1 at entry 1). A spell the game does not cast from the
 * menu would leave a panel's tracked page wrong, so a panel offers only
 * these; the rest are shown, not offered.
 */
export const MAGIC_MENU_CAST_IDS = Object.freeze([0, 1]);
/** Whether a panel offers `entry` ({ index, id }): its id was cast from the menu in Tier 2. */
export const magicSpellOffered = (entry) => MAGIC_MENU_CAST_IDS.includes(entry?.id);
/** enabledMagic id of an empty list entry (as the battle list, #253). */
export const MAGIC_SPELL_NONE = 0xff;
/**
 * The buttons the panel presses besides plans: Circle opens the list from
 * the category, picks the spell under the cursor and casts on the target
 * under the cursor (#348, #351); Cross goes back one step (the main menu's
 * convention; how far back it goes on this screen is not read).
 */
export const MAGIC_SCREEN_ACTIONS = Object.freeze({
  select: Object.freeze({ id: 'select', button: 'circle', label: 'Choose' }),
  back: Object.freeze({ id: 'back', button: 'cross', label: 'Back' }),
});

const isInt = (v) => Number.isInteger(v);

/**
 * The screen's pages. No page variable is read (#352 save-boot-42a found no
 * byte that follows them), so a panel tracks the page from the opening state
 * and its own presses, as the Equip panel does (#121).
 */
export const MAGIC_PAGES = Object.freeze(['category', 'list', 'target']);
/** The page the screen opens on (#348, #351 41a). */
export const MAGIC_OPEN_PAGE = 'category';
/** The category row whose Circle opens the spell list (the only one opened, #351). */
export const MAGIC_LIST_CATEGORY = 0;
/** Frames after a page-changing press before the new page's cursors are read (the scenarios' 60). */
export const MAGIC_PAGE_FRAMES = 60;

/**
 * The page one press leaves, or null when it is not known (the panel then
 * offers nothing until the screen is reopened). ctx: { category } (the
 * category cursor read before the press) and { filled } (the spell entry
 * under the cursor is not empty). From Tier 2 (#352 save-boot-42b/c/e):
 *   category + Circle on row 0 -> list;  list + Circle on a spell -> target;
 *   target + Circle (cast)     -> target (a Down then moves the target);
 *   target + Cross -> list;    list + Cross -> category.
 * Cross on the category leaves the screen (not read here: menuOverlay tells).
 */
export function magicPageAfter(page, button, ctx = {}) {
  if (button === 'circle') {
    if (page === 'category') return ctx.category === MAGIC_LIST_CATEGORY ? 'list' : null;
    if (page === 'list') return ctx.filled === true ? 'target' : null;
    if (page === 'target') return 'target';
    return null;
  }
  if (button === 'cross') {
    if (page === 'target') return 'list';
    if (page === 'list') return 'category';
    return null;
  }
  return MAGIC_PAGES.includes(page) && ['up', 'down', 'left', 'right'].includes(button) ? page : null;
}

/**
 * The list entry under the cursor { row, offset, column }:
 * (offset + row) × 3 + column. null when it is not a grid position.
 */
export function magicSpellIndex(pos) {
  const { row, offset, column } = pos ?? {};
  if (![row, offset, column].every(isInt)) return null;
  if (row < 0 || row >= MAGIC_GRID.pageRows || offset < 0 || column < 0 || column >= MAGIC_GRID.columns) return null;
  if (offset + row >= MAGIC_GRID.rows) return null;
  return (offset + row) * MAGIC_GRID.columns + column;
}

/**
 * Where one press leaves the cursor: Down moves the row until the page's
 * last row, then scrolls; Up moves the row until row 0, then scrolls back;
 * Left and Right move the column. A press past an edge throws (plans never
 * make one: wrapping is not read, #351).
 */
export function magicSpellStep(pos, button) {
  const { row, offset, column } = pos;
  const last = MAGIC_GRID.pageRows - 1;
  let next;
  if (button === 'down') next = row < last ? { row: row + 1, offset, column } : { row, offset: offset + 1, column };
  else if (button === 'up') next = row > 0 ? { row: row - 1, offset, column } : { row, offset: offset - 1, column };
  else if (button === 'right') next = { row, offset, column: column + 1 };
  else if (button === 'left') next = { row, offset, column: column - 1 };
  else throw new RangeError(`button must be up, down, left or right, got ${button}`);
  if (magicSpellIndex(next) === null) throw new RangeError(`${button} from ${JSON.stringify(pos)} leaves the spell grid`);
  return next;
}

/**
 * The plan from cursor `from` = { row, offset, column } to list entry
 * `toIndex`: Up or Down to its grid row, then Left or Right to its column,
 * never wrapping. A planCursorMove-shaped plan over the list index (from,
 * to, steps[].expect are indexes); each step also carries the { row,
 * offset, column } it should leave, and `start` the cursor it starts from,
 * so magicSpellCursor can check all three. Bad input throws RangeError.
 */
export function magicSpellPlan(from, toIndex, timing) {
  const start = magicSpellIndex(from);
  if (start === null) throw new RangeError(`from must be a spell grid position, got ${JSON.stringify(from)}`);
  if (!isInt(toIndex) || toIndex < 0 || toIndex >= MAGIC_GRID.entries) throw new RangeError(`toIndex must be in 0..${MAGIC_GRID.entries - 1}, got ${toIndex}`);
  const vertical = planCursorMove({ from: from.offset + from.row, to: Math.floor(toIndex / MAGIC_GRID.columns), rows: MAGIC_GRID.rows, timing });
  const horizontal = planCursorMove({ from: from.column, to: toIndex % MAGIC_GRID.columns, rows: MAGIC_GRID.columns, axis: 'horizontal', timing });
  let pos = { row: from.row, offset: from.offset, column: from.column };
  const steps = [...vertical.steps, ...horizontal.steps].map((s) => {
    pos = magicSpellStep(pos, s.button);
    return Object.freeze({ button: s.button, mask: s.mask, expect: magicSpellIndex(pos), ...pos });
  });
  return Object.freeze({
    from: start,
    to: toIndex,
    rows: MAGIC_GRID.entries,
    wraps: false,
    skips: false,
    timing: vertical.timing,
    start: Object.freeze({ row: from.row, offset: from.offset, column: from.column }),
    steps: Object.freeze(steps),
  });
}

/**
 * The cursor a plan executor should see for `plan` from a read { row,
 * offset, column }: the list index, or -1 when the index is one the plan
 * passes through but the read pair (row, offset) or column is not the one
 * the plan expects there (so the executor stops), or null when unread.
 */
export function magicSpellCursor(plan, read) {
  const index = magicSpellIndex(read);
  if (index === null) return null;
  const want = new Map();
  if (plan?.start) want.set(plan.from, plan.start);
  for (const s of plan?.steps ?? []) want.set(s.expect, { row: s.row, offset: s.offset, column: s.column });
  const w = want.get(index);
  if (w && (w.row !== read.row || w.offset !== read.offset || w.column !== read.column)) return -1;
  return index;
}

/** The target plan from party slot `from` to `to` (never wraps, #351 41b). */
export function magicTargetPlan(from, to, timing) {
  return planCursorMove({ from, to, rows: MAGIC_TARGET_ROWS, wraps: false, timing });
}

/**
 * The spells the list offers, from the enabledMagic ids of the member the
 * screen is for (list index n = entry n): [{ index, id }] for each entry
 * whose id is not 0xFF, in list order. Anything not an array gives [].
 */
export function magicSpellEntries(ids) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  ids.slice(0, MAGIC_GRID.entries).forEach((id, index) => {
    if (isInt(id) && id >= 0 && id !== MAGIC_SPELL_NONE) out.push(Object.freeze({ index, id }));
  });
  return out;
}

/**
 * A spell row's text: the id (no game text committed). With `game-names`
 * tables that hold a 'magic' kind it would be the name (nameFor); the
 * tables built today have no spell names, so this is the id label.
 */
export function magicSpellLabel(entry, names) {
  return nameFor('magic', entry.id, names, `Spell #${entry.id}`);
}
