// The field menu's Order screen (#376): what a native Order panel shows and
// the presses it sends to toggle a member's row. Pure functions over plain
// data; platform-neutral (no DOM, Worker, Node or timers).
//
// What Tier 2 has shown (notes/355-order-limit-screens.md,
// notes/376-native-order.md):
//   - Order loads no overlay: menuOverlay stays 0 and menuCursor stays on the
//     Order row (44b, 45a);
//   - Circle on the Order row enters the party column; the column's cursor is
//     orderCursor (g_PartyMenuTables[2].row), not partyPick (45a, 45d, 45e);
//   - Circle picks the member under the cursor; Circle on the same member
//     toggles that member's row, characterRow of the member's character
//     record (Cloud 44b, Barret 45b); the cursor stays in the party column
//     (44c);
//   - Circle on a different member swaps the two party slots (45c). The
//     panel does not offer a swap yet.
// No byte says whether the party column has the focus (the main menu is not
// decompiled), so the panel follows the focus from the presses it sees
// (orderFocusAfter). Original project code, GPL-2.0-or-later.

import { MENUS } from './menus.js';
import { planCursorMove } from './planner.js';

/** The Order row of the main menu (MENUS.main.labels). */
export const ORDER_ROW = MENUS.main.labels.indexOf('Order');
/** Party slots in the Order screen's column. */
export const ORDER_SLOTS = 3;
/** characterRow values (SavePartyMember.order, #355). */
export const ORDER_ROW_FRONT = 0xff;
export const ORDER_ROW_BACK = 0xfe;
/**
 * The presses a toggle sends once the cursor is on the member: Circle picks
 * them, Circle on them again toggles their row (44b, 45b). `enter` is the
 * Circle that moves the focus from the Order row to the party column.
 */
export const ORDER_SCREEN_ACTIONS = Object.freeze({
  enter: Object.freeze({ id: 'enter', button: 'circle' }),
  toggle: Object.freeze(['circle', 'circle']),
});

/**
 * Focus of the main menu while its cursor is on the Order row:
 *   'main'     the main-menu column (the Order row is highlighted)
 *   'party'    the party column, nothing picked
 *   'unknown'  input the panel cannot follow (a pick it did not send, or a
 *              button whose effect on the Order screen is not read)
 */
export const ORDER_FOCUS = Object.freeze({ main: 'main', party: 'party', unknown: 'unknown' });

const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);

/**
 * The focus after `button` is pressed (by anyone) with the main-menu cursor on
 * the Order row. In the main column only Circle changes it (it enters the
 * party column; directions move the main cursor, which the caller sees). In
 * the party column, directions move orderCursor (read, so the focus stays),
 * Cross returns to the main column, and anything else is not followed.
 * Once unknown, it stays unknown until the caller resets it (the main-menu
 * cursor leaves the Order row or the menu closes: then the focus is 'main').
 */
export function orderFocusAfter(focus, button) {
  if (focus === ORDER_FOCUS.main) return button === 'circle' ? ORDER_FOCUS.party : ORDER_FOCUS.main;
  if (focus === ORDER_FOCUS.party) {
    if (DIRECTIONS.has(button)) return ORDER_FOCUS.party;
    if (button === 'cross') return ORDER_FOCUS.main;
    return ORDER_FOCUS.unknown;
  }
  return ORDER_FOCUS.unknown;
}

/**
 * The cursor plan from party slot `from` to `to`. Whether the column wraps is
 * not used: the plan never crosses an end, which is right either way.
 */
export function orderCursorPlan(from, to, timing) {
  return planCursorMove({ from, to, rows: ORDER_SLOTS, wraps: false, timing });
}

/** 'Front', 'Back', or null for any other value (unread or unconfirmed). */
export function orderRowLabel(value) {
  if (value === ORDER_ROW_FRONT) return 'Front';
  if (value === ORDER_ROW_BACK) return 'Back';
  return null;
}

const isInt = (v) => Number.isInteger(v);

/**
 * The panel's members, from party() ids per slot (null = empty) and the
 * characterRow values per character record: [{ slot, id, row }] for each
 * filled slot, where row is 'Front', 'Back' or null. Anything not an array
 * gives [].
 */
export function orderMembers(ids, rows) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  ids.slice(0, ORDER_SLOTS).forEach((id, slot) => {
    if (!isInt(id) || id < 0) return;
    const row = Array.isArray(rows) && id < rows.length ? orderRowLabel(rows[id]) : null;
    out.push(Object.freeze({ slot, id, row }));
  });
  return out;
}

/**
 * Whether a toggle took: the member's characterRow now reads the other row.
 * `before` and `after` are characterRow values; both must be a row value.
 */
export function orderToggled(before, after) {
  const ok = (v) => v === ORDER_ROW_FRONT || v === ORDER_ROW_BACK;
  return ok(before) && ok(after) && before !== after;
}

/** A member row's text: the slot and the row, plus the character id or name. */
export function orderMemberLabel(member, name = null) {
  const who = typeof name === 'string' && name ? name : `Character #${member.id}`;
  return `${who}: ${member.row ?? '—'}`;
}
