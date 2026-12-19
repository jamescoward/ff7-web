// The address table: where the game keeps the state the semantic layer
// reads, with provenance. Original project code, GPL-2.0-or-later; the
// entries are facts (addresses, layouts) cited from public references, with
// no code copied from them.
//
// Every entry says:
//   name     what the readers call it
//   address  PS1 main-RAM address (KSEG0, 0x80000000..0x801FFFFF), or null
//            when no candidate is known yet. Nothing here is invented: a
//            null entry makes its reader answer "no address".
//   type     u8 | s8 | u16 | s16 | u32 | s32 (little endian)
//   meaning  one line on what the value is
//   source   where the claim comes from (repo note or issue, plus the
//            reference it cites)
//   status   "hypothesis", or "confirmed" together with `scenario`, the Tier 2
//            scenario file that confirmed it (harness/scenarios/...)
//   exe      SHA-1 of the boot executable the address applies to
//   stride, count  optional, together: the entry is an array of `count`
//            elements, element i at address + i * stride (address is element
//            0). Readers that index one say which index they read; status
//            applies to the layout, and a reader's confirmation also depends
//            on how it chose the index (#99)
//   values   optional: raw value -> label, for enumerations
//   confirmedValues  optional, on a confirmed enumeration: raw value -> the
//            Tier 2 scenario that observed it. Labels not listed here are
//            still hypotheses, even though the address is confirmed
//
// Reference for the hypotheses: Xeeynamo/ff7-decomp (AGPL; reference only,
// cited by commit, no code copied) and the ff7-mods flat wiki, as already
// recorded in notes/36-disc-boot.md and notes/32-save-format.md.
//
// Changing an entry to "confirmed" needs a Tier 2 scenario that checks it
// (issues #76 to #78). #76 confirmed gameState (field, battle, menu),
// prevGameState and movieFrame (notes/76-confirm-mode.md). #77 confirmed
// fieldId, fieldX, fieldY and fieldLoading (notes/77-field-position.md). #99
// added playerModel and made fieldX/fieldY arrays over the field models
// (notes/99-player-model.md). #78
// confirmed menuCursor, partySlot0..2 and partyHp0 (notes/78-menu-party.md);
// #101 confirmed partyHp1 and partyHp2 and saw slots 1 and 2 hold Barret and
// Tifa (notes/101-barret-party.md). #237 confirmed fieldZ, fieldTalkOff and
// fieldTalkRange at the mds7st1 talk (notes/237-talk-rule.md).
//
// Caveat for every confirmed entry (#88): the scenarios run as a chain of
// snapshots kept in memory. On the disc a state restored from a kept snapshot
// is not byte-identical to running on, but reruns from the same snapshot are,
// so the determinism checks compare reruns from the same snapshot.

/** USA SCUS_941.63, the boot executable of FF7 (USA) disc 1: published SHA-1. */
export const EXE_USA_SHA1 = 'a95e8b16b97071203b953bb81a33980509262f30';

const DECOMP = 'Xeeynamo/ff7-decomp@9411173034bde2ae4c9b0312167e79c3645ca1be';
/** The decomp commit #130 read (include/game.h ActiveCharacterData, SavePartyMember; src/battle/battle.h BattleWork). */
const DECOMP_130 = 'Xeeynamo/ff7-decomp@d4db3de3c3aaf61269e048cf3f6a458996290de0';

/** g_ActiveCharacters: one ActiveCharacterData (0x440 bytes) per party slot (#78, #101). */
const ACTIVE_CHARACTERS = 0x8009d84c;
const ACTIVE_CHARACTER_SIZE = 0x440;

/**
 * g_BattleWork, the battle module's work area (only meaningful in battle):
 * 0x800F5BB8 as the decomp's config/symbols.battle.txt says. #130's attempt 1
 * ruled out 0x800f5bbc (config/sym_export_battle.us.txt): its limitBar never
 * read the described values and its gauges never moved.
 */
export const BATTLE_WORK = 0x800f5bb8;
const BATTLE_TURN_SIZE = 0x44; // BattleTurnWork; turn[i] for party slot i
const BATTLE_PARTY = 0x2a8; // BattleWork.party[3] (BattlePartyWork, 0x34 bytes)
const BATTLE_PARTY_SIZE = 0x34;

/** Savemap character records: nine of 0x84 bytes from savemap + 0x0054 (#130). */
export const SAVEMAP = 0x8009c6e4;
export const CHARACTER_RECORDS = SAVEMAP + 0x54;
export const CHARACTER_RECORD_SIZE = 0x84;
export const CHARACTER_RECORD_COUNT = 9;
/** #391: SavePartyMember.name, 12 bytes of FF7 text at record + 0x10. */
export const CHARACTER_NAME_BYTES = 12;
const SAVEMAP_NOTE = 'notes/32-save-format.md savemap layout (ff7-mods flat wiki)';

export const TYPES = Object.freeze({ u8: 1, s8: 1, u16: 2, s16: 2, u32: 4, s32: 4 });

/**
 * Raw `g_GameState` values (notes/36-disc-boot.md). Field, battle and menu are
 * confirmed (#76), world 3 and the motorcycle minigame 6 (#80), see
 * GAME_STATES_CONFIRMED. The other minigames (7-11, 14 in the decomp's
 * include/game.h) are not labelled yet, so they read 'unknown'. There is no
 * movie value: the field module plays movies, so g_GameState reads field
 * during one; movieFrame below tells a movie apart.
 */
const GAME_STATES = Object.freeze({ 1: 'field', 2: 'battle', 3: 'world', 5: 'menu', 6: 'minigame' });

/**
 * g_PrevGameState's labels: g_GameState's, plus 0 = none, which it holds from
 * a new game's start until the first mode change (#76, confirmed by #107).
 * g_GameState's own 0 (the title) stays unlabelled.
 */
const PREV_GAME_STATES = Object.freeze({ 0: 'none', ...GAME_STATES });

const SC = (name) => `harness/scenarios/${name}.json`;
const CAVEAT = 'chain of in-memory snapshots from reactor-entrance (#74); determinism = reruns from the same snapshot, not chain vs scratch (#88)';

/** Which Tier 2 scenario observed each confirmed g_GameState value (#76, #80). */
const GAME_STATES_CONFIRMED = Object.freeze({
  1: SC('reactor-mode-1-field'),
  2: SC('reactor-mode-4-battle'),
  3: SC('save-boot-7-world-kalm'),
  5: SC('reactor-mode-2-menu-open'),
  6: SC('save-boot-9-highway'),
});

/** Build a frozen table whose entries all apply to boot executable `exe`. */
export function makeTable(exe, entries) {
  const stamped = entries.map((e) => Object.freeze({ ...e, exe }));
  const names = new Set();
  for (const e of stamped) {
    if (names.has(e.name)) throw new Error(`duplicate address entry: ${e.name}`);
    names.add(e.name);
  }
  return Object.freeze({ exe, entries: Object.freeze(stamped) });
}

/**
 * Throw if a table breaks the rules above: a known type, an address in
 * KSEG0 RAM that fits its type (or null), a source, and confirmed entries
 * naming their scenario.
 */
export function validateTable(table) {
  if (!/^[0-9a-f]{40}$/.test(table.exe)) throw new Error('table exe must be a lower-case SHA-1');
  for (const e of table.entries) {
    const where = `entry ${e.name}`;
    if (e.exe !== table.exe) throw new Error(`${where}: exe differs from the table's`);
    if (!(e.type in TYPES)) throw new Error(`${where}: unknown type ${e.type}`);
    if ((e.stride === undefined) !== (e.count === undefined)) throw new Error(`${where}: stride and count go together`);
    if (e.stride !== undefined) {
      if (!Number.isInteger(e.stride) || e.stride < TYPES[e.type]) throw new Error(`${where}: stride must be an integer no smaller than the type`);
      if (!Number.isInteger(e.count) || e.count < 1) throw new Error(`${where}: count must be a positive integer`);
    }
    if (e.address !== null) {
      const last = e.address + ((e.count ?? 1) - 1) * (e.stride ?? 0);
      if (!Number.isInteger(e.address) || e.address < 0x80000000 || last + TYPES[e.type] > 0x80200000) {
        throw new Error(`${where}: address outside KSEG0 main RAM`);
      }
    }
    if (!e.meaning || !e.source) throw new Error(`${where}: meaning and source are required`);
    if (e.status === 'confirmed') {
      if (e.address === null) throw new Error(`${where}: confirmed without an address`);
      if (!e.scenario) throw new Error(`${where}: confirmed without the Tier 2 scenario that confirmed it`);
    } else if (e.status !== 'hypothesis') {
      throw new Error(`${where}: status must be hypothesis or confirmed`);
    }
  }
}

const ACTIVE_SOURCE = `${DECOMP_130} include/game.h (ActiveCharacterData, size 0x440) and src/main/1F6B4.c, src/main/17238.c (the load sets hp/mp from the record's current values and the maximums from its base values plus materia, at least 10, and writes them back to the record's hp_max/mp_max); ff7-flat-wiki Battle_Mechanics "Active Character Data" (+0x12 Max HP, +0x14 Current MP, +0x16 Max MP)`;
const BATTLE_SOURCE = `${DECOMP_130} src/battle/battle.h (BattleWork: turn[10] of BattleTurnWork, 0x44 bytes, then party[3] of BattlePartyWork, 0x34 bytes, at +0x2A8), src/battle/batini.c (battle start: atbGauge 0, limitBar = the record's limit bar), src/battle/battle.c (damage raises limitBar, at most 255), src/battle/batres.c (written back to the record when the battle ends); g_BattleWork in config/symbols.battle.txt (0x800F5BB8; config/sym_export_battle.us.txt says 0x800f5bbc)`;

/**
 * #130: MP, maximums, limit and ATB per party slot (notes/130-party-status.md).
 * The maximums, MP and record limits equal the values of a generated save with
 * author-chosen stats (save-boot-10a/b/c); the battle limitBar holds them at
 * battle start (save-boot-11a) and rises with damage (reactor-mode-4e); the
 * ATB gauges rise from battle init (save-boot-11b), and slot 0's empties when
 * a command is taken and fills again (reactor-mode-4d).
 */
const STATS_10 = ['save-boot-10a-party-stats-menu-slot0', 'save-boot-10b-party-stats-menu-slot1', 'save-boot-10c-party-stats-menu-slot2'];
const STAT_ENTRIES = [
  ...[0, 1, 2].flatMap((i) => [
    ['partyMaxHp', 0x12, 'max HP (baseHp: base HP plus materia; what the menu shows as the maximum)'],
    ['partyMp', 0x14, 'current MP'],
    ['partyMaxMp', 0x16, 'max MP (baseMp: base MP plus materia)'],
  ].map(([name, off, what]) => ({
    name: `${name}${i}`,
    address: ACTIVE_CHARACTERS + i * ACTIVE_CHARACTER_SIZE + off,
    type: 's16',
    meaning: `${what} of the character in party slot ${i} (g_ActiveCharacters[${i}] + 0x${off.toString(16).toUpperCase().padStart(3, '0')}). Meaningless for an empty slot: check partySlot${i}`,
    source: `${ACTIVE_SOURCE}. Tier 2 (#130): equals the author-chosen value in the field menu after loading harness/saves/disc1-md1stin-stats.json (party Cloud, Barret, Tifa, materia slots empty); a rerun matches${name === 'partyMp' ? '. MP also holds in a random battle (save-boot-11a)' : ''}`,
    status: 'confirmed',
    scenario: SC(STATS_10[i]),
  }))),
  ...[0, 1, 2].map((i) => ({
    name: `partyLimit${i}`,
    address: BATTLE_WORK + BATTLE_PARTY + i * BATTLE_PARTY_SIZE + 0x08,
    type: 'u16',
    meaning: `limit gauge of party slot ${i} in battle (g_BattleWork.party[${i}].limitBar, 0-255; 255 = limit break ready). Only meaningful in battle; outside it read characterLimit`,
    source: `${BATTLE_SOURCE}. Tier 2 (#130): 91 frames into a random battle it holds each slot's author-chosen limit bar (Cloud 100, Barret 50, Tifa 200; save-boot-11a); slot 0 rises over 1800 frames of the first guard battle while Cloud takes damage (reactor-mode-4e); a rerun matches`,
    status: 'confirmed',
    scenario: SC(i === 0 ? 'reactor-mode-4e-limit-damage' : 'save-boot-11a-stats-battle-limit'),
  })),
  ...[0, 1, 2].map((i) => ({
    name: `partyAtb${i}`,
    address: BATTLE_WORK + i * BATTLE_TURN_SIZE + 0x04,
    type: 'u16',
    meaning: `ATB gauge of party slot ${i} in battle (g_BattleWork.turn[${i}].atbGauge: 0 empty, 0xFFFF full; it fills over time and empties when a command is taken). Only meaningful in battle`,
    source: `${BATTLE_SOURCE}. Tier 2 (#130): ${i === 0 ? 'in the first guard battle it reads lower after Cloud takes Attack than before, and higher 90 frames later (reactor-mode-4d); g_ActiveCharacters[0].atbTimer (+0x18) moves the same way' : `in a random battle with party Cloud, Barret, Tifa it rises over the 240 frames after battle init (save-boot-11b), as g_ActiveCharacters[${i}].atbTimer (+0x18) does`}; a rerun matches`,
    status: 'confirmed',
    scenario: SC(i === 0 ? 'reactor-mode-4d-atb-command' : 'save-boot-11b-stats-battle-atb-slots'),
  })),
  {
    name: 'characterLimit',
    address: CHARACTER_RECORDS + 0x0f,
    type: 'u8',
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning: 'limit bar kept in each character record (0-255; 255 = limit break ready), indexed by record (0 Cloud, 1 Barret, 2 Tifa, 3 Aeris, 4 Red XIII, 5 Yuffie, 6 Cait Sith, 7 Vincent, 8 Cid). The battle works on its own copy (partyLimit) and writes it back here when it ends',
    source: `${DECOMP_130} include/game.h (SavePartyMember.limit_charge at +0x0F; Savemap.party at +0x54); ${SAVEMAP_NOTE}: "Character Record" +0x0F current limit bar. Tier 2 (#130): records 0, 1 and 2 hold the author-chosen limit bars after loading harness/saves/disc1-md1stin-stats.json (save-boot-10a/b/c); record 0 is unchanged during the first guard battle while the battle's copy rises (reactor-mode-4e)`,
    status: 'confirmed',
    scenario: SC(STATS_10[0]),
  },
];

/**
 * #108: message windows. g_WindowData is four WindowData records of 0x30
 * bytes from 0x80083274; window 0 is the one field and world scripts open
 * first (notes/108-dialogue-state.md). The field and world modules share it.
 */
const WINDOW_DATA = 0x80083274;
const WINDOW_SIZE = 0x30;
const WINDOW_SOURCE = `${DECOMP_130} config/symbols.main.us.txt (g_WindowData, size 0xC0), include/game.h (WindowData: pointerEnabled +0x1A, pointerY +0x26, state +0x2C; enum WindowState) and src/field/field_dialog.c (FieldDialogMessageUpdateStates, FieldDialogAskUpdateStates)`;

/** g_WindowData[i].state labels (include/game.h WindowState). */
const WINDOW_STATES = Object.freeze({
  0: 'closed', 1: 'show', 2: 'typing', 3: 'pause', 4: 'wait row', 5: 'unk5', 6: 'done', 7: 'closing',
  8: 'scroll row', 9: 'init next', 10: 'unkA', 11: 'pause scroll until ok', 12: 'scroll while ok',
  13: 'pause until ok', 14: 'wait next window',
});

/**
 * The states in which a window waits for Circle and nothing else moves it on
 * (field_dialog.c: each of these advances only on a Circle press).
 */
export const WINDOW_WAITING_STATES = Object.freeze([4, 6, 11, 13, 14]);
/** WSTATE_TXT_DONE: the text is shown; a choice window shows its pointer here. */
export const WINDOW_TXT_DONE = 6;
/** pointerY = line * 16 + 6 while a choice waits (FieldDialogAskUpdateStates). */
export const WINDOW_POINTER_Y0 = 6;
export const WINDOW_LINE_HEIGHT = 16;

const WINDOW_ENTRIES = [
  {
    name: 'dialogState',
    address: WINDOW_DATA + 0x2c,
    type: 's16',
    meaning: 'state of message window 0 (g_WindowData[0].state): 0 = closed; 1-14 open (2 typing, 6 text done and waiting for Circle, 7 closing; see WINDOW_STATES). dialogOpen = not 0; dialogWaiting = one of WINDOW_WAITING_STATES',
    source: `${WINDOW_SOURCE}. Tier 2 (#108, notes/108-dialogue-state.md): after a generated save loads into the world map outside Kalm (disc1-wm1-kalm), window 0 reads 0 on entry, opens 475 frames later, reads open but not 6 for 110 frames while its text types, then 6 (save-boot-12b); after one Circle press (held 4 frames) it leaves 6 and, with no further input, reads 0 (save-boot-12c); reruns match. #140 saw 6 there after 600 frames (save-boot-7h-world-kalm-window). Only 0 and 6 are confirmed values; the typing and closing values were not read individually`,
    status: 'confirmed',
    scenario: SC('save-boot-12b-dialog-world-open'),
    values: WINDOW_STATES,
    confirmedValues: Object.freeze({ 0: SC('save-boot-12c-dialog-world-circle'), 6: SC('save-boot-12b-dialog-world-open') }),
  },
  {
    name: 'dialogPointer',
    address: WINDOW_DATA + 0x1a,
    type: 'u8',
    meaning: 'pointerEnabled of message window 0: 1 while a choice window (the field script opcode ask) waits in state 6 for a pick; 0 for a plain message. It blinks while a window closes, so read it only in state 6. An ask enters state 6 with it still 0 and turns it on in the next frame, where Circle already picks: wait a few frames in state 6 before treating 0 as a plain message (#168)',
    source: `${WINDOW_SOURCE}. Tier 2 (#108): 0 in the plain message window of save-boot-12b (state 6). Tier 2 (#168, notes/168-choice-cursor.md, seventh budget): 1 in state 6 at a choice in window 0, reached from disc1-wm1-kalm by the world entry into field 335 and a routed talk to model 8 (save-boot-37a-choice-kalm-8); the same in window 2 at field 148's model 3 (save-boot-37a-choice-hall-3); reruns match`,
    status: 'confirmed',
    scenario: SC('save-boot-37a-choice-kalm-8'),
  },
  {
    name: 'dialogPointerY',
    address: WINDOW_DATA + 0x26,
    type: 's16',
    meaning: 'pointerY of message window 0: the chosen line * 16 + 6 while a choice waits (the line counts from the window\'s first line, so the first option is often line 1 under a question)',
    source: `${WINDOW_SOURCE}. Tier 2 (#168, notes/168-choice-cursor.md, seventh budget): at field 335 model 8's choice in window 0 it reads 22 (line 1) when the choice opens, 38 after one Down, and 22 again after Up; Circle then closes the window (save-boot-37a/b/c/d-choice-kalm-8). Window 2 at field 148's model 3 reads the same (save-boot-37a-d-choice-hall-3); reruns match`,
    status: 'confirmed',
    scenario: SC('save-boot-37b-choice-kalm-8'),
  },
  // #224: windows 1-3 (notes/224-window1-state.md). A field script names the
  // window it opens; #168 saw a message in window 1 with window 0 closed.
  ...[1, 2, 3].map((i) => ({
    name: `dialogState${i}`,
    address: WINDOW_DATA + i * WINDOW_SIZE + 0x2c,
    type: 's16',
    meaning: `state of message window ${i} (g_WindowData[${i}].state), with the same values as dialogState (window 0)`,
    values: WINDOW_STATES,
    ...(i === 1
      ? {
        source: `${WINDOW_SOURCE}. Tier 2 (#224, notes/224-window1-state.md): in mds7st1 (disc1-mds7st1), after Down 300 frames and one Circle press, it reads 6 28 frames later with window 0 at 0 and pointerEnabled 0, a plain message (save-boot-19a); one more Circle takes it out of 6 and it reads 0 three frames after (save-boot-19b); reruns match. With the walk alone and no Circle it stays 0, so the Circle talk opens it. Only 0 and 6 are confirmed values`,
        status: 'confirmed',
        scenario: SC('save-boot-19a-window1-open'),
        confirmedValues: Object.freeze({ 0: SC('save-boot-19b-window1-circle'), 6: SC('save-boot-19a-window1-open') }),
      }
      : {
        source: `${WINDOW_SOURCE}. Not seen open in Tier 2 (#168 and #224 read 0 in every diagnostic)`,
        status: 'hypothesis',
      }),
  })),
];

/**
 * #328: a waiting choice's option range. The window does not hold it; the
 * field script's ask opcode does. A script that opens a window records its
 * entity in g_WindowToEntity[window]; while an ask waits, that entity's
 * script position (g_FieldScriptPC[entity], an offset from g_FieldScripts)
 * stays on the opcode, and the opcode's parameters follow it: window at +2,
 * first at +4, last at +5 (Xeeynamo/ff7-decomp@d4db3de, reference only, no
 * code: src/field/field_opcodes.c OpcodeFuncAsk and its GET_PARAM_U8/PC_INC
 * macros; ff7-flat-wiki 48_ASK.md gives 0x48). FieldDialogAskUpdateStates
 * clamps the chosen line to first..last, so Down at last does nothing.
 * Only these numbers are read; no script text or message is.
 */
export const FIELD_ASK = Object.freeze({ opcode: 0x48, window: 2, first: 4, last: 5, size: 6 });
/** g_WindowToEntity[window] when no script owns the window. */
export const WINDOW_NO_ENTITY = 0xff;
/** g_FieldScriptPC has one u16 per script entity. */
export const FIELD_SCRIPT_ENTITIES = 48;

const FIELD_SCRIPT_SOURCE = `${DECOMP_130} config/symbols.main.us.txt (g_FieldScriptPC 0x800831FC, size 0x60; g_WindowToEntity 0x8008326C, size 4; g_FieldScripts 0x8009C6DC), include/game.h (u16 g_FieldScriptPC[48]; u8 g_WindowToEntity[4]; FieldScriptHeader* g_FieldScripts), src/field/field_opcodes.c (GET_PARAM_U8 reads g_FieldScripts + g_FieldScriptPC[g_CurrentEntity] + offset; OpcodeFuncAsk passes params 2-5 as window, message, first, last, and keeps the position while the choice waits) and src/field/field_dialog.c (opening a window sets g_WindowToEntity[window] = g_CurrentEntity; closing sets 0xFF)`;

const FIELD_SCRIPT_TIER2 = 'Tier 2 (#328, notes/328-choice-range.md): at #168\'s two choices (field 335 model 8 in window 0, field 148 model 3 in window 2), following g_WindowToEntity[window] -> g_FieldScriptPC -> g_FieldScripts + position inside the run, the byte there is 0x48 (ask), its window parameter is the window (0 and 2), first is 1 (the line the pointer opens on, pointerY 22) and last is 2; after five Down presses pointerY is 38 (line 2 = last) and a sixth Down leaves it unchanged (save-boot-38a/b-choice-range-kalm-8, -hall-3); reruns match';

const FIELD_SCRIPT_ENTRIES = [
  {
    name: 'windowEntity',
    address: 0x8008326c,
    type: 'u8',
    stride: 1,
    count: 4,
    meaning: 'the script entity that owns message window i (g_WindowToEntity[i]); 0xFF (WINDOW_NO_ENTITY) when none does. Indexes fieldScriptPc',
    source: `${FIELD_SCRIPT_SOURCE}. ${FIELD_SCRIPT_TIER2}`,
    status: 'confirmed',
    scenario: SC('save-boot-38a-choice-range-kalm-8'),
  },
  {
    name: 'fieldScriptPc',
    address: 0x800831fc,
    type: 'u16',
    stride: 2,
    count: FIELD_SCRIPT_ENTITIES,
    meaning: 'script position of each field script entity (g_FieldScriptPC[i]), a byte offset from fieldScripts. While an ask waits it is on the ask opcode (FIELD_ASK)',
    source: `${FIELD_SCRIPT_SOURCE}. ${FIELD_SCRIPT_TIER2}`,
    status: 'confirmed',
    scenario: SC('save-boot-38a-choice-range-kalm-8'),
  },
  {
    name: 'fieldScripts',
    address: 0x8009c6dc,
    type: 'u32',
    meaning: 'pointer to the current field\'s script section (g_FieldScripts); fieldScriptPc values are offsets from it. Only meaningful in a settled field',
    source: `${FIELD_SCRIPT_SOURCE}. ${FIELD_SCRIPT_TIER2}`,
    status: 'confirmed',
    scenario: SC('save-boot-38a-choice-range-kalm-8'),
  },
];

/**
 * The option range of an ask from the 6 bytes at its script position:
 * { first, last } when they are an ask (FIELD_ASK.opcode) for this window
 * with first <= last, else null. A pure function: no reads here.
 */
export function decodeAsk(bytes, win) {
  if (!bytes || bytes.length < FIELD_ASK.size) return null;
  if (bytes[0] !== FIELD_ASK.opcode || bytes[FIELD_ASK.window] !== win) return null;
  const first = bytes[FIELD_ASK.first];
  const last = bytes[FIELD_ASK.last];
  return first <= last ? { first, last } : null;
}

/** Message windows dialogue() may read, in order: window 0, then 1-3 (#224). */
export const DIALOG_STATE_ENTRIES = Object.freeze(['dialogState', 'dialogState1', 'dialogState2', 'dialogState3']);

/**
 * #110: the battle menu (notes/110-battle-input.md). Candidates from
 * Xeeynamo/ff7-decomp@d4db3de (reference only, no code copied):
 * config/symbols.battle.txt and src/battle/battle3.c, battle_private.h.
 */
const BATTLE_MENU_SOURCE = `${DECOMP_130} config/symbols.battle.txt (g_BattleMenuModalWidgetId 0x800F3896, g_BattleMenuPartySlot 0x800F38A0), src/battle/battle3.c (BattleMenuInit, BattleMenuUpdate, BattleMenuWidgetCommandReset, BattleMenuFindTargetCharacterIndex), src/battle/battle_private.h (BattleMenuSlot D_800F90B4[], 0x240 bytes per party slot), include/game.h (MenuTable: row at +0x0B)`;
/** g_BattleMenuModalWidgetId: the battle menu widget taking input. */
export const BATTLE_WIDGETS = Object.freeze({ '-1': 'none', 0: 'target', 1: 'command', 5: 'item', 6: 'magic' });
export const BATTLE_WIDGET_NONE = -1;
export const BATTLE_WIDGET_TARGET = 0;
export const BATTLE_WIDGET_COMMAND = 1;
/** #253: the Item list (29c, 29d) and the Magic list (29a, 29b), read in Tier 2; their handlers are still asm in the decomp. */
export const BATTLE_WIDGET_ITEM = 5;
export const BATTLE_WIDGET_MAGIC = 6;
const BATTLE_MENU_SLOTS = 0x800f90b4;
const BATTLE_LISTS_SOURCE = `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) src/battle/battle3.c (BattleMenuWidgetSubReset: table24 3 columns, 3 rows a page, 0x12 rows; BattleMenuWidgetInit: the widget at +0x12, 3 rows a page), src/battle/battle_private.h (BattleMenuSlot, BattleMenuWidget), include/game.h (MenuTable)`;
const LISTS_29A = 'save-boot-29a-battle-magic-cursor';
const LISTS_29D = 'save-boot-29d-battle-item-use';
const BATTLE_MENU_SLOT_SIZE = 0x240;
/** #391: g_ActiveCharacters[slot].commandMenu, 16 cells of 6 bytes (ActiveCharCommandMenu), id at +0. */
export const BATTLE_COMMAND_CELLS = 16;
export const BATTLE_COMMAND_NONE = 0xff;
/** Command IDs (decomp src/battle/battle_private.h: CMD_ATTACK 0x01, CMD_MAGIC 0x02, CMD_SUMMON 0x03, CMD_ITEM 0x04). */
export const BATTLE_COMMAND_IDS = Object.freeze({ attack: 1, magic: 2, summon: 3, item: 4 });
const BATTLE_COMMANDS_SOURCE = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code) include/game.h (ActiveCharacterData.commandMenu at +0x04C, ActiveCharCommandMenu 6 bytes, id at +0; NUM_BATTLE_COMMANDS 16), src/main/17238.c (SysCopyCommandToUnitStructure writes commandMenu[order].id; SysInitPlayerTempStat clears every id to 0xFF), src/battle/battle_private.h (CMD_ATTACK = 0x01; g_BattleCmdDefaults in src/battle/battle.c lists 0x01 CMD_ATTACK, 0x02 CMD_MAGIC, 0x03 CMD_SUMMON, 0x04 CMD_ITEM); ff7-mods/ff7-flat-wiki@6389365 docs/FF7/Battle/Battle_Mechanics.md (Active Character Data: 04Ch "Enabled Command Menu (16 entries of 6 bytes)")';

const BATTLE_MENU_ENTRIES = [
  {
    name: 'battleMenuWidget',
    address: 0x800f3896,
    type: 's16',
    meaning: 'battle menu widget taking input (g_BattleMenuModalWidgetId): -1 none (no command menu open), 1 the command menu, 0 target selection; other values are sub-menus (magic, item, ...) and stay unlabelled',
    source: `${BATTLE_MENU_SOURCE}. Tier 2 (#110, notes/110-battle-input.md): in the first guard battle it reads 1 once Cloud's ATB gauge fills (60 frames after the "battle" snapshot), 0 one frame after Circle on Attack (reactor-mode-4f), and -1 one frame after a second Circle takes Attack, still -1 10 frames later (reactor-mode-4h); in a random battle with party Cloud, Barret, Tifa it reads 1, 0, -1 and 1 again for the next member (save-boot-11c); reruns match. Tier 2 (#253, notes/253-battle-lists.md): Circle on the Magic command makes it read 6 while the Magic list is open (save-boot-29a), Circle on the Item command 5 while the Item list is open (save-boot-29c attempt 1, 29d)`,
    status: 'confirmed',
    scenario: SC('reactor-mode-4f-battle-command-right'),
    values: BATTLE_WIDGETS,
    confirmedValues: Object.freeze({ '-1': SC('reactor-mode-4h-battle-command-taken'), 0: SC('reactor-mode-4f-battle-command-right'), 1: SC('reactor-mode-4f-battle-command-right'), 5: SC(LISTS_29D), 6: SC(LISTS_29A) }),
  },
  {
    name: 'battleActor',
    address: 0x800f38a0,
    type: 'u8',
    meaning: 'party slot (0-2) whose battle command menu is shown (g_BattleMenuPartySlot). Meaningful only while battleMenuWidget is not -1',
    source: `${BATTLE_MENU_SOURCE}. Tier 2 (#110): 0 when Cloud's menu opens in the first guard battle (Cloud alone; reactor-mode-4f); with party Cloud, Barret, Tifa in a random battle, 30 frames after the first menu opens it reads more than it does 30 frames after the next menu opens (Attack taken in between), and then it reads 1 (save-boot-11c). #171 reads it directly: 2 30 frames after the first menu opens (save-boot-11d) and 1 30 frames after the next one (save-boot-11e); reruns match`,
    status: 'confirmed',
    scenario: SC('reactor-mode-4f-battle-command-right'),
  },
  ...[0, 1, 2].map((i) => ({
    name: `battleCommandRow${i}`,
    address: BATTLE_MENU_SLOTS + i * BATTLE_MENU_SLOT_SIZE + 0x0b,
    type: 'u8',
    meaning: `command menu cursor row of party slot ${i} (D_800F90B4[${i}].table00.row; 4 rows per column, 0 = the top row, Attack; a row with no command is skipped, so without materia Down goes from 0 to 3; the column is the byte before)`,
    source: i === 0
      ? `${BATTLE_MENU_SOURCE}. Tier 2 (#110): reads 0 when Cloud's menu opens in the first guard battle, 1 one frame after Down and 0 one frame after Up (reactor-mode-4f); a rerun matches`
      : `${BATTLE_MENU_SOURCE} (slot ${i} at + ${i} * 0x240). Tier 2 (#171, notes/171-battle-rows.md): with party Cloud, Barret, Tifa and no materia (stats-battle), 30 frames after slot ${i}'s command menu opens (${i === 2 ? 'the first menu' : 'the next menu, after Tifa takes Attack'}) it reads 0, one Down press makes it 3 (Attack to Item: without materia there is no Magic or Summon row, and the cursor skips them) and Up makes it 0 again, while the other slots' rows stay 0; a rerun matches`,
    status: 'confirmed',
    scenario: i === 0 ? SC('reactor-mode-4f-battle-command-right') : SC(i === 2 ? 'save-boot-11d-battle-command-rows' : 'save-boot-11e-battle-command-row-slot1'),
  })),
  ...[0, 1, 2].flatMap((i) => {
    const base = BATTLE_MENU_SLOTS + i * BATTLE_MENU_SLOT_SIZE;
    const magic = i === 0
      ? { status: 'confirmed', scenario: SC(LISTS_29A), evidence: `Tier 2 (#253, notes/253-battle-lists.md): Cloud alone with two magic materia (lists-battle); the Magic list opens at column 0, row 0, offset 0; Right, Right read column 1, 2; Left, Left 0; Down, Down row 1, 2; a third Down offset 1 with the row still 2; Up row 1; Up row 0; Up offset 0 (save-boot-29a); a rerun matches` }
      : { status: 'hypothesis', evidence: `slot ${i} at + ${i} * 0x240, as slot 0 (#253 confirmed slot 0 only)` };
    const item = i === 0
      ? { status: 'confirmed', scenario: SC(LISTS_29D), evidence: 'Tier 2 (#253, notes/253-battle-lists.md): the Item list opens at row 0, scroll 0; Down, Down read row 1, 2; a third Down scroll 1 with the row still 2 (save-boot-29c attempt 1; save-boot-29d attempt 3), and Circle, Circle there uses inventory slot 3 (its battle count 9 to 8, slots 0-2 unchanged); a rerun matches' }
      : { status: 'hypothesis', evidence: `slot ${i} at + ${i} * 0x240, as slot 0 (#253 confirmed slot 0 only)` };
    const s = (x) => ({ status: x.status, ...(x.scenario ? { scenario: x.scenario } : {}) });
    return [
      { name: `battleMagicColumn${i}`, address: base + 0x24 + 0x0a, type: 's8', meaning: `Magic list cursor column (0-2) of party slot ${i} (D_800F90B4[${i}].table24.column). The entry under the cursor is (battleMagicOffset + battleMagicRow) × 3 + battleMagicColumn = the enabledMagic slot. Meaningful only while battleMenuWidget reads 6`, source: `${BATTLE_LISTS_SOURCE}. ${magic.evidence}`, ...s(magic) },
      { name: `battleMagicRow${i}`, address: base + 0x24 + 0x0b, type: 's8', meaning: `Magic list cursor row on the page (0-2) of party slot ${i} (table24.row; 3 rows a page)`, source: `${BATTLE_LISTS_SOURCE}. ${magic.evidence}`, ...s(magic) },
      { name: `battleMagicOffset${i}`, address: base + 0x24 + 0x02, type: 's16', meaning: `Magic list scroll of party slot ${i}: the list row on the top visible row (table24.rowOffset)`, source: `${BATTLE_LISTS_SOURCE}. ${magic.evidence}`, ...s(magic) },
      { name: `battleItemRow${i}`, address: base + 0x12 + 0x0b, type: 's8', meaning: `Item list cursor row on the page (0-2) of party slot ${i} (D_800F90B4[${i}].widget.cursorRow). The entry under the cursor is battleItemScroll + battleItemRow = the inventory slot. Meaningful only while battleMenuWidget reads 5`, source: `${BATTLE_LISTS_SOURCE}. ${item.evidence}`, ...s(item) },
      { name: `battleItemScroll${i}`, address: base + 0x12 + 0x02, type: 's16', meaning: `Item list scroll of party slot ${i}: the entry on the top visible row (widget.scroll)`, source: `${BATTLE_LISTS_SOURCE}. ${item.evidence}`, ...s(item) },
      { name: `battleMagicId${i}`, address: 0x8009d84c + i * 0x440 + 0x108, type: 'u8', stride: 8, count: 54, meaning: `the spell id at each Magic list entry of party slot ${i} (g_ActiveCharacters[${i}].enabledMagic[n].id; slots follow attack ids; 0xFF = none)`, source: `${BATTLE_LISTS_SOURCE}; include/game.h (ActiveCharacterData +0x108, MagicRecord 8 bytes). ${i === 0 ? 'Tier 2 (#253): with materia 53 at AP 40000 (lists-battle) entries 0, 1, 2 read 0, 1, 2 and entry 3 reads 0xFF; Circle on entry 3 does nothing (attempt 1), and Circle, Circle on entry 0 casts spell 0: MP falls and HP rises (save-boot-29b, two runs). The field menu\'s Magic screen shows the same list (#352): with its list open, entries 0-3 read 0, 1, 2, 0xFF (save-boot-42d, two runs), and list entries 0 and 1 (one Right) each cast a healing spell (42b, 42c)' : 'Not read'}`, ...(i === 0 ? { status: 'confirmed', scenario: SC('save-boot-29b-battle-magic-cast') } : { status: 'hypothesis' }) },
    ];
  }),
  {
    name: 'battleItemCount',
    address: 0x801671b8 + 2,
    type: 'u8',
    stride: 6,
    count: 320,
    meaning: 'battle copy of each inventory slot\'s count (g_BattleItemList[n].count; entry n = inventory slot n; 0 = empty). Counts go back to the savemap when the battle ends',
    source: `${BATTLE_LISTS_SOURCE}; config/symbols.battle.txt (g_BattleItemList 0x801671B8), src/battle/battle.h (BattleItemEntry, 6 bytes, count at +2), src/battle/batini.c (BattleInitItemList copies inventory slot i to entry i). Tier 2 (#253): from the author-chosen inventory of lists-battle, entries 0-2 read 3, 2, 5; using Item list index 2 makes entry 2 read 4 on the first frame checked, entries 0 and 1 unchanged (save-boot-29d); a rerun matches`,
    status: 'confirmed',
    scenario: SC(LISTS_29D),
  },
  {
    name: 'battleTarget',
    address: 0x800f38a9,
    type: 'u8',
    meaning: 'target cursor during target selection: the battle unit index the cursor is on (the decomp numbers the party 0-2 and the enemies from 4; which value is which unit is not checked)',
    source: `${BATTLE_MENU_SOURCE}: D_800F38A9 (the targeting draw and the Circle check use bit D_800F38A9 of the target mask). Tier 2 (#110): in target selection in the first guard battle (two guards) it reads lower after Right than before (reactor-mode-4f; D_800F38A7 moved the same way); Down changed neither byte (attempt 1 diagnostic, removed). Only the direction was read, not which unit each value is`,
    status: 'confirmed',
    scenario: SC('reactor-mode-4f-battle-command-right'),
  },
  // #391 (notes/391-battle-names.md): the command ID in each battle menu cell.
  ...[0, 1, 2].map((i) => ({
    name: `battleCommandId${i}`,
    address: ACTIVE_CHARACTERS + i * ACTIVE_CHARACTER_SIZE + 0x4c,
    type: 'u8',
    stride: 6,
    count: BATTLE_COMMAND_CELLS,
    meaning: `the command ID in each command menu cell of party slot ${i} (g_ActiveCharacters[${i}].commandMenu[n].id; 16 cells of 6 bytes; 0xFF none). Cell n = column × 4 + row (battleCommandRow${i}; 4 rows a column): column 0 is confirmed (rows 0 and 3), later columns are not read. IDs: 1 Attack, 2 Magic, 3 Summon, 4 Item (BATTLE_COMMAND_IDS); the name is KERNEL.BIN section 17 entry n`,
    source: `${BATTLE_COMMANDS_SOURCE}. Tier 2 (#391, notes/391-battle-names.md; tier2 on PR #397 at b2dc4a6, IDs only): ${i === 0 ? 'in the first guard battle (Cloud alone) cells 0-4 read 1, 2, 0xFF, 4, 0xFF once the command menu opens (reactor-mode-4j); ' : ''}with party Cloud, Barret, Tifa and no materia (stats-battle) cells 0-4 of slot ${i} read 1, 0xFF, 0xFF, 4, 0xFF while Down moves slot 2's row from 0 to 3 (save-boot-49a; that one press does it is measured on the same boot point in the same Tier 2 run by save-boot-11d, #171), the rows #171 found Attack and Item on; reruns match. Cells past column 0 (n ≥ 4) were read only as 0xFF`,
    status: 'confirmed',
    scenario: SC(i === 0 ? 'reactor-mode-4j-battle-command-ids' : 'save-boot-49a-battle-command-ids'),
  })),
];

/**
 * #117: the item and materia inventories and each record's equipment, all
 * in the savemap (notes/117-inventory-equipment.md). A generated save with
 * author-chosen values (harness/saves/disc1-md1stin-inventory.json) loads,
 * and each value reads back in RAM in the field menu (save-boot-13a/b).
 * Encodings: semantic/inventory.js.
 */
const INVENTORY_SOURCE = `${DECOMP_130} include/game.h (SaveWork: inventory u16[320] at +0x4FC, materia s32[200] at +0x77C; SavePartyMember: weapon, armor, accessory at +0x1C-0x1E, materia_weapon[8] at +0x40, materia_armor[8] at +0x60); ${SAVEMAP_NOTE}: "Party Item stock", "Party Materia stock", "Character Record", "Save Item List", "Save Materia List"`;
const INV_13A = 'save-boot-13a-inventory-menu';
const INV_13B = 'save-boot-13b-equipment-menu';
/** Consecutive u32 materia slots per record from each of these entries. */
export const RECORD_WEAPON_MATERIA_SLOTS = 8;
export const RECORD_ARMOR_MATERIA_SLOTS = 8;

// The field menu's Item screen (#135). Its code and variables are an overlay
// the menu loads at 0x801D0000 when Item is chosen, so these addresses hold
// other data whenever the Item screen is not open: read them only in menu
// mode (gameState 5) after itemMenuScreen has been seen at a known value.
const ITEM_MENU_SOURCE = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.itemmenu.us.txt and src/menu/itemmenu.c (ITEMMENU_Init, ITEMMENU_Main); include/game.h MenuTable (size 0x12, rowOffset at +0x02, row at +0x0B)';
const ITEM_MENU_ENTRIES = [
  {
    name: 'itemMenuScreen',
    address: 0x801d3e48,
    type: 's32',
    meaning: 'Item screen page (g_ItemMenuCurrentScreen): 0 the Use/Arrange/Key Items tabs, 1 the item list (where opening Item starts), 2 an item chosen and a party member being picked, 3 key items, 4 and 5 arrange. Overlay variable: meaningless unless the Item screen is open',
    source: `${ITEM_MENU_SOURCE}. Tier 2 (#135): 1 after Item is chosen from the main menu (menu overlay id D_80062DD4 reads 1, overlays are read to 0x801D0000; save-boot-14a, 14c), 2 after Circle on a usable item (save-boot-14b), 0 (the tabs) after Cross on the list (save-boot-14d). Circle pressed 30 frames after the field menu opens is ignored; 60 frames works`,
    status: 'confirmed',
    scenario: SC('save-boot-14a-item-screen-open'),
    values: Object.freeze({ 0: 'tabs', 1: 'list', 2: 'target', 3: 'keyItems', 4: 'arrange', 5: 'arrangeCustom' }),
    confirmedValues: Object.freeze({ 0: SC('save-boot-14d-item-screen-cross'), 1: SC('save-boot-14a-item-screen-open'), 2: SC('save-boot-14b-item-use-plan') }),
  },
  {
    name: 'itemListRow',
    address: 0x801d3df9,
    type: 's8',
    meaning: 'Item screen list cursor, the row on the visible page (g_ItemMenuWidgets[1].row; 10 rows a page). The inventory slot under the cursor is itemListRow + itemListOffset',
    source: `${ITEM_MENU_SOURCE}: g_ItemMenuWidgets at 0x801D3DDC, entry 1 at +0x12. Tier 2 (#135): 0 when the list opens (save-boot-14a, 14c); two planned Downs read 1 then 2, and Circle then uses inventory slot 2 (save-boot-14b)`,
    status: 'confirmed',
    scenario: SC('save-boot-14b-item-use-plan'),
  },
  {
    name: 'itemListOffset',
    address: 0x801d3df0,
    type: 's16',
    meaning: 'Item screen list scroll: the inventory slot on the top visible row (g_ItemMenuWidgets[1].rowOffset)',
    source: `${ITEM_MENU_SOURCE}. Tier 2 (#135): 0 when the list opens (save-boot-14c). Scrolling is not checked`,
    status: 'confirmed',
    scenario: SC('save-boot-14c-item-screen-press'),
  },
  {
    name: 'itemTargetSlot',
    address: 0x801d3e0b,
    type: 's8',
    meaning: 'Item screen party cursor on the target page (itemMenuScreen 2): the party slot an item is used on (g_ItemMenuWidgets[2].row, 3 rows)',
    source: `${ITEM_MENU_SOURCE}: entry 2 at +0x24. Tier 2 (#135): 0 on the target page; one planned Down reads 1, and Circle then raises party slot 1's HP (save-boot-14b)`,
    status: 'confirmed',
    scenario: SC('save-boot-14b-item-use-plan'),
  },
];

// The menu's overlay bookkeeping (#135 part 2): which menu overlay was last
// asked for. The native Item screen is shown only while it names the Item
// overlay, so the overlay variables above are never read for another page.
/** menuOverlay value for the Item screen (ITEMMENU_Init is entry 1 of the init table). */
export const MENU_OVERLAY_ITEM = 1;
/**
 * menuOverlay value for the Equip screen (#121; enum YamadaOvl,
 * YAMA_EQIPMENU_EQUIP). Circle on the main menu's Equip row first picks a
 * party member (the id stays 0, save-boot-15a); the next Circle asks for 4.
 */
export const MENU_OVERLAY_EQUIP = 4;
/**
 * menuOverlay value for the Materia screen (#241; enum YamadaOvl,
 * YAMA_EQIPMENU_MATERIA). As for Equip, Circle on the Materia row first picks
 * a party member; the next Circle asks for 3 (save-boot-22a).
 */
export const MENU_OVERLAY_MATERIA = 3;
/**
 * menuOverlay value for the Magic screen (#348): enum YamadaOvl, main-menu
 * order (Magic is row 1). As for Materia and Equip, Circle on the Magic row
 * first picks a party member; the next Circle asks for 2 (save-boot-39a,
 * ovl_wait 61), and three more Circles cast spell 0 on Cloud (39b).
 */
export const MENU_OVERLAY_MAGIC = 2;
/**
 * menuOverlay value for the Status screen (#353): enum YamadaOvl, main-menu
 * order (Status is row 4; YAMA_STATMENU). As for Magic, Materia and Equip,
 * Circle on the Status row first picks a party member; the next Circle asks
 * for 5 (save-boot-43a, ovl_wait 61). A read-only screen: the savemap sample
 * is unchanged and a rerun matches.
 */
export const MENU_OVERLAY_STATUS = 5;
/**
 * menuOverlay value for the Limit screen (#355): enum YamadaOvl, main-menu
 * order (Limit is row 6; YAMA_LIMTMENU). As for Status, Circle on the Limit
 * row first picks a party member; the next Circle asks for 7
 * (save-boot-44a, ovl_wait 61). The Order row (row 5) asks for no overlay:
 * menuOverlay stays 0 while Order changes a member's row (44b).
 */
export const MENU_OVERLAY_LIMIT = 7;
// The Equip screen (#216). The EQIPMENU overlay is not decompiled, so these
// have no source: they were found by track searches in the private eval
// (notes/216-equip-cursors.md) and sit like the Item overlay's MenuTables
// (0x12 bytes, rowOffset at +0x02, row at +0x0B): a slot table at 0x801D8AA0
// and a list table at 0x801D8AB2. Overlay variables: read them only while a
// confirmed menuOverlay names the Equip overlay.
const EQUIP_MENU_SOURCE = 'no source (EQIPMENU is not decompiled in Xeeynamo/ff7-decomp@33ce78c); found by track checks (#216): the only byte in the overlay area (0x801D0000 to the end of RAM) that followed the pad steps (save-boot-17a to 17c); layout as include/game.h MenuTable (size 0x12, rowOffset at +0x02, row at +0x0B)';
const EQUIP_MENU_ENTRIES = [
  {
    name: 'equipSlotCursor',
    address: 0x801d8aab,
    type: 's8',
    meaning: 'Equip screen slot cursor: 0 Weapon, 1 Armor, 2 Accessory (the row of the slot MenuTable at 0x801D8AA0). Overlay variable: meaningless unless menuOverlay names the Equip overlay',
    source: `${EQUIP_MENU_SOURCE}. Tier 2 (#216): 0 when the Equip screen opens; Down, Down, Up, Up read 1, 2, 1, 0 (save-boot-17a, 18a); it stays 0 in the Weapon list and after a weapon is equipped (save-boot-18b); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-18a-equip-slot-cursor'),
  },
  {
    name: 'equipListRow',
    address: 0x801d8abd,
    type: 's8',
    meaning: 'Equip screen list cursor, the row on the visible page (the row of the list MenuTable at 0x801D8AB2; 8 rows a page). The list entry under the cursor is equipListRow + equipListOffset. Meaningful only while the list is open; no page variable is read, so callers track it',
    source: `${EQUIP_MENU_SOURCE}. Tier 2 (#216): 0 when the Weapon list opens; Down, Down, Up, Up read 1, 2, 1, 0 (save-boot-17b); seven Downs read 1 to 7, and it stays 7 while the list scrolls (save-boot-18b); 0 on the slot page (save-boot-18a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-18b-equip-list-cursor'),
  },
  {
    name: 'equipListOffset',
    address: 0x801d8ab4,
    type: 's16',
    meaning: 'Equip screen list scroll: the list entry on the top visible row (rowOffset of the list MenuTable)',
    source: `${EQUIP_MENU_SOURCE}. Tier 2 (#216): 0 when the Weapon list opens; with 12 entries, Downs 8 and 9 read 1 and 2 (save-boot-17c, 18b), and Circle then equips the entry at index 9 (row 7 + offset 2), weapon 10 from inventory slot 9 (save-boot-18b); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-18b-equip-list-cursor'),
  },
];

// The Materia screen (#244). Same overlay file as Equip, same method: found
// by track searches in the private eval (notes/244-materia-cursors.md), and
// laid out as MenuTables (0x12 bytes, rowOffset at +0x02, row at +0x0B): a
// slot table at 0x801DF5A2 (column at +0x0A) and a list table at 0x801DF5C6.
// Overlay variables: read them only while a confirmed menuOverlay names the
// Materia overlay.
const MATERIA_MENU_SOURCE = 'no source (EQIPMENU is not decompiled in Xeeynamo/ff7-decomp@33ce78c); found by track checks (#244): the only byte in the overlay area (0x801D0000 to the end of RAM) that followed the pad steps (save-boot-24a to 24c); layout as include/game.h MenuTable (size 0x12, rowOffset at +0x02, row at +0x0B; the column at +0x0A is observed, not sourced)';
const MATERIA_MENU_ENTRIES = [
  {
    name: 'materiaSlotColumn',
    address: 0x801df5ac,
    type: 's8',
    meaning: 'Materia screen slot cursor, the column: the materia slot index on the selected row (+0x0A of the slot MenuTable at 0x801DF5A2). Overlay variable: meaningless unless menuOverlay names the Materia overlay',
    source: `${MATERIA_MENU_SOURCE}. Tier 2 (#244): 0 when the Materia screen opens; Right, Left read 1, 0 (save-boot-24a, 25a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-25a-materia-slot-cursor'),
  },
  {
    name: 'materiaSlotRow',
    address: 0x801df5ad,
    type: 's8',
    meaning: 'Materia screen slot cursor, the row: 0 weapon, 1 armor (the row of the slot MenuTable at 0x801DF5A2)',
    source: `${MATERIA_MENU_SOURCE}. Tier 2 (#244): 0 when the Materia screen opens; Down, Up read 1, 0 (save-boot-24a, 25a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-25a-materia-slot-cursor'),
  },
  {
    name: 'materiaListRow',
    address: 0x801df5d1,
    type: 's8',
    meaning: 'Materia list cursor, the row on the visible page (the row of the list MenuTable at 0x801DF5C6; 10 rows a page). The list entry under the cursor is materiaListRow + materiaListOffset. Meaningful only while the list is open; no page variable is read, so callers track it',
    source: `${MATERIA_MENU_SOURCE}. Tier 2 (#244): 0 when the list opens; Down, Down, Up, Up read 1, 2, 1, 0 (save-boot-24b); nine Downs read 1 to 9, and it stays 9 while the list scrolls (save-boot-25b); 0 on the slot page (save-boot-25a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-25b-materia-list-cursor'),
  },
  {
    name: 'materiaListOffset',
    address: 0x801df5c8,
    type: 's16',
    meaning: 'Materia list scroll: the list entry on the top visible row (rowOffset of the list MenuTable)',
    source: `${MATERIA_MENU_SOURCE}. Tier 2 (#244): 0 when the list opens; with 12 entries, Downs 10 and 11 read 1 and 2 (save-boot-24c, 25b), and Circle then takes the entry at index 11 (row 9 + offset 2), emptying inventory slot 11 (save-boot-25b); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-25b-materia-list-cursor'),
  },
];

// The Magic screen's cursors (#351). The Magic menu overlay is not
// decompiled in Xeeynamo/ff7-decomp@33ce78c, so they were found by track
// checks over the overlay window and confirmed by plain reads. Overlay
// variables: read them only while menuOverlay names the Magic overlay.
const MAGIC_MENU_SOURCE = 'no source (the Magic menu overlay is not decompiled in Xeeynamo/ff7-decomp@33ce78c); found by track checks (#351): the only byte in the overlay area (0x801D0000 to the end of RAM) that followed the pad steps (save-boot-40a to 40e); three consecutive MenuTables as include/game.h MenuTable (size 0x12, rowOffset at +0x02, row at +0x0B; the column at +0x0A is observed, not sourced): category at 0x801D2A7C, target at 0x801D2A8E, spell list at 0x801D2AA0';
/** Rows on one page of the Magic screen's spell list (#351 save-boot-40c: only the 7-row offset hypothesis matched). */
export const MAGIC_SPELL_PAGE_ROWS = 7;
/** Columns of the Magic screen's spell grid (#351 save-boot-40b, 41a: Right, Right read column 2). */
export const MAGIC_SPELL_COLUMNS = 3;
const MAGIC_MENU_ENTRIES = [
  {
    name: 'magicCategoryCursor',
    address: 0x801d2a87,
    type: 's8',
    meaning: 'Magic screen category cursor: the row of the category MenuTable at 0x801D2A7C (0 is the row the screen opens on; three rows). Overlay variable: meaningless unless menuOverlay names the Magic overlay',
    source: `${MAGIC_MENU_SOURCE}. Tier 2 (#351): 0 when the Magic screen opens; Down, Down, Up, Up read 1, 2, 1, 0, also onto rows the save has no materia for (save-boot-40a); Down, Up read 1, 0 (41a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-41a-magic-cursors'),
  },
  {
    name: 'magicTargetCursor',
    address: 0x801d2a99,
    type: 's8',
    meaning: 'Magic screen target cursor: the party slot a spell goes to (the row of the target MenuTable at 0x801D2A8E). Meaningful only while choosing a target; no page variable is read, so callers track it',
    source: `${MAGIC_MENU_SOURCE}. Tier 2 (#351): 0 after Circle picks the first spell; Down, Down, Up, Up read 1, 2, 1, 0 with three members (save-boot-40e); the planned move 0 to 1, then Circle, raises partyHp1 and lowers Cloud's MP with slots 0 and 2 unchanged (41b); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-41b-magic-cast-target'),
  },
  {
    name: 'magicSpellColumn',
    address: 0x801d2aaa,
    type: 's8',
    meaning: 'Magic screen spell cursor, the column (0-2) of the spell grid (+0x0A of the spell MenuTable at 0x801D2AA0). Meaningful only while the spell list is open',
    source: `${MAGIC_MENU_SOURCE}. Tier 2 (#351): 0 when the list opens; Right, Right, Left, Left read 1, 2, 1, 0 and stay 0 over Down, Up (save-boot-40b, 41a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-41a-magic-cursors'),
  },
  {
    name: 'magicSpellRow',
    address: 0x801d2aab,
    type: 's8',
    meaning: 'Magic screen spell cursor, the row on the visible page (0-6; the row of the spell MenuTable at 0x801D2AA0). The grid row under the cursor is magicSpellRow + magicSpellOffset',
    source: `${MAGIC_MENU_SOURCE}. Tier 2 (#351): 0 when the list opens; Down, Up read 1, 0 (save-boot-40b); six Downs read 1 to 6, and it stays 6 while the list scrolls (41a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-41a-magic-cursors'),
  },
  {
    name: 'magicSpellOffset',
    address: 0x801d2aa2,
    type: 's16',
    meaning: 'Magic screen spell list scroll: the grid row on the top visible row (rowOffset of the spell MenuTable). Typed s16 as MenuTable rowOffset; only its low byte was tracked and read (values 0-4)',
    source: `${MAGIC_MENU_SOURCE}. The 7-row offset search found two matches; this is the first, the one at +0x02 of the spell table (the second is unexplained, as in #216 and #244). Tier 2 (#351): 0 when the list opens; after d Downs it reads max(0, d - 6) for d up to 10 (save-boot-40c), and Downs 7 to 9 read 1 to 3 with the row at 6 (41a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-41a-magic-cursors'),
  },
];

// The Status screen's member (#353). The Status menu overlay is not
// decompiled in Xeeynamo/ff7-decomp@33ce78c, so it was found by a track
// check over the overlay window and confirmed by plain reads. Overlay
// variable: read it only while menuOverlay names the Status overlay.
const STATUS_MENU_ENTRIES = [
  {
    name: 'statusMember',
    address: 0x801d1e1c,
    type: 's8',
    meaning: 'Status screen member: the party slot (0-2) whose values the screen shows. R1 moves to the next member, L1 to the previous (wrapping from slot 0 to 2). Overlay variable: meaningless unless menuOverlay names the Status overlay. With an empty party slot, whether R1 and L1 skip it is not read',
    source: 'no source (the Status menu overlay is not decompiled in Xeeynamo/ff7-decomp@33ce78c); found by a track check (#353): the only byte in the overlay area (0x801D0000 to the end of RAM) that followed R1, R1, L1 as 0, 1, 2, 1 (save-boot-43b; Down and Up moved nothing, 43c). Tier 2 (#353, party Cloud, Barret, Tifa): one R1 from slot 0 reads 1 (save-boot-43d, a rerun matches); one L1 from slot 0 reads 2 (43e); the screen opened from party pick 2 reads 2 (43f)',
    status: 'confirmed',
    scenario: SC('save-boot-43d-status-r1-next'),
  },
];

/**
 * menuOverlay value for the Save screen (#257): enum YamadaOvl, YAMA_SAVEMENU
 * = 10 ("ids 1 to 10 follow the order of the main menu entries"; Save is
 * main-menu row 9). Tier 2 (#257): menuOverlay reads 10 one frame after
 * Circle on Save (save-boot-32a, 32b, 33a).
 */
export const MENU_OVERLAY_SAVE = 10;
// The Save screen (#257): the SAVEMENU overlay is decompiled, so these come
// from its source (reference only). `menus` (0x801E379C) holds two
// MenuTables: [0] the card choice (2 rows), [1] the file list (15 files, 3
// rows a page, scrolls, never wraps); a Yes/No table sits at 0x801E381A.
// Overlay variables: read them only while menuOverlay names the Save overlay.
const SAVE_MENU_SOURCE = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.savemenu.us.txt (menus = 0x801E379C, size 0x90), src/menu/savemenu.h (Menus: MenuTable D_801E379C[2] at +0x00, MenuTable D_801E3808[2] at +0x6C), src/menu/savemenu.c (SAVEMENU_HandleSave, func_801D05C0), src/menu/title.c (SaveHandleScrollCursor); include/game.h MenuTable (size 0x12, rowOffset at +0x02, scrolling at +0x08, row at +0x0B)';
const SAVE_MENU_ENTRIES = [
  {
    name: 'saveScreenState',
    address: 0x801e3850,
    type: 's32',
    meaning: 'Save screen state (D_801E3850): 0 choosing a card, 2 then 3 reading the card, 1 choosing a file, 7 the Yes/No prompt, 4 saving (10 frames, then back to 1 and the save is written), 6 the format prompt. Overlay variable: meaningless unless menuOverlay names the Save overlay',
    source: `${SAVE_MENU_SOURCE}: SAVEMENU_HandleSave's switch on D_801E3850; Tier 2 (#257): reads 0 300 frames after Circle on Save from the world map's menu (save-boot-33a), 1 after one Circle on card 1 (33b, 32a st1_wait 84), 7 after Circle on a file (32a/32b), and 1 again once the save is written`,
    status: 'confirmed',
    scenario: SC('save-boot-32a-save-file2'),
  },
  {
    name: 'saveCardRow',
    address: 0x801e37a7,
    type: 's8',
    meaning: 'Save screen card cursor: 0 memory card slot 1, 1 slot 2 (menus.D_801E379C[0].row; 2 rows that wrap). Overlay variable',
    source: `${SAVE_MENU_SOURCE}: func_801D05C0 sets table 0 to row 0, 2 rows, wrapModeY 1; Circle in state 0 reads the card in g_MemCardSlotStatus[row]; Tier 2 (#257): reads 0 on the card choice (save-boot-33a, 32a)`,
    status: 'confirmed',
    scenario: SC('save-boot-32a-save-file2'),
  },
  {
    name: 'saveFileRow',
    address: 0x801e37b9,
    type: 's8',
    meaning: 'Save screen file cursor on the page, 0-2 (menus.D_801E379C[1].row). The file is rowOffset + row (0-14 = files 1-15). Overlay variable',
    source: `${SAVE_MENU_SOURCE}: state 0's Circle sets table 1 to row 0, 3 rows a page, 15 rows, wrapModeY 0; state 4 saves file row + rowOffset; Tier 2 (#257): 0 when the list opens (33b); one Down reads 1 (32a); in 32b two Downs read 1, 2 and two more keep it at 2 while the offset scrolls`,
    status: 'confirmed',
    scenario: SC('save-boot-32b-save-file5-scroll'),
  },
  {
    name: 'saveFileOffset',
    address: 0x801e37b0,
    type: 's16',
    meaning: 'Save screen file list scroll: the file index on the top row, 0-12 (menus.D_801E379C[1].rowOffset). Overlay variable',
    source: `${SAVE_MENU_SOURCE}: SaveHandleScrollCursor: Down at row 2 starts a scroll while rowOffset < 12; Up at row 0 scrolls back while rowOffset > 0; Tier 2 (#257): 0 when the list opens (33b); in 32b Downs at row 2 read 1 then 2, and Circle then Yes saves file 5 (offset 2 + row 2)`,
    status: 'confirmed',
    scenario: SC('save-boot-32b-save-file5-scroll'),
  },
  {
    name: 'saveFileScrolling',
    address: 0x801e37b6,
    type: 's16',
    meaning: 'Save screen file list scroll animation (menus.D_801E379C[1].scrolling): 0 idle; non-zero while the list scrolls, when presses are ignored. Overlay variable',
    source: `${SAVE_MENU_SOURCE}: SaveHandleScrollCursor acts only while scrolling is 0, and state 1 takes Circle only while scrollAnimY is 0; Tier 2 (#257): reads 0 within 30 frames after each scroll in save-boot-32b, and Circle afterwards opens the Yes/No prompt`,
    status: 'confirmed',
    scenario: SC('save-boot-32b-save-file5-scroll'),
  },
  {
    name: 'saveConfirmRow',
    address: 0x801e3825,
    type: 's8',
    meaning: 'Save screen Yes/No cursor in state 7: 0 Yes (the default), 1 No (menus.D_801E3808[1].row). Overlay variable',
    source: `${SAVE_MENU_SOURCE}: state 1's Circle sets D_801E3808[1] to row 0, 2 rows, wrapModeY 1; Circle on row 0 goes to state 4 (save), row 1 back to state 1; Tier 2 (#257): reads 0 (Yes) when the prompt opens, and Circle there saves (save-boot-32a, 32b)`,
    status: 'confirmed',
    scenario: SC('save-boot-32a-save-file2'),
  },
  {
    name: 'saveSlotMask',
    address: 0x80062f3c,
    type: 'u16',
    meaning: 'Which FF7 files the Save screen found on the chosen card: bit N set when file N+1 (BASCUS-94163FF7-S0N+1) exists. Set when the card is read, and the saved file\'s bit is set after a save',
    source: 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.main.us.txt (g_SaveSlotMask = 0x80062F3C), src/menu/savemenu.c (GetSaveSlotMask; state 4 ORs in 1 << (row + rowOffset) after the write succeeds); Tier 2 (#257): reads 1 with only file 1 on the card (33a, 33b); after the save it reads 3 (file 2, save-boot-32a) or 17 (file 5, 32b) within 9 frames, while the card check finds exactly one slot written',
    status: 'confirmed',
    scenario: SC('save-boot-32a-save-file2'),
  },
];

const MENU_OVERLAY_ENTRIES = [
  {
    name: 'menuOverlay',
    address: 0x80062dd4,
    type: 'u32',
    meaning: 'the menu overlay id last asked for (D_80062DD4, set by SysMenuLoadMenuFileById): 1 = the Item screen; 2 = the Magic screen; 3 = the Materia screen; 4 = the Equip screen; 5 = the Status screen; 7 = the Limit screen; 10 = the Save screen; 0 back on the main menu, and on the Order screen, which loads no overlay',
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) src/main/1F6B4.c, src/main/ovl.c; the init table D_800493A8 has ITEMMENU_Init as entry 1. Tier 2 (#135): reads 1 one frame after Circle on the main menu's Item row (save-boot-14a, 14c) and still 1 on the Item screen's tab row after one Cross (14d); reads 0 after a second Cross returns to the main menu (14e) and after Circle on main-menu row 2 (14f), while itemMenuScreen holds stale or unrelated data (0, 0x43784343). Tier 2 (#121): one Circle on the Equip row (row 3) leaves it at 0, a party pick coming first (save-boot-15a); the next Circle, 60 frames later, makes it read 4 (YAMA_EQIPMENU_EQUIP in the decomp's enum YamadaOvl), and the Weapon slot and list then equip a spare weapon (15b, 15c). Tier 2 (#241): on the Materia row (row 2) the same Circle every 60 frames makes it read 3 (YAMA_EQIPMENU_MATERIA) at the second press (ovl_wait 61, save-boot-22a); Circle, Circle then moves inventory materia slot 0 into Cloud's weapon materia slot 0 (22b); a rerun matches. Tier 2 (#257): Circle on the world map menu's Save row (row 9) makes it read 10 (YAMA_SAVEMENU) one frame later (save-boot-32a, ovl_wait 1). Tier 2 (#348): on the Magic row (row 1) Circle every 60 frames makes it read 2 at the second press (ovl_wait 61, a party pick first; save-boot-39a), and three more Circles cast spell 0 on Cloud: HP up, MP down, a rerun matches (39b). Tier 2 (#353): on the Status row (row 4) Circle every 60 frames makes it read 5 (YAMA_STATMENU) at the second press (ovl_wait 61, a party pick first; save-boot-43a); party, HP, MP, an inventory slot and Cloud's weapon and materia are unchanged, and a rerun matches. Tier 2 (#355): on the Limit row (row 6) Circle every 60 frames makes it read 7 (YAMA_LIMTMENU) at the second press (ovl_wait 61, a party pick first; save-boot-44a), the same sample unchanged and a rerun matching; on the Order row (row 5) three Circles change Cloud's row while it stays 0 (44b, 44c): Order loads no overlay, so the enum's YAMA_CHNGMENU (6) is not Order's`,
    status: 'confirmed',
    scenario: SC('save-boot-14e-item-screen-cross-twice'),
    values: Object.freeze({ 0: 'other', 1: 'item', 2: 'magic', 3: 'materia', 4: 'equip', 5: 'status', 7: 'limit', 10: 'save' }),
    confirmedValues: Object.freeze({ 0: SC('save-boot-14e-item-screen-cross-twice'), 1: SC('save-boot-14a-item-screen-open'), 2: SC('save-boot-39a-magic-screen-open'), 3: SC('save-boot-22a-materia-screen-open'), 4: SC('save-boot-15b-equip-screen-open'), 5: SC('save-boot-43a-status-screen-open'), 7: SC('save-boot-44a-limit-screen-open'), 10: SC('save-boot-32a-save-file2') }),
  },
];

const INVENTORY_ENTRIES = [
  {
    name: 'inventorySlot',
    address: SAVEMAP + 0x4fc,
    type: 'u16',
    stride: 2,
    count: 320,
    meaning: 'item inventory slot (Savemap inventory[i]): quantity << 9 | item index (0-127 items, 128-255 weapons, 256-287 armor, 288-319 accessories); 0xFFFF = empty. semantic/inventory.js decodeItem',
    source: `${INVENTORY_SOURCE}. Tier 2 (#117): slots 0, 1, 2 and 319 hold the author-chosen words of harness/saves/disc1-md1stin-inventory.json in the field menu after the load (${INV_13A}); a rerun matches`,
    status: 'confirmed',
    scenario: SC(INV_13A),
  },
  {
    name: 'materiaSlot',
    address: SAVEMAP + 0x77c,
    type: 'u32',
    stride: 4,
    count: 200,
    meaning: 'materia inventory slot (Savemap materia[i]): AP << 8 | materia ID; ID 0xFF = empty. semantic/inventory.js decodeMateria',
    source: `${INVENTORY_SOURCE}. Tier 2 (#117): slots 0, 1 and 199 hold the author-chosen words in the field menu after the load (${INV_13A}); a rerun matches`,
    status: 'confirmed',
    scenario: SC(INV_13A),
  },
  ...[['characterWeapon', 0x1c, 'equipped weapon (0-127: weapon item index - 128)'], ['characterArmor', 0x1d, 'equipped armor (0-31: armor item index - 256)'], ['characterAccessory', 0x1e, 'equipped accessory (0-31: accessory item index - 288; 0xFF = none)']].map(([name, off, what]) => ({
    name,
    address: CHARACTER_RECORDS + off,
    type: 'u8',
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning: `${what} in each character record, indexed by record (0 Cloud ... 8 Cid)`,
    source: `${INVENTORY_SOURCE}. Tier 2 (#117): records 0 and 1 hold the author-chosen values in the field menu after the load (${INV_13B}${name === 'characterAccessory' ? '; record 1 holds 0xFF, none' : ''}); a rerun matches`,
    status: 'confirmed',
    scenario: SC(INV_13B),
  })),
  {
    name: 'characterName',
    address: CHARACTER_RECORDS + 0x10,
    type: 'u8',
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning: `the first byte of each character record's name (SavePartyMember.name, CHARACTER_NAME_BYTES = 12 bytes of FF7 text, 0xFF ends it), indexed by record (0 Cloud ... 8 Cid). Read the 12 bytes as a run from the record (readRun) and decode them on the device with decodeFf7Text; a name never leaves the device (#391)`,
    source: 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code) include/game.h (SavePartyMember: limit_charge at +0x0F, then u8 name[12] at +0x10, weapon at +0x1C); ff7-mods/ff7-flat-wiki@6389365 docs/FF7/Savemap.md (character record: name in FF Text format). Tier 2 (#391, notes/391-battle-names.md; tier2 on PR #397 at b2dc4a6): records 0, 1 and 2 (party Cloud, Barret, Tifa, stats-battle) each decode inside the run to a non-empty name that ends within the 12 bytes with no unknown byte (save-boot-49b, ff7Text checks; only pass or fail left the run), and record 0 in the first guard battle (reactor-mode-4j); reruns match',
    status: 'confirmed',
    scenario: SC('save-boot-49b-party-names'),
  },
  {
    name: 'characterRow',
    address: CHARACTER_RECORDS + 0x20,
    type: 'u8',
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning: 'battle row of each character record (SavePartyMember.order: 0xFF front row, 0xFE back row), indexed by record (0 Cloud ... 8 Cid). The Order screen toggles it: Circle on the Order row, Circle on a member, Circle on the same member again',
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) include/game.h (SavePartyMember.order at +0x20, "0xFF = front row, 0xFE back row"; Savemap.party at +0x54). Tier 2 (#355, notes/355-order-limit-screens.md): from harness/saves/disc1-md1stin-magic-party.json, the planned move to the main menu's Order row and three Circles 60 frames apart lower record 0's byte (front to back) to a value in 0xFE-0xFF while records 1 and 2, the party, HP, MP, an inventory slot and Cloud's gear are unchanged and menuOverlay stays 0 (save-boot-44b; a rerun matches); two more Circles raise it back to its value before Order (44c). Tier 2 (#376): Circle, Down, Circle, Circle lowers record 1's byte (Barret, front to back) while records 0 and 2 are unchanged (save-boot-45b; a rerun matches). Toggled for records 0 and 1 only. The byte itself never left the run`,
    status: 'confirmed',
    scenario: SC('save-boot-44b-order-row-toggle'),
  },
  {
    name: 'orderCursor',
    address: 0x8009a0f7,
    type: 's8',
    meaning: 'Order screen party cursor: the party slot (0-2) under the cursor once Circle on the main menu\'s Order row has entered the party column (the row of g_PartyMenuTables[2]). Down and Up move it and it wraps (Down from slot 2 reads 0); it also moves after a pick. Meaningful only while the party column of the Order screen has the focus, which no read tells; elsewhere it may hold a stale value (#78 read 0 in the main menu)',
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.main.us.txt (g_PartyMenuTables at 0x8009A0C8, three tables) and include/game.h (MenuTable, size 0x12, row at +0x0B): table 2's row. Tier 2 (#376, notes/376-native-order.md; harness/saves/disc1-md1stin-magic-party.json, party Cloud, Barret, Tifa): from the Order row, Circle, Down, Down, Up read 0, 1, 2, 1 after each press, and Down, Down more read 0 (save-boot-45e, a rerun matches); partyPick stays 0 throughout (45a); after Circle, Circle (pick Cloud), Down it reads 1 (45d); Circle, Down, Circle, Circle toggles Barret's row (45b)`,
    status: 'confirmed',
    scenario: SC('save-boot-45e-order-cursor-sequence'),
  },
  {
    name: 'limitCommandCursor',
    address: 0x801d2378,
    type: 's8',
    meaning: 'Limit screen opening cursor: a row of two entries (0 is the entry the screen opens on) moved by Right and Left, wrapping both ways; Down and Up do not move it. Laid out as the column (+0x0A) of a MenuTable at 0x801D236E (hypothesis). What the two entries are is not read. Overlay variable: meaningless unless menuOverlay names the Limit overlay (7)',
    source: 'no source (LIMTMENU is not decompiled in Xeeynamo/ff7-decomp@33ce78c); found by track checks (#377, notes/377-limit-screen.md): the only byte in the overlay area (0x801D0000 to the end of RAM) that followed Right, Right, Left, Left as 0, 1, 0, 1, 0 (save-boot-46b); Down, Down, Up, Up moved no byte through any searched sequence (46a). Tier 2 (#377): 0 when the Limit screen opens; Right, Right, Left, Left read 1, 0, 1, 0, each on the first frame after the press (save-boot-47a); a rerun matches',
    status: 'confirmed',
    scenario: SC('save-boot-47a-limit-command-cursor'),
  },
  ...[
    ['characterLimitLevel', 0x0e, 'u8', 'limit level of each character record (1-4; SavePartyMember +0x0E), indexed by record. Only the New Game value 1 is read; a change of level is not (#384)', 'the limit level (+0x0E) reads 1', 'save-boot-46c-limit-savemap-entries'],
    ['characterLimitLearned', 0x22, 'u16', 'learned limits of each character record (SavePartyMember.limit_learn, one bit per limit; bit 0 = the first level-1 limit), indexed by record. Only the New Game value 0x0001 is read; which bit is which other limit is not (#384)', 'the learned bits (+0x22, u16) read 0x0001', 'save-boot-46c-limit-savemap-entries'],
  ].map(([name, off, type, meaning, read, scenario]) => ({
    name,
    address: CHARACTER_RECORDS + off,
    type,
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning,
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) include/game.h (SavePartyMember; Savemap.party at +0x54); the wiki's "Character Record" agrees. Tier 2 (#377, notes/377-limit-screen.md): from harness/saves/disc1-md1stin-magic-party.json, whose generator writes neither field (so the New Game baseline's values), ${read} for records 0, 1 and 2 with the Limit screen open, unchanged since before it opened (${scenario}; a rerun matches), and two Circles on the screen change neither for record 0 (save-boot-46d). Checked against the expected New Game value, not an author-chosen one; the byte itself never left the run`,
    status: 'confirmed',
    scenario: SC(scenario),
  })),
  ...[['characterWeaponMateria', 0x40, 'weapon', RECORD_WEAPON_MATERIA_SLOTS], ['characterArmorMateria', 0x60, 'armor', RECORD_ARMOR_MATERIA_SLOTS]].map(([name, off, what, n]) => ({
    name,
    address: CHARACTER_RECORDS + off,
    type: 'u32',
    stride: CHARACTER_RECORD_SIZE,
    count: CHARACTER_RECORD_COUNT,
    meaning: `first of the ${n} ${what} materia slots of each character record (u32 each, consecutive; AP << 8 | ID, ID 0xFF = empty), indexed by record`,
    source: `${INVENTORY_SOURCE}. Tier 2 (#117): record 0's ${what} slots 0 and 1 hold the author-chosen words in the field menu after the load (${INV_13B}); a rerun matches`,
    status: 'confirmed',
    scenario: SC(INV_13B),
  })),
];

/**
 * #112: what is around the player (notes/112-field-interactables.md,
 * semantic/nearby.js). More of each FieldEntity (g_FieldEntity, 16 models of
 * 0x84 bytes from 0x80074EA4; PosX/PosY are fieldX/fieldY above), the
 * field's model count, and its gateways, which sit in the field file the
 * game loaded, behind the pointer g_FieldTriggers.
 */
const DECOMP_112 = 'Xeeynamo/ff7-decomp@2c9239a4da08f039b1dcd4a3c9c34fe3fe7287fe';
const FIELD_ENTITY = 0x80074ea4;
const FIELD_ENTITY_SIZE = 0x84;
const FIELD_STATE = 0x8009abf4;
const ENTITY_SOURCE = `${DECOMP_112} include/game.h (FieldEntity, size 0x84) and src/field/field_entity.c (FieldEntityCheckTalk: a Circle press talks to a model whose TalkOff is clear, within its TalkRange plus the player's SolidRange on the ground, within 256 in height, and faced within 64/256 of a turn)`;
/**
 * FieldTriggers.gateways (include/game.h): 12 FieldGateway records of 0x18
 * bytes at +0x38 of what g_FieldTriggers points to. Each starts with a line
 * (x1, y1, z1, x2, y2, z2, s16, field units) and has the field it leads to
 * at +0x12 (u16; GATEWAY_UNUSED 0x7FFF = unused slot).
 */
export const FIELD_GATEWAYS = Object.freeze({ offset: 0x38, size: 0x18, count: 12, to: 0x12 });

const FIELD_ENTRIES = [
  {
    name: 'fieldModelCount',
    address: FIELD_STATE + 0x28,
    type: 's16',
    meaning: 'number of field models in the current field (g_FieldState.modelCount): elements 0 .. this - 1 of the field model arrays are in use (at most 16)',
    source: `${DECOMP_112} config/symbols.main.us.txt (g_FieldState 0x8009ABF4) and include/game.h (FieldState: modelCount at +0x28, pcModelId at +0x2A); src/field/field_entity.c loops over it for talk and collision. g_FieldModelCount (0x8009C6C4, u8) is a second candidate. ${'Tier 2 (#112, notes/112-field-interactables.md): at md1stin from after-battle'} it reads 1..16, equals g_FieldModelCount, and g_PlayerModelId is below it (reactor-next-4-models); two runs agree`,
    status: 'confirmed',
    scenario: SC('reactor-next-4-models'),
  },
  {
    // #120 budget 4: the naming screen loads its overlay directly
    // (HandleNameMenu -> LoadMenuOvl), so menuOverlay does not change; this
    // byte is how the main loop knows which menu to run.
    name: 'fieldEventCmd',
    address: FIELD_STATE + 0x01,
    type: 'u8',
    meaning: 'the field\'s pending event command (g_FieldState.eventCmd, enum FieldEventCmd): with gameState menu (5), 6 = character name entry (eventCmdParam at +0x02 names the character), 7 = party select, 8 = shop, 9 = the main menu',
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.main.us.txt (g_FieldState 0x8009ABF4), include/game.h (FieldState: renderBuffer at +0, eventCmd at +1, eventCmdParam at +2; enum FieldEventCmd: EVTCMD_CHAR_NAME_ENTRY = 6), src/main/110B8.c (GAMESTATE_MENU dispatches on eventCmd to HandleNameMenu) and src/main/1F6B4.c (HandleNameMenu loads YAMA_NAMEMENU with LoadMenuOvl, not SysMenuLoadMenuFileById). #120 budget 4 (PR #197, tier2-eval 45823175785) read 6 on md1_1's naming screen. #289 confirms it (PR #294, Tier 2 on e8b2a4e): touch-s2n-naming-confirm reaches the naming screen through the gate scene (named = 929: the route's naming check, gameState 5 with this byte 6, first held at route frame 928), confirms the default name with NAMING_ACTIONS.useDefault (nleft = 179 frames), and ends in md1_2 in field mode with the byte no longer 6. Only value 6 is checked; the others are the reference's`,
    status: 'confirmed',
    scenario: SC('touch-s2n-naming-confirm'),
  },
  {
    name: 'fieldZ',
    address: FIELD_ENTITY + 0x14,
    type: 's32',
    stride: FIELD_ENTITY_SIZE,
    count: 16,
    meaning: 'field Z (height) position of each field model (g_FieldEntity[i].PosZ, raw units; >> 12 for field units)',
    source: `${ENTITY_SOURCE}: PosZ at +0x14. Tier 2 (#237, notes/237-talk-rule.md): in mds7st1 (disc1-mds7st1) after holding Down 300 frames, where Circle opens a message (#224's save-boot-19a), model 7 is the only model whose ground distance is below its TalkRange plus the player's SolidRange; its TalkOff reads 0; models 8 and 9 (TalkOff 0) are out of range, as models 4-6 were in #168, and models 1-3 have TalkOff set (#168); after half the walk no model is in range and Circle opens no window (save-boot-21c). Facing was not checked, and no address names the talker: the rule's prediction matches the game at one talk and one no-talk point. The distance, TalkOff and control readings agree over three runs; the exact height check (|dz| < 256) is newer and was first green on 9785d05; at that point the player is 224..239 field units (PosZ >> 12) above model 7, inside the 256 limit (save-boot-21a, exact in floored field units). Only one height difference was measured`,
    status: 'confirmed',
    scenario: SC('save-boot-21a-talk-rule-talker'),
  },
  {
    name: 'fieldDir',
    address: FIELD_ENTITY + 0x38,
    type: 'u8',
    stride: FIELD_ENTITY_SIZE,
    count: 16,
    meaning: 'facing of each field model (g_FieldEntity[i].Dir), in 1/256 turns: 64 more than the angle from +x towards +y (semantic/nearby.js directionTo)',
    source: `${ENTITY_SOURCE}: Dir at +0x38; FieldEntityDirByVec gives the convention. ${'Tier 2 (#112, notes/112-field-interactables.md): at md1stin from after-battle'}, element 0 (the player) reads 32..96 after holding right for 30 frames, when PosX rises (#77): +x is 64, as the convention says. Only that direction was checked; two runs agree`,
    status: 'confirmed',
    scenario: SC('reactor-next-4-models'),
  },
  {
    name: 'fieldSolidRange',
    address: FIELD_ENTITY + 0x6c,
    type: 'u16',
    stride: FIELD_ENTITY_SIZE,
    count: 16,
    meaning: 'collision radius of each field model (g_FieldEntity[i].SolidRange, field units); the player\'s is set from the field scale when the field loads, and gateways trigger within it',
    source: `${ENTITY_SOURCE}: SolidRange at +0x6C; FieldEntityInitPos sets the player's to 34 * scale >> 9, FieldEntityGatewayCheck compares the squared distance to a gateway line with it. ${'Tier 2 (#112, notes/112-field-interactables.md): at md1stin from after-battle'}, element 0 (the player) reads 1..255 (reactor-next-4-models); the value itself was not read; two runs agree`,
    status: 'confirmed',
    scenario: SC('reactor-next-4-models'),
  },
  {
    name: 'fieldTalkOff',
    address: FIELD_ENTITY + 0x5b,
    type: 'u8',
    stride: FIELD_ENTITY_SIZE,
    count: 16,
    meaning: 'non-zero when a field model can not be talked to (g_FieldEntity[i].TalkOff, set by the field script)',
    source: `${ENTITY_SOURCE}: TalkOff at +0x5B. Tier 2 (#237, notes/237-talk-rule.md): in mds7st1 (disc1-mds7st1) after holding Down 300 frames, where Circle opens a message (#224's save-boot-19a), model 7 is the only model whose ground distance is below its TalkRange plus the player's SolidRange; its TalkOff reads 0; models 8 and 9 (TalkOff 0) are out of range, as models 4-6 were in #168, and models 1-3 have TalkOff set (#168); after half the walk no model is in range and Circle opens no window (save-boot-21c). Facing was not checked, and no address names the talker: the rule's prediction matches the game at one talk and one no-talk point. The distance, TalkOff and control readings agree over three runs; the exact height check (|dz| < 256) is newer and was first green on 9785d05. Only 0 was seen on a model that talks; that a non-zero value blocks a talk is the reference's claim, not measured`,
    status: 'confirmed',
    scenario: SC('save-boot-21a-talk-rule-talker'),
  },
  {
    name: 'fieldTalkRange',
    address: FIELD_ENTITY + 0x6e,
    type: 'u16',
    stride: FIELD_ENTITY_SIZE,
    count: 16,
    meaning: 'talk radius of each field model (g_FieldEntity[i].TalkRange, field units)',
    source: `${ENTITY_SOURCE}: TalkRange at +0x6E. Tier 2 (#237, notes/237-talk-rule.md): in mds7st1 (disc1-mds7st1) after holding Down 300 frames, where Circle opens a message (#224's save-boot-19a), model 7 is the only model whose ground distance is below its TalkRange plus the player's SolidRange; its TalkOff reads 0; models 8 and 9 (TalkOff 0) are out of range, as models 4-6 were in #168, and models 1-3 have TalkOff set (#168); after half the walk no model is in range and Circle opens no window (save-boot-21c). Facing was not checked, and no address names the talker: the rule's prediction matches the game at one talk and one no-talk point. The distance, TalkOff and control readings agree over three runs; the exact height check (|dz| < 256) is newer and was first green on 9785d05`,
    status: 'confirmed',
    scenario: SC('save-boot-21a-talk-rule-talker'),
  },
  {
    name: 'fieldTriggers',
    address: 0x800716c4,
    type: 'u32',
    meaning: 'pointer to the current field\'s FieldTriggers (g_FieldTriggers), inside the field file loaded at 0x80115000; its gateways are FIELD_GATEWAYS. Only meaningful in a settled field',
    source: `${DECOMP_112} config/symbols.main.us.txt (g_FieldTriggers 0x800716C4), include/game.h (FieldTriggers, FieldGateway, LinePos), src/field/field_private.h (FieldDatHeader.triggers; field file at 0x80115000) and src/field/field_entity.c (FieldEntityGatewayCheck skips gateways whose fieldMapId is 0x7FFF). ${'Tier 2 (#112, notes/112-field-interactables.md): at md1stin from after-battle'} it points into 0x80115000..0x80127FFF; gateway 0's fieldMapId (+0x38 + 0x12) is md1_1 (0x75), the field #77's up-left walk leads to, and gateway 1's is not; both ends of gateway 0's line (x1, y1, x2, y2 at +0x38 + 0, 2, 6, 8) are left of the player's PosX >> 12 and above its PosY >> 12, the side that walk leaves by (reactor-next-3-exit-side, signs only); two runs agree. The z values were not checked`,
    status: 'confirmed',
    scenario: SC('reactor-next-3-exit-side'),
  },
];

/**
 * #287: the menu window's four corner colours (Config, "Window color"). The
 * game draws every menu and message window's background as a gradient over
 * g_MenuColors, 12 bytes: R, G, B for the top-left, top-right, bottom-left
 * and bottom-right corners. The savemap header holds the copy a save keeps;
 * a load copies it into g_MenuColors, and a save copies it back.
 */
const DECOMP_287 = 'Xeeynamo/ff7-decomp@33ce78c94021b2e1705785347da58a2ca30ba705 (reference only, no code)';
const MENU_COLOR_SOURCE = `${DECOMP_287} config/symbols.main.us.txt (g_MenuColors 0x80049208), include/game.h (NUM_MENU_COLOR 12, "4 corners x RGB"; SaveHeader.menu_color at +0x48, the header being 0x54 bytes), src/main/1CDA4.c (the window background is a POLY_G4 with vertices top-left, top-right, bottom-left, bottom-right coloured from g_MenuColors[0..2], [3..5], [6..8], [9..11]) and src/menu/savemenu.c (after a load g_MenuColors[i] = Savemap.header.menu_color[i]; a save copies them back)`;
/** Corners of the window gradient, in g_MenuColors order. */
export const MENU_COLOR_CORNERS = Object.freeze(['topLeft', 'topRight', 'bottomLeft', 'bottomRight']);
export const MENU_COLOR_BYTES = 12;
const MENU_COLOR_ENTRIES = [
  {
    name: 'menuColors',
    address: 0x80049208,
    type: 'u8',
    stride: 1,
    count: MENU_COLOR_BYTES,
    meaning: 'g_MenuColors: the colours the game draws window backgrounds with, R, G, B for the top-left, top-right, bottom-left and bottom-right corners (MENU_COLOR_CORNERS). Config edits these bytes; field scripts can too',
    source: `${MENU_COLOR_SOURCE}. Tier 2 (#287, notes/287-window-colors.md): after a generated save with four author-chosen corners (all 12 bytes distinct) loads at md1stin, all 12 bytes equal the save's, in order, and stay unchanged while the field menu opens (save-boot-33a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-33a-window-colors'),
  },
  {
    name: 'savemapMenuColors',
    address: SAVEMAP + 0x48,
    type: 'u8',
    stride: 1,
    count: MENU_COLOR_BYTES,
    meaning: 'the savemap header\'s copy of the window colours (SaveHeader.menu_color), in menuColors order. Written when the game saves; read menuColors for what is on screen',
    source: `${MENU_COLOR_SOURCE}; ${SAVEMAP_NOTE}. Tier 2 (#287): all 12 bytes equal the generated save's after the load and with the field menu open (save-boot-33a); a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-33a-window-colors'),
  },
];

export const ADDRESS_TABLE = makeTable(EXE_USA_SHA1, [
  {
    name: 'gameState',
    address: 0x8009c560,
    type: 's16',
    meaning: 'current game mode (g_GameState): field = 1, battle = 2, world map = 3, menu = 5, motorcycle minigame = 6 (confirmed); the other minigames (7-11, 14) are unlabelled. Reads field during a movie; reads 0 on the title',
    source: `${DECOMP} config/symbols.main.us.txt: g_GameState; values: notes/36-disc-boot.md. Tier 2 (#76, notes/76-confirm-mode.md): 1 at reactor-entrance, after closing the menu and after the first battle; 5 with the menu open; 2 in the first guard battle; 1 during the opening movie; ${CAVEAT}. Tier 2 (#80, notes/80-boot-catalogue.md): 3 for 690 frames after a generated save loads into the world map outside Kalm and outside Midgar; 6 for 600 frames after one loads into the motorcycle minigame, while its track position advances`,
    status: 'confirmed',
    scenario: SC('reactor-mode-1-field'),
    values: GAME_STATES,
    confirmedValues: GAME_STATES_CONFIRMED,
  },
  {
    name: 'prevGameState',
    address: 0x800965ec,
    type: 's16',
    meaning: 'the previous game mode (g_PrevGameState), same values as gameState, plus none = 0 before the first mode change of a new game',
    source: `${DECOMP} config/symbols.main.us.txt: g_PrevGameState; notes/36-disc-boot.md. Tier 2 (#76): 0 at reactor-entrance, field 1 in the menu and in battle, menu 5 after closing the menu, battle 2 after the battle; ${CAVEAT}. Tier 2 (#107): 0 at reactor-entrance is a check, not only a metric`,
    status: 'confirmed',
    scenario: SC('reactor-mode-3-menu-close'),
    values: PREV_GAME_STATES,
    confirmedValues: Object.freeze({ 0: SC('reactor-mode-1-field'), 1: SC('reactor-mode-2-menu-open'), 2: SC('reactor-mode-5-battle-end'), 5: SC('reactor-mode-3-menu-close') }),
  },
  {
    name: 'movieFrame',
    address: 0x80071740,
    type: 'u32',
    meaning: 'frame number of the playing movie (Stframe_no, the streaming library): it advances (15 a second) while a movie plays and holds its last value afterwards (1790 after the opening). It can read 0 on single frames during a movie, so judge over a window: a movie is playing when gameState is field and this value advances',
    source: `${DECOMP} config/symbols.main.us.txt: Stframe_no. Tier 2 (#76): 0 until the opening movie starts, 150 more after 10 s, 1790 at its end and unchanged at reactor-entrance; one 0 read mid-movie (attempt 1). The first candidate, g_MovieLock (0x800716CC), read 0 throughout the opening; ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('movie-2-playing'),
  },
  {
    name: 'fieldId',
    address: 0x8009a05c,
    type: 's16',
    meaning: 'current location (field ID, g_FieldCurrentMap); documented IDs 0x0000 to 0x0312 (ff7-flat-wiki Field_ID). It changes as soon as the player walks through an exit, before the new field has loaded (see fieldLoading)',
    source: `${DECOMP} config/symbols.main.us.txt and include/game.h: g_FieldCurrentMap. Tier 2 (#77, notes/77-field-position.md): md1stin (0x74) at reactor-entrance, md1_1 (0x75) after walking up-left off it, as the wiki documents; the savemap copy (0x8009C6E4 + 0x0B96) reads the same at md1stin. ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-field-1-id'),
  },
  {
    name: 'playerModel',
    address: 0x800965e0,
    type: 's16',
    meaning: 'field model index of the player (g_PlayerModelId): the element of fieldX/fieldY that is the player. Only 0 is confirmed (md1stin); another value is a hypothesis until a Tier 2 scenario sees it',
    source: `${DECOMP} config/symbols.main.us.txt: g_PlayerModelId. Tier 2: 0 at md1stin with model 0 the one that moves with the pad (#77, reactor-field-2-still; #38, save-boot-1-load), and 0 at nmkin_1 with model 0 moving under the pad and model 1 still (#99, save-boot-3-player-model-nmkin-1). #99 found no reachable state where it is not 0: Cloud or Barret leading, in md1stin, md1_1, md1_2, nmkin_1, md8_1, mds7st1 and mds7 (notes/99-player-model.md); ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-field-2-still'),
    values: Object.freeze({ 0: 'model 0' }),
    confirmedValues: Object.freeze({ 0: SC('save-boot-3-player-model-nmkin-1') }),
  },
  {
    name: 'fieldX',
    address: 0x80074eb0,
    type: 's32',
    stride: 0x84,
    count: 16,
    meaning: 'field X position of each field model (g_FieldEntity[i].PosX, raw units); element playerModel is the player. At md1stin (model 0) screen right raises it and left lowers it',
    source: `${DECOMP} config/symbols.main.us.txt (g_FieldEntity at 0x80074EA4; g_FieldModelAnimStatus follows 16 elements on) and include/game.h (FieldEntity, size 0x84, PosX at +0x0C). Tier 2 (#77), element 0: unchanged for 120 frames without input; +1 sign walking right and up, -1 walking left and down, in two runs; ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-field-3-walk-right'),
  },
  {
    name: 'fieldY',
    address: 0x80074eb4,
    type: 's32',
    stride: 0x84,
    count: 16,
    meaning: 'field Y position of each field model (g_FieldEntity[i].PosY, raw units); element playerModel is the player. At md1stin (model 0) screen up raises it and down lowers it',
    source: `${DECOMP} include/game.h (FieldEntity, size 0x84, PosY at +0x10). Tier 2 (#77), element 0: unchanged for 120 frames without input; +1 sign walking up, -1 walking down, in two runs; ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-field-5-walk-up'),
  },
  {
    name: 'fieldLoading',
    address: 0x800965e8,
    type: 's16',
    meaning: 'field load state (g_IsFieldLoading): 2 in a settled field; another value (1 was seen) while a field loads. The field ID changes first and the load starts later (114 frames later at md1stin -> md1_1), so 2 alone does not mean loaded: a field is loaded when, after the field ID changed, this has left 2 and read 2 again (gameState field)',
    source: `${DECOMP} config/symbols.main.us.txt: g_IsFieldLoading. Tier 2 (#77, notes/77-field-position.md): 2 at md1stin; after walking off to md1_1 it left 2 114 frames after the ID changed and read 2 again 66 frames later, in two runs; ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-next-2-load-sequence'),
    values: Object.freeze({ 2: 'settled' }),
    confirmedValues: Object.freeze({ 2: SC('reactor-next-2-load-sequence') }),
  },
  {
    name: 'menuCursor',
    address: 0x8009a0d3,
    type: 's8',
    meaning: 'field main-menu cursor index (0 = the first item; the row of g_PartyMenuTables[0]). Only the main menu is checked; sub-menu cursors (Materia, Equip) are elsewhere',
    source: `${DECOMP} config/symbols.main.us.txt (g_PartyMenuTables at 0x8009A0C8, three tables) and include/game.h (MenuTable, size 0x12, row at +0x0B). Tier 2 (#78, notes/78-menu-party.md): 0 with the menu just open, Down 1, Down 2, Up 1, Up 0; the rows of tables 1 and 2 stay 0; ${CAVEAT}`,
    status: 'confirmed',
    scenario: SC('reactor-mode-2d-cursor-sequence'),
  },
  {
    name: 'partyPick',
    address: 0x8009a0e5,
    type: 's8',
    meaning: 'main-menu party pick: the party slot (0-2) highlighted after Circle on a main-menu row that asks for a member (Equip), and the member whose Equip screen then opens (the row of g_PartyMenuTables[1]). Checked on the party pick, the Equip screen and the Magic screen (#352: after Circle on Magic, Down reads 1 and it still reads 1 once the Magic screen opens, save-boot-42f); elsewhere it may hold a stale value',
    source: `Xeeynamo/ff7-decomp@33ce78c (reference only, no code) config/symbols.main.us.txt (g_PartyMenuTables at 0x8009A0C8) and include/game.h (MenuTable, size 0x12, row at +0x0B): table 1's row. Tier 2 (#215, notes/215-party-pick.md): from a generated save with party Cloud, Barret, Tifa, after the planned move to Equip and Circle, Down 0, 1 or 2 times reads 0, 1 or 2 (save-boot-16a to 16d); Circle then opens the Equip screen (menuOverlay 4) for that slot's member, and Circle, Circle changes only that member's weapon; it still reads the slot on the Equip screen; table 2's row stays 0; a rerun matches`,
    status: 'confirmed',
    scenario: SC('save-boot-16c-party-pick-slot1'),
  },
  ...[0, 1, 2].map((i) => ({
    name: `partySlot${i}`,
    address: 0x8009c6e4 + 0x4f8 + i,
    type: 'u8',
    meaning: `character ID in party slot ${i} (Savemap partyID[${i}]: 0x00 Cloud, 0x01 Barret, ... 0x0B; 0xFF = empty). The game uses this copy live (field scripts and the menu read it)`,
    source: `${DECOMP} include/game.h (SaveWork partyID at +0x4F8; Savemap at 0x8009C6E4); ${SAVEMAP_NOTE}: savemap +0x${(0x4f8 + i).toString(16).toUpperCase().padStart(4, '0')}. Tier 2 (#78): Cloud (0x00), empty, empty in the field menu at reactor-entrance and in the first guard battle (Cloud is alone there); ${CAVEAT}.${[
      '',
      ' Tier 2 (#101): Barret (0x01) from a generated save with party Cloud, Barret, empty, in the field menu and in a random battle in md1_1',
      ' Tier 2 (#101): Tifa (0x02) from a generated save with party Cloud, Barret, Tifa, in a random battle in md1_1',
    ][i]}`,
    status: 'confirmed',
    scenario: SC(['reactor-mode-4a-party-slots', 'save-boot-4-party-barret-menu', 'save-boot-6-party-tifa-battle'][i]),
  })),
  ...[0, 1, 2].map((i) => ({
    name: `partyHp${i}`,
    address: 0x8009d84c + i * 0x440 + 0x10,
    type: 's16',
    meaning: `current HP of the character in party slot ${i} (g_ActiveCharacters[${i}].hp; the array is indexed by party slot). Meaningless for an empty slot: check partySlot${i}`,
    source: `${DECOMP} config/symbols.main.us.txt (g_ActiveCharacters at 0x8009D84C), include/game.h (ActiveCharacterData, size 0x440, hp at +0x10) and src/menu/savemenu.c (reads g_ActiveCharacters[i] for party slot i); ff7-flat-wiki Battle_Mechanics "Active Character Data" (+0x10 current HP). ${[
      `Tier 2 (#78): slot 0 (Cloud) in 1..9999 in the field menu and in the first guard battle, and it falls while the guards attack with max HP unchanged; ${CAVEAT}`,
      'Tier 2 (#101): slot 1 (Barret, generated save) in 1..9999 in the field menu and in a random battle in md1_1, and it falls over 2400 frames of that battle with max HP (+0x12) unchanged; a rerun matches',
      'Tier 2 (#101): slot 2 (Tifa, generated save with party Cloud, Barret, Tifa) in 1..9999 in a random battle in md1_1, and it falls over 3000 frames of that battle with max HP (+0x12) unchanged; a rerun matches',
    ][i]}. The byte at +0x000 is not the character ID: it read 0 for Barret and Tifa (#101)`,
    status: 'confirmed',
    scenario: SC(['reactor-mode-4c-party-hp-damage', 'save-boot-5-party-barret-battle', 'save-boot-6-party-tifa-battle'][i]),
  })),
  ...STAT_ENTRIES,
  ...WINDOW_ENTRIES,
  ...FIELD_SCRIPT_ENTRIES,
  ...MENU_COLOR_ENTRIES,
  ...BATTLE_MENU_ENTRIES,
  ...INVENTORY_ENTRIES,
  ...ITEM_MENU_ENTRIES,
  ...EQUIP_MENU_ENTRIES,
  ...MATERIA_MENU_ENTRIES,
  ...MAGIC_MENU_ENTRIES,
  ...STATUS_MENU_ENTRIES,
  ...MENU_OVERLAY_ENTRIES,
  ...SAVE_MENU_ENTRIES,
  ...FIELD_ENTRIES,
]);
