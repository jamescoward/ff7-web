// The semantic layer: typed readers over game memory, behind a hash gate.
// Original project code, GPL-2.0-or-later.
//
// Written only against the backend interface's readMem(addr, len), which
// returns bytes (synchronously in the Node runner, as a promise in the
// browser); there is no writeMem here and no Node API, so it runs in both.
//
// Every reader is async and returns { value, confirmed, reason? }:
//   value      the decoded state, or null when it can't be read
//   confirmed  true only if every address it used has status "confirmed"
//              and, for an enumeration, the raw value read is a labelled one
//              and listed in the entry's confirmedValues when it has them (#92)
//   reason     set when value is null: 'inactive' (the hash gate is off),
//              'no address' (no candidate known), 'read failed', or
//              'out of range' (an index read from memory is not an element
//              of the array it indexes)
// Unconfirmed values are still returned: callers decide whether to trust a
// hypothesis (the debug overlay, #79, shows them).

import { decodeItem, decodeMateria, ACCESSORY_NONE } from './inventory.js';
import { fieldUnits, nearbyFrom } from './nearby.js';
import { BATTLE_LISTS, battleListEntries as battleListEntriesOf, battleListIndex } from './battle-lists.js';
import { SAVE_PAGES, saveFileIndex } from './save-screen.js';
import { ORDER_ROW, ORDER_SLOTS } from './order-screen.js';
import { decodeWindowColors } from './window-colors.js';
import { sha1HexSync } from './sha1.js';
import { ADDRESS_TABLE, FIELD_GATEWAYS, TYPES, RECORD_WEAPON_MATERIA_SLOTS, RECORD_ARMOR_MATERIA_SLOTS, BATTLE_WIDGET_NONE, BATTLE_WIDGET_TARGET, BATTLE_WIDGET_ITEM, BATTLE_WIDGET_MAGIC, MENU_OVERLAY_ITEM, MENU_OVERLAY_EQUIP, MENU_OVERLAY_MATERIA, MENU_OVERLAY_MAGIC, MENU_OVERLAY_STATUS, MAGIC_SPELL_PAGE_ROWS, MAGIC_SPELL_COLUMNS, MENU_OVERLAY_SAVE, WINDOW_WAITING_STATES, DIALOG_STATE_ENTRIES, WINDOW_TXT_DONE, WINDOW_POINTER_Y0, WINDOW_LINE_HEIGHT, MENU_COLOR_BYTES, FIELD_ASK, WINDOW_NO_ENTITY, decodeAsk, BATTLE_COMMAND_NONE, CHARACTER_NAME_BYTES } from './addresses.js';

/** #253: which battle sub-list a battleMenuWidget value shows. */
export const BATTLE_LIST_OF_WIDGET = Object.freeze({ [BATTLE_WIDGET_MAGIC]: 'magic', [BATTLE_WIDGET_ITEM]: 'item' });

/**
 * SHA-1 of bytes as lower-case hex. Pure JS (./sha1.js, #319), so it needs
 * no Web Crypto or secure context; still async, as callers await it.
 */
export async function sha1Hex(bytes) {
  return sha1HexSync(bytes);
}

/**
 * SHA-1 of the boot executable of an opened ISO (runner/iso9660.js
 * openIso, or runner/disc.js openDisc): the file SYSTEM.CNF's BOOT line
 * names. The bytes stay in this function; only the hash is returned, and the
 * caller must not send it anywhere.
 */
export async function bootExeSha1(iso) {
  return sha1Hex(iso.read(iso.bootPath()));
}

/** Does the table apply to a disc whose boot executable has this SHA-1? */
export function evaluateGate(table, exeSha1) {
  if (typeof exeSha1 !== 'string') return { active: false, reason: 'no boot executable hash' };
  if (exeSha1.toLowerCase() !== table.exe) return { active: false, reason: 'boot executable is not the one the address table describes' };
  return { active: true, reason: null };
}

/**
 * How many mode() samples the movie test looks back over. movieFrame
 * advances once every 4 game frames (15 a second) and can read 0 on a single
 * frame mid-movie (#76), so one read can't tell a movie; five samples always
 * span an advance, even when sampled every frame. At the overlay's 4 Hz the
 * report lags a movie's start by one sample and its end by about a second.
 */
export const MOVIE_WINDOW = 5;

/**
 * The span of game frames the movie test looks back over when the backend
 * gives a frame number (#146): samples from the last MOVIE_SPAN_FRAMES
 * frames, the current one included. 60 frames is what MOVIE_WINDOW samples
 * cover at the overlay's 4 Hz, so the answer stays the same there, and it
 * no longer depends on the polling rate: polled every frame the window holds
 * 61 samples, every 15 frames five. Polled less often than every 30 frames,
 * the window holds one sample and never reports a movie.
 */
export const MOVIE_SPAN_FRAMES = 60;

/** The backend's frame number, or null when it gives none (or not an integer >= 0). */
function frameOf(backend) {
  let f;
  try {
    f = backend.frame;
  } catch {
    return null;
  }
  return Number.isInteger(f) && f >= 0 ? f : null;
}

/**
 * Add a movieFrame read to the window (oldest first) and drop what falls
 * out of it. With a frame number the window is MOVIE_SPAN_FRAMES game
 * frames; a second read on the same frame replaces the first, and a frame
 * number that goes back (a reset or a loaded state), or a switch between
 * having and not having one, starts a new window. Without a frame number
 * the window is the last MOVIE_WINDOW calls, as before #146.
 */
export function pushMovieSample(samples, frame, value) {
  const last = samples[samples.length - 1];
  if (last && ((last.frame === null) !== (frame === null) || (frame !== null && frame < last.frame))) samples.length = 0;
  if (frame === null) {
    samples.push({ frame, value });
    if (samples.length > MOVIE_WINDOW) samples.splice(0, samples.length - MOVIE_WINDOW);
    return samples;
  }
  if (samples.length && samples[samples.length - 1].frame === frame) samples[samples.length - 1].value = value;
  else samples.push({ frame, value });
  while (samples[0].frame < frame - MOVIE_SPAN_FRAMES) samples.shift();
  return samples;
}

/** Raw g_GameState in battle (#76). */
export const BATTLE_GAME_STATE = 2;
export const MENU_GAME_STATE = 5;
/** Raw g_GameState on the world map (#80): its menu, Save included, runs with gameState still 3 (#226). */
export const WORLD_GAME_STATE = 3;
/** fieldEventCmd's character name entry value (#120 budget 4, #289): with gameState menu, the naming screen runs. */
export const NAME_ENTRY_EVENT_CMD = 6;
/** itemMenuScreen values the native Item screen acts on (#135): confirmed in Tier 2. */
export const ITEM_PAGES = Object.freeze({ 1: 'list', 2: 'target' });

/**
 * Character records 0-8 (Cloud ... Cid). Party character IDs 0-8 name the
 * record of the same number; 9-11 (Young Cloud, Sephiroth, ...) share
 * records in a way no scenario has checked, so they have no record here.
 */
export const CHARACTER_RECORD_COUNT = 9;

/**
 * The party slot value (partySlot0..2) for an empty slot (#334). party(),
 * partyStatus() and equipment() read it as "no character here".
 */
export const PARTY_SLOT_EMPTY = 0xff;

/** Raw g_GameState in a field, and g_IsFieldLoading once it has settled (#77). */
export const FIELD_GAME_STATE = 1;
export const FIELD_SETTLED = 2;
/** Main RAM in KSEG0. */
export const RAM_START = 0x80000000;
export const RAM_END = 0x80200000;

/** Raw g_GameState while a movie plays: the field module plays movies (#76). */
export const MOVIE_GAME_STATE = 1;

/**
 * Is a movie playing, judging by movieFrame samples (oldest first, null when
 * a read failed)? Yes if, skipping 0 and null reads, some sample is greater
 * than the one before it. A counter stuck at one value (1790 after the
 * opening) is no movie, even with a stray 0 in between.
 */
export function movieAdvancing(samples) {
  const seen = samples.filter((v) => v !== null && v !== 0);
  for (let i = 1; i < seen.length; i++) if (seen[i] > seen[i - 1]) return true;
  return false;
}

/** Does this entry confirm this raw value? (status, then the enumeration's labels and confirmedValues) */
export function valueConfirmed(e, raw) {
  if (e.status !== 'confirmed') return false;
  if (e.values && !(raw in e.values)) return false;
  if (e.confirmedValues && !(raw in e.confirmedValues)) return false;
  return true;
}

const DECODERS = {
  u8: (v) => v.getUint8(0),
  s8: (v) => v.getInt8(0),
  u16: (v) => v.getUint16(0, true),
  s16: (v) => v.getInt16(0, true),
  u32: (v) => v.getUint32(0, true),
  s32: (v) => v.getInt32(0, true),
};

/**
 * Build the layer for a backend ({ readMem }) and the SHA-1 of the boot
 * executable. With the gate off every reader answers inactive and reads
 * nothing.
 */
export function createSemantic({ backend, exeSha1, table = ADDRESS_TABLE }) {
  const gate = evaluateGate(table, exeSha1);
  const entries = new Map(table.entries.map((e) => [e.name, e]));

  /**
   * Read named entries: { values: {name: n}, confirmed } or { reason }. For
   * an array entry, `index` picks the element (default 0).
   */
  async function read(names, index = 0) {
    if (!gate.active) return { reason: 'inactive' };
    const values = {};
    let confirmed = true;
    for (const name of names) {
      const e = entries.get(name);
      if (!e || e.address === null) return { reason: 'no address' };
      if (index !== 0 && !(Number.isInteger(index) && index > 0 && index < (e.count ?? 1))) return { reason: 'out of range' };
      try {
        const bytes = await backend.readMem(e.address + index * (e.stride ?? 0), TYPES[e.type]);
        values[name] = DECODERS[e.type](new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      } catch {
        return { reason: 'read failed' };
      }
      confirmed &&= valueConfirmed(e, values[name]);
    }
    return { values, confirmed };
  }

  /**
   * #328: { first, last } of the ask waiting in a window, or null: when an
   * entry is missing or not confirmed, a read fails, no entity owns the
   * window, or the bytes at its script position are not an ask for it.
   */
  async function askRange(win) {
    const names = ['windowEntity', 'fieldScriptPc', 'fieldScripts'];
    if (!names.every((n) => entries.get(n)?.status === 'confirmed')) return null;
    const w = await read(['windowEntity'], win);
    if (!w.values) return null;
    const entity = w.values.windowEntity;
    if (entity === WINDOW_NO_ENTITY) return null;
    const pc = await read(['fieldScriptPc'], entity);
    if (!pc.values) return null;
    const base = await read(['fieldScripts']);
    if (!base.values) return null;
    const at = base.values.fieldScripts + pc.values.fieldScriptPc;
    if (at < 0x80000000 || at + FIELD_ASK.size > 0x80200000) return null;
    try {
      return decodeAsk(await backend.readMem(at, FIELD_ASK.size), win);
    } catch {
      return null;
    }
  }

  /**
   * Read every element of a strided array entry (count elements, stride
   * bytes apart) in one readMem: { values: [..], confirmed } or { reason }.
   */
  async function readStrided(name) {
    if (!gate.active) return { reason: 'inactive' };
    const e = entries.get(name);
    if (!e || e.address === null) return { reason: 'no address' };
    const size = TYPES[e.type];
    const n = e.count ?? 1;
    const stride = e.stride ?? size;
    const len = (n - 1) * stride + size;
    let bytes;
    try {
      bytes = await backend.readMem(e.address, len);
    } catch {
      return { reason: 'read failed' };
    }
    if (!bytes || bytes.length !== len) return { reason: 'read failed' };
    const values = [];
    for (let i = 0; i < n; i++) values.push(DECODERS[e.type](new DataView(bytes.buffer, bytes.byteOffset + i * stride, size)));
    return { values, confirmed: e.status === 'confirmed' };
  }

  /**
   * Read `n` consecutive elements of an entry's type, starting at element
   * `index` (address + index * stride), in one readMem: { values: [..], confirmed }
   * or { reason }. For an array whose stride is its type's size this is a
   * run of the array; otherwise the run is what the entry's meaning says
   * follows each element (#117: a record's materia slots).
   */
  async function readRun(name, index, n) {
    if (!gate.active) return { reason: 'inactive' };
    const e = entries.get(name);
    if (!e || e.address === null) return { reason: 'no address' };
    if (!(Number.isInteger(index) && index >= 0 && index < (e.count ?? 1))) return { reason: 'out of range' };
    const size = TYPES[e.type];
    let bytes;
    try {
      bytes = await backend.readMem(e.address + index * (e.stride ?? 0), n * size);
    } catch {
      return { reason: 'read failed' };
    }
    if (!bytes || bytes.length !== n * size) return { reason: 'read failed' };
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const values = [];
    for (let i = 0; i < n; i++) values.push(DECODERS[e.type](new DataView(view.buffer, view.byteOffset + i * size, size)));
    return { values, confirmed: e.status === 'confirmed' };
  }

  /**
   * Read elements 0 .. n-1 of several array entries in one readMem (#112:
   * the field model arrays, interleaved in one struct array): { values:
   * { name: [..] }, confirmed } or { reason }.
   */
  async function readArrays(names, n) {
    if (!gate.active) return { reason: 'inactive' };
    const es = names.map((name) => entries.get(name));
    if (es.some((e) => !e || e.address === null)) return { reason: 'no address' };
    if (es.some((e) => !(Number.isInteger(n) && n >= 1 && n <= (e.count ?? 1)))) return { reason: 'out of range' };
    const start = Math.min(...es.map((e) => e.address));
    const end = Math.max(...es.map((e) => e.address + (n - 1) * (e.stride ?? 0) + TYPES[e.type]));
    let bytes;
    try {
      bytes = await backend.readMem(start, end - start);
    } catch {
      return { reason: 'read failed' };
    }
    if (!bytes || bytes.length !== end - start) return { reason: 'read failed' };
    const values = {};
    for (const e of es) {
      values[e.name] = [];
      for (let i = 0; i < n; i++) {
        const at = e.address - start + i * (e.stride ?? 0);
        values[e.name].push(DECODERS[e.type](new DataView(bytes.buffer, bytes.byteOffset + at, TYPES[e.type])));
      }
    }
    return { values, confirmed: es.every((e) => e.status === 'confirmed') };
  }

  const fail = (r) => ({ value: null, confirmed: false, reason: r.reason });
  const label = (name, raw) => entries.get(name)?.values?.[raw] ?? 'unknown';
  const movieSamples = []; // { frame, value } movieFrame reads in the window, oldest first (pushMovieSample)

  const api = {
    active: gate.active,
    inactiveReason: gate.reason,
    table,

    /**
     * { value: { mode: 'field'|'battle'|'world'|'menu'|'minigame'|'movie'|'unknown', raw, previous } }
     * confirmed only for confirmed raw values (#76: field 1, battle 2, menu 5;
     * #80: world 3, minigame 6 = the motorcycle game; an unlabelled value,
     * such as another minigame, is 'unknown', never confirmed). 'movie' is reported while gameState reads field and
     * movieFrame advanced over the window; raw stays 1. With a frame number
     * from the backend (`backend.frame`, #146) the window is the last
     * MOVIE_SPAN_FRAMES game frames, whatever the polling rate (poll at least
     * every 30 frames); without one it is the last MOVIE_WINDOW calls, so
     * call it at a steady rate (the overlay: 4 Hz).
     */
    async mode() {
      const r = await read(['gameState', 'prevGameState']);
      if (!r.values) return fail(r);
      // A table without movieFrame (or a failed read) just never reports a movie.
      const m = await read(['movieFrame']);
      pushMovieSample(movieSamples, frameOf(backend), m.values ? m.values.movieFrame : null);
      const { gameState: raw, prevGameState: prev } = r.values;
      const previous = label('prevGameState', prev);
      if (raw === MOVIE_GAME_STATE && m.values && movieAdvancing(movieSamples.map((x) => x.value))) {
        return { value: { mode: 'movie', raw, previous }, confirmed: r.confirmed && m.confirmed };
      }
      return { value: { mode: label('gameState', raw), raw, previous }, confirmed: r.confirmed };
    },

    /**
     * #289: is the naming screen open? { value: boolean }. It runs as
     * gameState menu (5) with fieldEventCmd 6 (character name entry); the
     * screen loads its own overlay, so menuOverlay does not show it.
     * confirmed: gameState's read is confirmed and, in the menu, so is
     * fieldEventCmd's address. Out of the menu the answer is false, as
     * confirmed as gameState.
     */
    async naming() {
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (g.values.gameState !== MENU_GAME_STATE) return { value: false, confirmed: g.confirmed };
      const c = await read(['fieldEventCmd']);
      if (!c.values) return fail(c);
      return { value: c.values.fieldEventCmd === NAME_ENTRY_EVENT_CMD, confirmed: g.confirmed && c.confirmed };
    },

    /**
     * Forget the movieFrame samples mode() looks back over (#107). The overlay
     * calls it each time it starts polling, so samples taken before it was
     * switched off can't make the first new ones read as a movie.
     */
    clearMovieWindow() {
      movieSamples.length = 0;
    },

    /** { value: field id } */
    async fieldId() {
      const r = await read(['fieldId']);
      return r.values ? { value: r.values.fieldId, confirmed: r.confirmed } : fail(r);
    },

    /**
     * { value: { x, y, model } }: the position of field model `model`
     * (playerModel, g_PlayerModelId), the player (#99). Confirmed only if
     * the model index read is a confirmed one (0 so far) and the position
     * entries are confirmed.
     */
    async playerPosition() {
      const m = await read(['playerModel']);
      if (!m.values) return fail(m);
      const model = m.values.playerModel;
      const r = await read(['fieldX', 'fieldY'], model);
      if (!r.values) return fail(r);
      return { value: { x: r.values.fieldX, y: r.values.fieldY, model }, confirmed: m.confirmed && r.confirmed };
    },

    /** { value: cursor index } */
    async menuCursor() {
      const r = await read(['menuCursor']);
      return r.values ? { value: r.values.menuCursor, confirmed: r.confirmed } : fail(r);
    },

    /** { value: [id|null, id|null, id|null] }; 0xFF (empty slot) is null */
    async party() {
      const r = await read(['partySlot0', 'partySlot1', 'partySlot2']);
      if (!r.values) return fail(r);
      const ids = [r.values.partySlot0, r.values.partySlot1, r.values.partySlot2].map((id) => (id === PARTY_SLOT_EMPTY ? null : id));
      return { value: ids, confirmed: r.confirmed };
    },

    /**
     * #130: { value: { hp, maxHp, mp, maxMp, limit, atb } } for party slot
     * 0-2. A field is null unless its address entry (and the game state that
     * picks it) is confirmed, or when it can't be read. In battle (gameState
     * 2) limit and atb come from the battle's own copies (partyLimit,
     * partyAtb); elsewhere limit is the character record's (characterLimit,
     * for characters 0-8) and atb is null. An empty slot (0xFF) gives value
     * null with reason 'empty slot'. confirmed: the slot and game state reads
     * were confirmed.
     */
    async partyStatus(slot) {
      if (!(Number.isInteger(slot) && slot >= 0 && slot <= 2)) return { value: null, confirmed: false, reason: 'out of range' };
      const p = await read([`partySlot${slot}`]);
      if (!p.values) return fail(p);
      const id = p.values[`partySlot${slot}`];
      if (id === PARTY_SLOT_EMPTY) return { value: null, confirmed: p.confirmed, reason: 'empty slot' };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      const inBattle = g.confirmed && g.values.gameState === BATTLE_GAME_STATE;
      // Only confirmed values are reported; a hypothesis or a failed read is null.
      const one = async (name, index = 0) => {
        const r = await read([name], index);
        return r.values && r.confirmed ? r.values[name] : null;
      };
      const value = {
        hp: await one(`partyHp${slot}`),
        maxHp: await one(`partyMaxHp${slot}`),
        mp: await one(`partyMp${slot}`),
        maxMp: await one(`partyMaxMp${slot}`),
        limit: null,
        atb: null,
      };
      if (inBattle) {
        value.limit = await one(`partyLimit${slot}`);
        value.atb = await one(`partyAtb${slot}`);
      } else if (g.confirmed && id < CHARACTER_RECORD_COUNT) {
        value.limit = await one('characterLimit', id);
      }
      return { value, confirmed: p.confirmed && g.confirmed };
    },

    /**
     * #108: the message windows. { value: { open, waiting, choice: null | { row } } }.
     * open: a window shows (state not 0). waiting: it waits for Circle (the
     * text has finished, not still typing). choice: a choice window waiting
     * for a pick, with row = the pointer's line in the window (0 = the
     * window's first line; options under a question start at 1 or more).
     * As in partyStatus, choice is reported only from confirmed entries:
     * until dialogPointer and dialogPointerY are confirmed (#168) it is
     * always null, and a choice window reads as a plain waiting message.
     * confirmed: every state read is a confirmed value (0 closed, 6 done).
     * #224: windows 1-3 are read too once their state entry is confirmed
     * (a field script names the window it opens); open and waiting then hold
     * when any read window is. choice still comes from window 0 only.
     * #328: choice is { row, first, last }: first and last are the window
     * lines of the first and last option, read from the ask opcode at the
     * script position of the entity that owns window 0 (FIELD_ASK). They
     * are null unless windowEntity, fieldScriptPc and fieldScripts are all
     * confirmed and the bytes there are an ask for window 0.
     */
    async dialogue() {
      const names = DIALOG_STATE_ENTRIES.filter((n, i) => i === 0 || entries.get(n)?.status === 'confirmed');
      const s = await read(names);
      if (!s.values) return fail(s);
      const raws = names.map((n) => s.values[n]);
      const raw = raws[0];
      const open = raws.some((r) => r !== 0);
      const waiting = raws.some((r) => WINDOW_WAITING_STATES.includes(r));
      let choice = null;
      const pointerConfirmed = ['dialogPointer', 'dialogPointerY'].every((n) => entries.get(n)?.status === 'confirmed');
      if (raw === WINDOW_TXT_DONE && pointerConfirmed) {
        const p = await read(['dialogPointer', 'dialogPointerY']);
        if (p.values && p.confirmed && p.values.dialogPointer === 1) {
          const range = await askRange(0);
          choice = {
            row: Math.floor((p.values.dialogPointerY - WINDOW_POINTER_Y0) / WINDOW_LINE_HEIGHT),
            first: range?.first ?? null,
            last: range?.last ?? null,
          };
        }
      }
      return { value: { open, waiting, choice }, confirmed: s.confirmed };
    },

    /**
     * #110: the battle menu. { value: { actor, row, targeting: null | { index } } }.
     * actor: the party slot (0-2) whose command menu is open, null when none
     * is (or not in battle). row: that slot's command cursor row. targeting:
     * target selection is showing, with index = the unit the cursor is on.
     * While a Magic or Item list is open (#253) every field is null, as with
     * no menu open; battleList() reports the list.
     * As in partyStatus, every field comes only from confirmed entries and is
     * null otherwise. confirmed: the game state and widget reads were
     * confirmed values.
     */
    async battleInput() {
      const none = { actor: null, row: null, targeting: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === BATTLE_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in battle' };
      const w = await read(['battleMenuWidget']);
      if (!w.values) return fail(w);
      if (!w.confirmed) return { value: none, confirmed: false };
      const widget = w.values.battleMenuWidget;
      if (widget === BATTLE_WIDGET_NONE || BATTLE_LIST_OF_WIDGET[widget]) return { value: none, confirmed: true };
      const one = async (name, index = 0) => {
        const r = await read([name], index);
        return r.values && r.confirmed ? r.values[name] : null;
      };
      const actor = await one('battleActor');
      const value = { actor: actor !== null && actor <= 2 ? actor : null, row: null, targeting: null };
      if (value.actor !== null) value.row = await one(`battleCommandRow${value.actor}`);
      if (widget === BATTLE_WIDGET_TARGET) {
        const index = await one('battleTarget');
        value.targeting = index === null ? null : { index };
      }
      return { value, confirmed: true };
    },

    /**
     * #253: the open battle sub-list. { value: { actor, list, index, row, offset, column } }:
     * list 'magic' or 'item' (null when no list is open), and its cursor:
     * row and offset (scroll) and, for Magic, column; index is the list entry
     * under the cursor (semantic/battle-lists.js battleListIndex: the
     * enabledMagic slot for Magic, the inventory slot for Item). Fields come
     * only from confirmed entries and are null otherwise.
     */
    async battleList() {
      const none = { actor: null, list: null, index: null, row: null, offset: null, column: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === BATTLE_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in battle' };
      const w = await read(['battleMenuWidget']);
      if (!w.values) return fail(w);
      const list = BATTLE_LIST_OF_WIDGET[w.values.battleMenuWidget] ?? null;
      if (!w.confirmed || list === null) return { value: none, confirmed: w.confirmed };
      const one = async (name) => {
        if (entries.get(name)?.status !== 'confirmed') return null;
        const r = await read([name]);
        return r.values && r.confirmed ? r.values[name] : null;
      };
      const a = await one('battleActor');
      const actor = a !== null && a <= 2 ? a : null;
      if (actor === null) return { value: { ...none, list }, confirmed: true };
      const [rowName, offsetName, columnName] = list === 'magic'
        ? [`battleMagicRow${actor}`, `battleMagicOffset${actor}`, `battleMagicColumn${actor}`]
        : [`battleItemRow${actor}`, `battleItemScroll${actor}`, null];
      const row = await one(rowName);
      const offset = await one(offsetName);
      const column = columnName ? await one(columnName) : null;
      const index = battleListIndex(list, { row, offset, column: columnName ? column : 0 });
      return { value: { actor, list, index, row, offset, column }, confirmed: true };
    },

    /**
     * #253 part 2: the entries the open list offers. list 'magic' or 'item',
     * actor the party slot (0-2). { value: [entries] } as
     * semantic/battle-lists.js battleListEntries: [{ index, id }] for Magic
     * (party slot `actor`'s battleMagicId), [{ index, count, item }] for Item
     * (battleItemCount; item = that inventory slot's id from inventory(), or
     * null). Only confirmed entries are read; otherwise value is [] and
     * confirmed false.
     */
    async battleListEntries(list, actor) {
      if (!BATTLE_LISTS[list]) return { reason: 'unknown list' };
      if (!(Number.isInteger(actor) && actor >= 0 && actor <= 2)) return { reason: 'out of range' };
      const name = list === 'magic' ? `battleMagicId${actor}` : 'battleItemCount';
      const e = entries.get(name);
      if (!e || e.status !== 'confirmed') return { value: [], confirmed: false };
      const r = await readStrided(name);
      if (!r.values) return fail(r);
      if (list === 'magic') return { value: battleListEntriesOf('magic', { ids: r.values }), confirmed: true };
      const inv = await api.inventory();
      const inventory = inv.value && inv.confirmed ? inv.value : null;
      return { value: battleListEntriesOf('item', { counts: r.values, inventory }), confirmed: true };
    },

    /**
     * #117: the item inventory. { value: [{ slot, index, quantity, kind, number }] }
     * for each non-empty slot, in slot order (semantic/inventory.js
     * decodeItem). IDs only: names are game data.
     */
    async inventory() {
      const e = entries.get('inventorySlot');
      const r = await readRun('inventorySlot', 0, e?.count ?? 0);
      if (!r.values) return fail(r);
      const value = [];
      r.values.forEach((word, slot) => {
        const it = decodeItem(word);
        if (it) value.push({ slot, ...it });
      });
      return { value, confirmed: r.confirmed };
    },

    /**
     * #135: the game's Item screen. { value: { page, listRow, listOffset, targetSlot } }.
     * page: 'list' (choosing an item) or 'target' (choosing a party slot),
     * null on any other page or when the Item screen is not open. The Item
     * screen's variables live in a menu overlay and hold other data whenever
     * another page is loaded, so they are read only in a confirmed menu mode
     * while menuOverlay names the Item overlay. Every field is null unless
     * that chain and the field's own entry are confirmed.
     */
    async itemScreen() {
      const none = { page: null, listRow: null, listOffset: null, targetSlot: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_ITEM) return { value: none, confirmed: true, reason: 'not the Item screen' };
      const s = await read(['itemMenuScreen']);
      if (!s.values) return fail(s);
      const page = s.confirmed ? ITEM_PAGES[s.values.itemMenuScreen] ?? null : null;
      if (page === null) return { value: none, confirmed: s.confirmed };
      const one = async (name) => {
        const r = await read([name]);
        return r.values && r.confirmed ? r.values[name] : null;
      };
      const value = { page, listRow: null, listOffset: await one('itemListOffset'), targetSlot: null };
      if (page === 'list') value.listRow = await one('itemListRow');
      else value.targetSlot = await one('itemTargetSlot');
      return { value, confirmed: true };
    },

    /**
     * #257 part 2: the game's Save screen. { value: { page, state, cardRow,
     * fileRow, fileOffset, scrolling, confirmRow, mask } }. page is a
     * SAVE_PAGES name ('card', 'checking', 'file', 'confirm', 'saving',
     * 'format'), null when the Save screen is not open or the state is no
     * known page. The Save screen runs from the world map's menu with
     * gameState still world (#226) and from the field menu (gameState menu;
     * not measured, #131). Its variables live in the SAVEMENU overlay, so
     * they are read only while a confirmed gameState is world or menu and a
     * confirmed menuOverlay names the Save overlay (MENU_OVERLAY_SAVE). Each
     * field is null unless that chain and its own entry are confirmed; the
     * file cursors are null when out of range.
     */
    async saveScreen() {
      const none = { page: null, state: null, cardRow: null, fileRow: null, fileOffset: null, scrolling: null, confirmRow: null, mask: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      const gs = g.values.gameState;
      if (!(g.confirmed && (gs === WORLD_GAME_STATE || gs === MENU_GAME_STATE))) return { value: none, confirmed: g.confirmed, reason: 'not in a menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_SAVE) return { value: none, confirmed: true, reason: 'not the Save screen' };
      const st = await read(['saveScreenState']);
      if (!st.values) return fail(st);
      if (!st.confirmed) return { value: none, confirmed: false };
      const state = st.values.saveScreenState;
      const page = SAVE_PAGES[state] ?? null;
      if (page === null) return { value: { ...none, state }, confirmed: true, reason: 'unknown Save screen state' };
      const one = async (name) => {
        const r = await read([name]);
        return r.values && r.confirmed ? r.values[name] : null;
      };
      const value = { ...none, page, state, mask: await one('saveSlotMask') };
      if (page === 'card') value.cardRow = await one('saveCardRow');
      if (page === 'file' || page === 'confirm') {
        const row = await one('saveFileRow');
        const offset = await one('saveFileOffset');
        if (saveFileIndex(row, offset) !== null) { value.fileRow = row; value.fileOffset = offset; }
        value.scrolling = await one('saveFileScrolling');
      }
      if (page === 'confirm') value.confirmRow = await one('saveConfirmRow');
      return { value, confirmed: true };
    },

    /**
     * #121: is the game's Equip screen open? { value: { open } }. open is
     * true only in a confirmed menu mode while a confirmed menuOverlay names
     * the Equip overlay (MENU_OVERLAY_EQUIP); false when either says
     * otherwise. No Equip-screen cursor is read: none has a source yet
     * (notes/121-native-equip.md).
     */
    async equipScreen() {
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: { open: false }, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: { open: false }, confirmed: false };
      return { value: { open: o.values.menuOverlay === MENU_OVERLAY_EQUIP }, confirmed: true };
    },

    /**
     * #216: the Equip screen's cursors. { value: { slot, listRow, listOffset } }.
     * slot: 0 Weapon, 1 Armor, 2 Accessory. listRow (0-7) and listOffset
     * point at list entry listRow + listOffset while the list is open; no
     * page variable is read, so callers track whether the list is open. The
     * variables live in the Equip overlay, so they are read only in a
     * confirmed menu mode while a confirmed menuOverlay names the Equip
     * overlay. Each field is null unless that chain and its own entry are
     * confirmed, or when out of range.
     */
    async equipCursors() {
      const none = { slot: null, listRow: null, listOffset: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_EQUIP) return { value: none, confirmed: true, reason: 'not the Equip screen' };
      const r = await read(['equipSlotCursor', 'equipListRow', 'equipListOffset']);
      if (!r.values) return fail(r);
      const inRange = (v, hi) => (r.confirmed && Number.isInteger(v) && v >= 0 && v <= hi ? v : null);
      const value = {
        slot: inRange(r.values.equipSlotCursor, 2),
        listRow: inRange(r.values.equipListRow, 7),
        listOffset: inRange(r.values.equipListOffset, 0x7fff),
      };
      return { value, confirmed: r.confirmed };
    },

    /**
     * #244: the Materia screen's cursors. { value: { row, column, listRow,
     * listOffset } }. row: 0 weapon, 1 armor; column: the materia slot on
     * that row. listRow (0-9) and listOffset point at list entry listRow +
     * listOffset while the list is open; no page variable is read, so
     * callers track whether the list is open. The variables live in the
     * Materia overlay, so they are read only in a confirmed menu mode while
     * a confirmed menuOverlay names the Materia overlay. Each field is null
     * unless that chain and its own entry are confirmed, or when out of range.
     */
    async materiaCursors() {
      const none = { row: null, column: null, listRow: null, listOffset: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_MATERIA) return { value: none, confirmed: true, reason: 'not the Materia screen' };
      const r = await read(['materiaSlotRow', 'materiaSlotColumn', 'materiaListRow', 'materiaListOffset']);
      if (!r.values) return fail(r);
      const inRange = (v, hi) => (r.confirmed && Number.isInteger(v) && v >= 0 && v <= hi ? v : null);
      const value = {
        row: inRange(r.values.materiaSlotRow, 1),
        column: inRange(r.values.materiaSlotColumn, RECORD_WEAPON_MATERIA_SLOTS - 1),
        listRow: inRange(r.values.materiaListRow, 9),
        listOffset: inRange(r.values.materiaListOffset, 0x7fff),
      };
      return { value, confirmed: r.confirmed };
    },

    /**
     * #351: the Magic screen's cursors. { value: { category, spellColumn,
     * spellRow, spellOffset, target } }. category: the category row (0-2);
     * spellColumn (0-2) and spellRow (0-6) point at grid row spellRow +
     * spellOffset while the spell list is open; target: the party slot
     * (0-2) while choosing a target. No variable says which of these is
     * active, so callers track it. The variables live in the Magic overlay,
     * so they are read only in a confirmed menu mode while a confirmed
     * menuOverlay names the Magic overlay. Each field is null unless that
     * chain and its own entry are confirmed, or when out of range.
     */
    async magicCursors() {
      const none = { category: null, spellColumn: null, spellRow: null, spellOffset: null, target: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_MAGIC) return { value: none, confirmed: true, reason: 'not the Magic screen' };
      const r = await read(['magicCategoryCursor', 'magicSpellColumn', 'magicSpellRow', 'magicSpellOffset', 'magicTargetCursor']);
      if (!r.values) return fail(r);
      const inRange = (v, hi) => (r.confirmed && Number.isInteger(v) && v >= 0 && v <= hi ? v : null);
      const value = {
        category: inRange(r.values.magicCategoryCursor, 2),
        spellColumn: inRange(r.values.magicSpellColumn, MAGIC_SPELL_COLUMNS - 1),
        spellRow: inRange(r.values.magicSpellRow, MAGIC_SPELL_PAGE_ROWS - 1),
        spellOffset: inRange(r.values.magicSpellOffset, 0x7fff),
        target: inRange(r.values.magicTargetCursor, 2),
      };
      return { value, confirmed: r.confirmed };
    },

    /**
     * #352: the Magic screen for a native panel. { value: { open, member,
     * category, spellRow, spellOffset, spellColumn, target } }: open is true
     * while a confirmed menu mode shows the Magic overlay (#348); member is
     * the confirmed party pick (the slot the screen was opened for; read on
     * the Magic screen by save-boot-42f), and the cursors are
     * magicCursors()'s. No page variable is read (#352 save-boot-42a), so
     * callers track the page (semantic/magic-screen.js magicPageAfter).
     */
    async magicScreen() {
      const none = { open: false, member: null, category: null, spellRow: null, spellOffset: null, spellColumn: null, target: null };
      const c = await api.magicCursors();
      if (!c.value) return c;
      if (c.reason || c.confirmed !== true) return { value: none, confirmed: c.confirmed === true, ...(c.reason ? { reason: c.reason } : {}) };
      const p = await api.partyPick();
      const member = p.value !== null && p.value !== undefined && p.confirmed === true ? p.value : null;
      return { value: { open: true, member, ...c.value }, confirmed: true };
    },

    /**
     * #352: the spell ids of the Magic screen's list for party slot `member`
     * (g_ActiveCharacters[member].enabledMagic, list entry n = entry n; 0xFF =
     * none). { value: ids[] | null, confirmed }: null and confirmed false
     * unless that slot's entry is confirmed.
     */
    async magicSpells(member) {
      if (!(Number.isInteger(member) && member >= 0 && member <= 2)) return { value: null, confirmed: false, reason: 'out of range' };
      const name = `battleMagicId${member}`;
      const e = entries.get(name);
      if (!e || e.status !== 'confirmed') return { value: null, confirmed: false };
      const r = await readStrided(name);
      if (!r.values) return fail(r);
      return { value: r.values, confirmed: true };
    },

    /**
     * #391: the command IDs in party slot 0-2's battle command menu cells.
     * { value: [id|null × 16] }: cell n = column × 4 + row (column 0
     * confirmed in Tier 2, later columns not read; notes/391-battle-names.md);
     * 0xFF (no command) is null. Only a confirmed battleCommandId<slot> entry is
     * read; otherwise value null. A label is nameFor('command', id, tables).
     */
    async battleCommands(slot) {
      if (!(Number.isInteger(slot) && slot >= 0 && slot <= 2)) return { value: null, confirmed: false, reason: 'out of range' };
      const name = `battleCommandId${slot}`;
      const e = entries.get(name);
      if (!e || e.status !== 'confirmed') return { value: null, confirmed: false };
      const r = await readStrided(name);
      if (!r.values) return fail(r);
      return { value: r.values.map((id) => (id === BATTLE_COMMAND_NONE ? null : id)), confirmed: true };
    },

    /**
     * #391: the name bytes of the character in party slot 0-2, for
     * decodeFf7Text on the device: { value: Uint8Array(12) } (the record's
     * SavePartyMember.name, FF7 text ended by 0xFF). The bytes stay on the
     * device: never log, store or send them. Only a confirmed characterName
     * entry and a confirmed party slot are read; otherwise value null. An
     * empty slot gives reason 'empty slot', a character with no record of
     * its own (IDs 9-11) reason 'no record'.
     */
    async partyName(slot) {
      if (!(Number.isInteger(slot) && slot >= 0 && slot <= 2)) return { value: null, confirmed: false, reason: 'out of range' };
      const e = entries.get('characterName');
      if (!e || e.status !== 'confirmed') return { value: null, confirmed: false };
      const p = await read([`partySlot${slot}`]);
      if (!p.values) return fail(p);
      if (!p.confirmed) return { value: null, confirmed: false };
      const record = p.values[`partySlot${slot}`];
      if (record === PARTY_SLOT_EMPTY) return { value: null, confirmed: true, reason: 'empty slot' };
      if (record >= CHARACTER_RECORD_COUNT) return { value: null, confirmed: true, reason: 'no record' };
      const r = await readRun('characterName', record, CHARACTER_NAME_BYTES);
      if (!r.values) return fail(r);
      return { value: Uint8Array.from(r.values), confirmed: true };
    },

    /**
     * #354: the Status screen for a native panel. { value: { open, member } }:
     * open is true while a confirmed menu mode shows the Status overlay
     * (#353, menuOverlay 5); member is the party slot (0-2) the screen shows
     * (statusMember, #353 save-boot-43d to 43f), null unless that entry is
     * confirmed and in range. Overlay variable: read only while open.
     */
    async statusScreen() {
      const none = { open: false, member: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== MENU_OVERLAY_STATUS) return { value: none, confirmed: true, reason: 'not the Status screen' };
      const e = entries.get('statusMember');
      if (!e || e.status !== 'confirmed') return { value: { open: true, member: null }, confirmed: true };
      const r = await read(['statusMember']);
      if (!r.values) return fail(r);
      const v = r.values.statusMember;
      const member = r.confirmed && Number.isInteger(v) && v >= 0 && v <= 2 ? v : null;
      return { value: { open: true, member }, confirmed: true };
    },

    /**
     * #376: the Order screen. { value: { onOrderRow, cursor, rows } }.
     * onOrderRow: a confirmed menu mode with no overlay (menuOverlay 0) and
     * the main-menu cursor on the Order row; no byte says whether the party
     * column has the focus, so callers follow it (orderFocusAfter). cursor:
     * orderCursor (party slot 0-2), null when unconfirmed or out of range;
     * meaningful only while the party column has the focus. rows: the
     * characterRow value of each character record (0-8), null when that
     * read is unconfirmed or failed. value.onOrderRow false elsewhere.
     */
    async orderScreen() {
      const none = { onOrderRow: false, cursor: null, rows: null };
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: none, confirmed: g.confirmed, reason: 'not in menu' };
      const o = await read(['menuOverlay', 'menuCursor']);
      if (!o.values) return fail(o);
      if (!o.confirmed) return { value: none, confirmed: false };
      if (o.values.menuOverlay !== 0 || o.values.menuCursor !== ORDER_ROW) return { value: none, confirmed: true, reason: 'not on the Order row' };
      let cursor = null;
      const c = entries.get('orderCursor');
      if (c && c.status === 'confirmed') {
        const r = await read(['orderCursor']);
        if (!r.values) return fail(r);
        const v = r.values.orderCursor;
        cursor = r.confirmed && Number.isInteger(v) && v >= 0 && v < ORDER_SLOTS ? v : null;
      }
      const rr = await readStrided('characterRow');
      const rows = rr.values && rr.confirmed ? rr.values : null;
      return { value: { onOrderRow: true, cursor, rows }, confirmed: true };
    },

    /**
     * #215: the main menu's party pick, the party slot (0-2) whose screen a
     * member row (Equip) opens. { value: slot | null }. Read only in a
     * confirmed menu mode; it is checked in the party pick and on the Equip
     * screen, and may be stale elsewhere, so callers use it only there.
     * null when out of range or not in the menu.
     */
    async partyPick() {
      const g = await read(['gameState']);
      if (!g.values) return fail(g);
      if (!(g.confirmed && g.values.gameState === MENU_GAME_STATE)) return { value: null, confirmed: g.confirmed, reason: 'not in menu' };
      const r = await read(['partyPick']);
      if (!r.values) return fail(r);
      const v = r.values.partyPick;
      return { value: Number.isInteger(v) && v >= 0 && v < 3 ? v : null, confirmed: r.confirmed };
    },

    /**
     * #287: the menu window's corner colours, as the game draws them
     * (g_MenuColors). { value: [{ r, g, b } x 4] | null, confirmed }, corners
     * in MENU_COLOR_CORNERS order (top-left, top-right, bottom-left,
     * bottom-right). value is null unless the entry is confirmed, so callers
     * keep their default colours until Tier 2 has read the colours back.
     */
    async windowColors() {
      const r = await readRun('menuColors', 0, MENU_COLOR_BYTES);
      if (!r.values) return fail(r);
      if (!r.confirmed) return { value: null, confirmed: false };
      const value = decodeWindowColors(r.values);
      return { value, confirmed: value !== null };
    },

    /** #117: the materia inventory. { value: [{ slot, id, ap }] } for each non-empty slot, in slot order. */
    async materia() {
      const e = entries.get('materiaSlot');
      const r = await readRun('materiaSlot', 0, e?.count ?? 0);
      if (!r.values) return fail(r);
      const value = [];
      r.values.forEach((word, slot) => {
        const m = decodeMateria(word);
        if (m) value.push({ slot, ...m });
      });
      return { value, confirmed: r.confirmed };
    },

    /**
     * #117: the equipment of the character in party slot 0-2.
     * { value: { record, weapon, armor, accessory, weaponMateria, armorMateria } }:
     * weapon, armor and accessory are numbers within their kind (accessory
     * null for none); the materia lists hold one { id, ap } or null per slot.
     * An empty party slot gives value null with reason 'empty slot'; a
     * character without a record of its own (IDs 9-11) reason 'no record'.
     * confirmed: every read was a confirmed entry.
     */
    async equipment(slot) {
      if (!(Number.isInteger(slot) && slot >= 0 && slot <= 2)) return { value: null, confirmed: false, reason: 'out of range' };
      const p = await read([`partySlot${slot}`]);
      if (!p.values) return fail(p);
      const record = p.values[`partySlot${slot}`];
      if (record === PARTY_SLOT_EMPTY) return { value: null, confirmed: p.confirmed, reason: 'empty slot' };
      if (record >= CHARACTER_RECORD_COUNT) return { value: null, confirmed: p.confirmed, reason: 'no record' };
      const eq = await read(['characterWeapon', 'characterArmor', 'characterAccessory'], record);
      if (!eq.values) return fail(eq);
      const wm = await readRun('characterWeaponMateria', record, RECORD_WEAPON_MATERIA_SLOTS);
      if (!wm.values) return fail(wm);
      const am = await readRun('characterArmorMateria', record, RECORD_ARMOR_MATERIA_SLOTS);
      if (!am.values) return fail(am);
      const acc = eq.values.characterAccessory;
      return {
        value: {
          record,
          weapon: eq.values.characterWeapon,
          armor: eq.values.characterArmor,
          accessory: acc === ACCESSORY_NONE ? null : acc,
          weaponMateria: wm.values.map(decodeMateria),
          armorMateria: am.values.map(decodeMateria),
        },
        confirmed: p.confirmed && eq.confirmed && wm.confirmed && am.confirmed,
      };
    },

    /**
     * #112: what is around the player in a settled field: semantic/nearby.js
     * nearbyFrom's list ({ kind: 'npc'|'exit'|'unknown', dx, dy, inRange, ... },
     * nearest first; 'save' is not reported yet). Outside a settled field
     * (gameState not field, or g_IsFieldLoading not 2) value is [] with
     * reason 'not in field'. confirmed: every entry read is confirmed (none
     * of #112's are yet: notes/112-field-interactables.md).
     */
    async nearby() {
      const g = await read(['gameState', 'fieldLoading']);
      if (!g.values) return fail(g);
      if (g.values.gameState !== FIELD_GAME_STATE || g.values.fieldLoading !== FIELD_SETTLED) {
        return { value: [], confirmed: g.confirmed, reason: 'not in field' };
      }
      const c = await read(['playerModel', 'fieldModelCount']);
      if (!c.values) return fail(c);
      const { playerModel: p, fieldModelCount: n } = c.values;
      if (!(n >= 1 && n <= 16 && p >= 0 && p < n)) return { value: null, confirmed: false, reason: 'out of range' };
      const m = await readArrays(['fieldX', 'fieldY', 'fieldZ', 'fieldDir', 'fieldSolidRange', 'fieldTalkOff', 'fieldTalkRange'], n);
      if (!m.values) return fail(m);
      const v = m.values;
      const models = v.fieldX.map((x, i) => ({
        x: fieldUnits(x), y: fieldUnits(v.fieldY[i]), z: fieldUnits(v.fieldZ[i]), talkOff: v.fieldTalkOff[i] !== 0, talkRange: v.fieldTalkRange[i],
      }));
      const player = { ...models[p], dir: v.fieldDir[p], solidRange: v.fieldSolidRange[p], model: p };
      const t = await read(['fieldTriggers']);
      if (!t.values) return fail(t);
      const at = t.values.fieldTriggers + FIELD_GATEWAYS.offset;
      const len = FIELD_GATEWAYS.count * FIELD_GATEWAYS.size;
      if (!(at >= RAM_START && at + len <= RAM_END)) return { value: null, confirmed: false, reason: 'out of range' };
      let bytes;
      try {
        bytes = await backend.readMem(at, len);
      } catch {
        return fail({ reason: 'read failed' });
      }
      if (!bytes || bytes.length !== len) return fail({ reason: 'read failed' });
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const gateways = [];
      for (let i = 0; i < FIELD_GATEWAYS.count; i++) {
        const o = i * FIELD_GATEWAYS.size;
        const s16 = (k) => view.getInt16(o + 2 * k, true);
        gateways.push({ x1: s16(0), y1: s16(1), z1: s16(2), x2: s16(3), y2: s16(4), z2: s16(5), to: view.getUint16(o + FIELD_GATEWAYS.to, true) });
      }
      return { value: nearbyFrom({ player, models, gateways }), confirmed: g.confirmed && c.confirmed && m.confirmed && t.confirmed };
    },

    /** { value: [hp, hp, hp] } for party slots 0 to 2 (meaningless for an empty slot: see party()) */
    async partyHp() {
      const r = await read(['partyHp0', 'partyHp1', 'partyHp2']);
      return r.values ? { value: [r.values.partyHp0, r.values.partyHp1, r.values.partyHp2], confirmed: r.confirmed } : fail(r);
    },
  };
  return api;
}

/**
 * Hash the boot executable of an opened ISO and build the layer: the gate
 * as the app uses it. A disc that can't be read leaves the layer off.
 */
export async function activateSemantic({ iso, backend, table = ADDRESS_TABLE }) {
  let exeSha1 = null;
  try {
    exeSha1 = await bootExeSha1(iso);
  } catch {
    // unreadable disc: the layer stays off
  }
  return createSemantic({ backend, exeSha1, table });
}
