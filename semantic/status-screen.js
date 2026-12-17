// The field menu's Status screen (#354): what a read-only native panel shows
// for the member the screen is on, and the two presses it may send. Pure
// functions over plain data; platform-neutral (no DOM, Worker, Node or
// timers).
//
// What Tier 2 has shown (notes/353-status-screen.md):
//   - the Status screen is menuOverlay 5; a party pick comes first (43a);
//   - R1 moves to the next member, L1 to the previous, wrapping from the
//     first to the last (43d, 43e); Down and Up do not move it (43c);
//   - the member is read back from statusMember (0x801D1E1C, 43d-43f).
// Only values from confirmed entries are shown: HP and MP with maxima and
// the limit bar (partyStatus), equipment and materia (equipment). Level,
// stats, the limit level, status effects and the screen's other pages are
// not confirmed, so they are left out, not guessed.
// Original project code, GPL-2.0-or-later.

import { nameFor } from './game-text.js';

/** Party slots the Status screen moves over (#353: R1, R1, L1 read 0, 1, 2, 1). */
export const STATUS_MEMBER_SLOTS = 3;
/**
 * The only presses a Status panel sends: R1 next member, L1 previous member
 * (#353 save-boot-43d, 43e). The panel does not predict the result: it
 * follows the member read back (statusMember).
 */
export const STATUS_SCREEN_ACTIONS = Object.freeze({
  prev: Object.freeze({ id: 'prev', button: 'l1', label: 'Prev' }),
  next: Object.freeze({ id: 'next', button: 'r1', label: 'Next' }),
});

const isInt = (v) => Number.isInteger(v);
const pair = (a, b) => (isInt(b) ? `${a}/${b}` : `${a}`);

/**
 * The panel's lines for one member, from partyStatus(slot).value (`status`)
 * and equipment(slot).value (`equip`), either of which may be null (an
 * unconfirmed or failed read). [{ key, label, text }] in display order; a
 * value that is not an integer is left out, as is a whole group whose
 * source is null. `names` (#260, Labs flag `game-names`) turns equipment
 * and materia ids into names; without it they are ids.
 */
export function statusPanelLines(status, equip, names = null) {
  const out = [];
  const add = (key, label, text) => out.push(Object.freeze({ key, label, text }));
  if (status) {
    if (isInt(status.hp)) add('hp', 'HP', pair(status.hp, status.maxHp));
    if (isInt(status.mp)) add('mp', 'MP', pair(status.mp, status.maxMp));
    if (isInt(status.limit)) add('limit', 'Limit', `${status.limit}/255`);
  }
  if (equip) {
    const n = (kind, v) => nameFor(kind, v, names, `#${v}`);
    if (isInt(equip.weapon)) add('weapon', 'Weapon', n('weapon', equip.weapon));
    if (isInt(equip.armor)) add('armor', 'Armor', n('armor', equip.armor));
    if (isInt(equip.accessory)) add('accessory', 'Accessory', n('accessory', equip.accessory));
    else if (equip.accessory === null) add('accessory', 'Accessory', 'none');
    const materia = (list) => (Array.isArray(list) && list.length ? list.map((m) => (m && isInt(m.id) ? n('materia', m.id) : '—')).join(', ') : null);
    const wm = materia(equip.weaponMateria);
    if (wm !== null) add('weaponMateria', 'Weapon materia', wm);
    const am = materia(equip.armorMateria);
    if (am !== null) add('armorMateria', 'Armor materia', am);
  }
  return out;
}

/** The panel's heading for party slot `slot` (0-2) holding character `id` (null: unread or empty). */
export function statusMemberTitle(slot, id) {
  if (!isInt(slot) || slot < 0 || slot >= STATUS_MEMBER_SLOTS) return 'Status';
  return isInt(id) ? `Status: slot ${slot + 1} (character #${id})` : `Status: slot ${slot + 1}`;
}
