// The Tier 2 scenarios of #353 (native Status screen, game-state half),
// generated so the main-menu move to Status is the menu planner's output
// (semantic/menu-panel.js menuPanelPlan), not hand-written.
// status.test.js checks the committed files equal this.
//
//   node runner/test/unit/status-scenarios.js    rewrite the files
//
// Xeeynamo/ff7-decomp@33ce78c (reference only, no code copied),
// src/main/1F6B4.c, enum YamadaOvl: "ids 1 to 10 follow the order of the main
// menu entries", and its sixth name is YAMA_STATMENU, so the Status row
// (row 4) should ask for overlay 5. Item 1, Magic 2, Materia 3, Equip 4 and
// Save 10 are confirmed (#135, #348, #241, #121, #257). The Status overlay is
// not decompiled there (src/menu has no statmenu), so how the screen moves
// between members has no source: 43b and 43c try R1/L1 and Down/Up with track
// checks (#216, #221) and read partyPick (#215) at the end. Only frame
// counts, overlay ids, small cursor values, change signs and addresses leave
// the run. It follows magic-scenarios.js (#348) and magic-cursor-scenarios.js
// (#351).
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_OVERLAY_STATUS } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { MENUS } from '../../../semantic/menus.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const entry = (name) => {
  const e = ADDRESS_TABLE.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no address entry ${name}`);
  return e;
};
const DECOMP = 'Xeeynamo/ff7-decomp@33ce78c (reference only, no code)';

/**
 * The save the scenarios load: harness/saves/disc1-md1stin-magic-party.json
 * (#351). Party Cloud, Barret, Tifa (records 0, 1, 2) with different HP and
 * maxima, so each member's Status page differs.
 */
export const SAVE = 'disc1-md1stin-magic-party';
/** The party in the save (party slots 0-2). */
export const PARTY = Object.freeze([0, 1, 2]);
/** Main-menu row of Status (MENUS.main.labels). */
export const STATUS_ROW = MENUS.main.labels.indexOf('Status');
/** menuOverlay value for the Status screen: enum YamadaOvl, main-menu order; confirmed by save-boot-43a (#353). */
export const OVERLAY_STATUS = MENU_OVERLAY_STATUS;
/** The opening wait stops on any overlay id in this range, so a different id is read, not timed out. */
export const OVERLAY_ANY = Object.freeze([1, 16]);
/** The `overlay` track window (runner/format2.js TRACK_WINDOWS): 0x801D0000 to the end of RAM. */
export const OVERLAY_RANGE = Object.freeze({ from: 0x801d0000, bytes: 0x30000 });
/**
 * Member-switch probes. Hypothesis: the screen opens on the picked member
 * (party slot 0), the first button moves to the next member, the second to
 * the previous, so a member index reads 0, 1, 2, 1. 43b tries R1, R1, L1
 * (shoulder buttons, as the Equip and Materia screens are said to); 43c tries
 * Down, Down, Up. Each may miss.
 */
export const SWITCH_VALUES = Object.freeze([0, 1, 2, 1]);
export const PROBES = Object.freeze({ shoulder: ['r1', 'r1', 'l1'], updown: ['down', 'down', 'up'] });
/**
 * Attempt 1 (tier2 on 68dbbce, check 153165281822): the R1, R1, L1 search
 * (43b) found one byte, 0x801D1E1C; the Down, Down, Up search (43c) found
 * none, and partyPick stayed 0 in both. 43d-43f read the candidate directly.
 */
export const MEMBER_CANDIDATE = 0x801d1e1c;
/** 43f: the party slot picked before the Status screen opens (Tifa). */
export const PICK_SLOT = 2;

export const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1, menu 5.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field (the field-loaded segment waits on it).' },
  row0: { addr: '0x8009a0d3', type: 'u8', description: 'menuCursor (confirmed #78): the main-menu cursor, row 0 = Item.' },
  menu_ovl: {
    addr: hex(entry('menuOverlay').address),
    type: 'u32',
    description: `menuOverlay (confirmed for 0, 1, 2, 3, 4 and 10; and ${OVERLAY_STATUS} = Status, #353 save-boot-43a; enum YamadaOvl, YAMA_STATMENU): D_80062DD4, the menu overlay id SysMenuLoadMenuFileById last asked for. ${DECOMP} src/main/1F6B4.c`,
  },
  menu_prev: { addr: '0x80062dd0', type: 'u32', description: `D_80062DD0 (hypothesis): the overlay id before it. ${DECOMP} src/main/1F6B4.c` },
  pick: { addr: hex(entry('partyPick').address), type: 'u8', description: 'partyPick (confirmed #215): the main-menu party pick, the row of g_PartyMenuTables[1]; whether the Status screen updates it is what 43b and 43c read.' },
  stat: { addr: hex(MEMBER_CANDIDATE), type: 'u8', description: 'Status screen member index (candidate, #353 43b): the only byte whose value followed R1, R1, L1 as 0, 1, 2, 1. In the Status overlay; meaningful only while menuOverlay reads 5.' },
  slot0: { addr: hex(entry('partySlot0').address), type: 'u8', description: 'partySlot0 (confirmed #78): Cloud (0) in the save.' },
  slot1: { addr: hex(entry('partySlot1').address), type: 'u8', description: 'partySlot1 (confirmed #101): Barret (1) in the save.' },
  slot2: { addr: hex(entry('partySlot2').address), type: 'u8', description: 'partySlot2 (confirmed #101): Tifa (2) in the save.' },
  hp0: { addr: hex(entry('partyHp0').address), type: 'u16', description: 'partyHp0 (confirmed #78): Cloud, 200 in the save.' },
  hp1: { addr: hex(entry('partyHp1').address), type: 'u16', description: 'partyHp1 (confirmed #101): Barret, 100 in the save.' },
  hp2: { addr: hex(entry('partyHp2').address), type: 'u16', description: 'partyHp2 (confirmed #101): Tifa, 100 in the save.' },
  mp0: { addr: hex(entry('partyMp0').address), type: 'u16', description: "partyMp0 (s16 as u16; confirmed #130): Cloud's current MP, 300 in the save." },
  inv0: { addr: hex(entry('inventorySlot').address), type: 'u16', description: 'inventorySlot[0] (confirmed #117): quantity << 9 | item index.' },
  weapon0: { addr: hex(entry('characterWeapon').address), type: 'u8', description: "characterWeapon[0] (confirmed #117): Cloud's weapon." },
  wmat0: { addr: hex(entry('characterWeaponMateria').address), type: 'u32', description: "characterWeaponMateria[0] (confirmed #117): Cloud's weapon materia slot 0 (materia 53 in the save)." },
};

/** Load the save and open the field menu, as save-boot-22a does; the main-menu cursor is then on row 0 (Item). */
export const OPEN_MENU = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  { segment: 'field-loaded' },
  { wait: { until: { mem: 'map_cur', equals: 116 }, timeout: 1 } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'game_state', equals: 5 }, timeout: 600, press: { buttons: ['triangle'], every: 60, hold: 4 } } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'row0', equals: 0 }, timeout: 1 } },
];
const PRESS = (button) => ({ buttons: [button], frames: 4 });
const SETTLE = 30;
/** The values a read-only screen must leave alone: party, HP, MP, an inventory slot, a weapon and a materia slot. */
const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const unchangedSince = (mark) => SAVEMAP_SAMPLE.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));

export function statusScenarios() {
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  // As #348's 39a: the planned move, then Circle every 60 frames (a party
  // pick may come first, as for Magic, Materia and Equip) until any overlay
  // id is asked for, then let the read finish.
  const openStatus = (rowMetric) => [
    ...OPEN_MENU,
    ...scriptFromPlan(menuPanelPlan(0, STATUS_ROW), 'row0', rowMetric),
    { wait: { frames: 60 } },
    { mark: 'before-open' },
    { wait: { until: { mem: 'menu_ovl', in: [...OVERLAY_ANY] }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
    { wait: { frames: 120 } },
  ];
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa with different HP), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${STATUS_ROW} (semantic/menu-panel.js), wait 60 frames, mark before-open, then press Circle every 60 frames until menu_ovl reads ${OVERLAY_ANY[0]}-${OVERLAY_ANY[1]} (ovl_wait; 61 means a party pick came first, as for Magic; 0 = it never did within 600 frames, and the script stops there), then 120 frames with no input.`;
  const sampleNote = `The savemap sample (${SAVEMAP_SAMPLE.join(', ')}) is unchanged since before-open; a sample, not a hash of the whole savemap.`;

  const open = {
    ...base,
    name: 'save-boot-43a-status-screen-open',
    description: `#353 (acceptance 1, 3): the Status screen's overlay id. ${opening} Reports the raw menu_ovl (the source claim is ${OVERLAY_STATUS}, YAMA_STATMENU; another id refutes it), menu_prev and partyPick (pick). Checks: menu_ovl ${OVERLAY_STATUS}; still in the menu (game_state 5) in field 116. ${sampleNote} A rerun matches (match).`,
    input: openStatus('row_wait'),
    assert: [
      { expect: { mem: 'menu_ovl', equals: OVERLAY_STATUS } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('before-open'),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'row_wait', 'ovl_wait', 'menu_ovl', 'menu_prev', 'pick', 'game_state', 'match'],
  };

  const range = () => ({ from: hex(OVERLAY_RANGE.from), bytes: OVERLAY_RANGE.bytes });
  const probe = (letter, key, short) => {
    const presses = PROBES[key];
    return {
      ...base,
      name: `save-boot-43${letter}-status-switch-${key}`,
      description: `#353 (acceptance 2, diagnostic): does the Status screen switch members with ${presses.join(', ')}? As 43a to the open screen, then mark ${short}0, and ${presses.join(', ')}, each followed by ${SETTLE} frames and a mark (${short}1-${short}${presses.length}). Hypothesis: a member index reads ${SWITCH_VALUES.join(', ')} (opens on party slot 0, the first press moves to the next member, the last back); a track check searches the overlay window (${hex(OVERLAY_RANGE.from)}, ${hex(OVERLAY_RANGE.bytes)} bytes) for bytes that do (${short}_n matches, ${short}_a1 and ${short}_a2 the first two; may miss). Reports partyPick at the end (pick: ${SWITCH_VALUES.at(-1)} if the screen moves the main menu's pick with it) and menu_ovl. Checks: still in the menu in field 116. ${sampleNote.replace('before-open', `${short}0`)} Only match counts, addresses and small cursor values leave the run.`,
      input: [
        ...openStatus(undefined),
        { mark: `${short}0` },
        ...presses.flatMap((b, i) => [PRESS(b), { wait: { frames: SETTLE } }, { mark: `${short}${i + 1}` }]),
      ],
      assert: [
        { track: { ...range(), marks: SWITCH_VALUES.map((_, i) => `${short}${i}`), values: [...SWITCH_VALUES], found: [`${short}_a1`, `${short}_a2`], mayMiss: true }, metric: `${short}_n`, note: 'member index' },
        { expect: { mem: 'game_state', equals: 5 } },
        { expect: { mem: 'map_cur', equals: 116 } },
        ...unchangedSince(`${short}0`),
      ],
      metrics: ['load_done', 'ovl_wait', 'menu_ovl', 'pick', `${short}_n`, `${short}_a1`, `${short}_a2`, 'game_state'],
    };
  };
  // Attempt 2: plain reads of the candidate. 43d: one R1 moves it to 1 (the
  // acceptance's "one press"). 43e: L1 from slot 0, to see whether it wraps
  // to 2 or stays at 0 (reported raw). 43f: pick party slot 2 on the main
  // menu (partyPick, confirmed #215), then Circle: the screen should open on
  // that member, so the candidate reads 2.
  const press = (b) => [PRESS(b), { wait: { frames: SETTLE } }];
  const r1 = {
    ...base,
    name: 'save-boot-43d-status-r1-next',
    description: `#353 (acceptance 2): one R1 on the Status screen moves to the next member. As 43a to the open screen (Cloud, party slot 0), mark m0, then R1 and ${SETTLE} frames. Checks: the candidate member index (stat, ${hex(MEMBER_CANDIDATE)}) reads 1; menu_ovl still ${OVERLAY_STATUS}; still in the menu in field 116. ${sampleNote.replace('before-open', 'm0')} Reports stat and partyPick (pick). A rerun matches (match).`,
    input: [...openStatus(undefined), { mark: 'm0' }, ...press('r1')],
    assert: [
      { expect: { mem: 'stat', equals: 1 } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_STATUS } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('m0'),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'stat', 'pick', 'menu_ovl', 'match'],
  };
  const l1 = {
    ...base,
    name: 'save-boot-43e-status-l1-wrap',
    description: `#353 (diagnostic): L1 from the first member. As 43a to the open screen (party slot 0), mark m0, then L1 and ${SETTLE} frames. Reports the candidate member index raw (stat: 2 if L1 wraps to the last member, 0 if it stays). Checks: stat in 0-2; menu_ovl still ${OVERLAY_STATUS}; still in the menu in field 116. ${sampleNote.replace('before-open', 'm0')}`,
    input: [...openStatus(undefined), { mark: 'm0' }, ...press('l1')],
    assert: [
      { expect: { mem: 'stat', in: [0, 2] } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_STATUS } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('m0'),
    ],
    metrics: ['load_done', 'ovl_wait', 'stat', 'pick', 'menu_ovl'],
  };
  const picked = {
    ...base,
    name: `save-boot-43f-status-open-slot${PICK_SLOT}`,
    description: `#353 (acceptance 2): the Status screen opens on the picked member. Load and open the menu as 43a, plan the main-menu cursor to ${STATUS_ROW}, wait 60 frames, mark before-open, Circle (the party pick, ovl_wait 61 in 43a) and 60 frames, then Down until partyPick reads ${PICK_SLOT} (pick_wait), Circle, and wait until menu_ovl reads ${OVERLAY_STATUS} (ovl_wait), then 120 frames. Checks: the candidate member index (stat) reads ${PICK_SLOT}; partyPick reads ${PICK_SLOT}; still in the menu in field 116. ${sampleNote} Reports stat and pick.`,
    input: [
      ...OPEN_MENU,
      ...scriptFromPlan(menuPanelPlan(0, STATUS_ROW), 'row0', undefined),
      { wait: { frames: 60 } },
      { mark: 'before-open' },
      PRESS('circle'),
      { wait: { frames: 60 } },
      { wait: { until: { mem: 'pick', equals: PICK_SLOT }, timeout: 300, press: { buttons: ['down'], every: 30, hold: 4 } }, metric: 'pick_wait' },
      { wait: { frames: 30 } },
      PRESS('circle'),
      { wait: { until: { mem: 'menu_ovl', equals: OVERLAY_STATUS }, timeout: 120 }, metric: 'ovl_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      { expect: { mem: 'stat', equals: PICK_SLOT } },
      { expect: { mem: 'pick', equals: PICK_SLOT } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_STATUS } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      ...unchangedSince('before-open'),
    ],
    metrics: ['load_done', 'pick_wait', 'ovl_wait', 'stat', 'pick', 'menu_ovl'],
  };
  return [open, probe('b', 'shoulder', 'r'), probe('c', 'updown', 'd'), r1, l1, picked];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of statusScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
