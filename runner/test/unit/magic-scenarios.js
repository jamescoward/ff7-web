// The Tier 2 scenarios of #348 (native Magic screen, game-state half),
// generated so the main-menu move to Magic is the menu planner's output
// (semantic/menu-panel.js menuPanelPlan), not hand-written. magic.test.js
// checks the committed files equal this.
//
//   node runner/test/unit/magic-scenarios.js    rewrite the files
//
// Xeeynamo/ff7-decomp@33ce78c (reference only, no code copied),
// src/main/1F6B4.c, enum YamadaOvl: "ids 1 to 10 follow the order of the main
// menu entries", so the Magic row (row 1) should ask for overlay 2. #135 (1),
// #241 (3), #121 (4) and #257 (10) confirmed the neighbours. The save is
// #253's: Cloud alone at HP 200 of 600 and MP 300, with materia 53 (Restore in
// the Black Chocobo Materia ID Guide, a source claim) on the weapon; #253 saw
// its spell 0 raise HP and lower MP in battle. This run confirms the overlay
// id and that a pad sequence casts spell 0 on Cloud from the field menu, read
// from the confirmed partyHp0 and partyMp0. It follows materia-scenarios.js
// (#241). Only change signs, frame counts and the overlay id leave the run.
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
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

/** The save the scenarios load: harness/saves/disc1-md1stin-battle-lists.json (#253). */
export const SAVE = 'disc1-md1stin-battle-lists';
/** Main-menu row of Magic (MENUS.main.labels; the overlay ids checked the order Item, Magic, Materia, Equip). */
export const MAGIC_ROW = MENUS.main.labels.indexOf('Magic');
/** menuOverlay value expected for the Magic screen (enum YamadaOvl, main-menu order): a hypothesis until Tier 2 reads it. */
export const OVERLAY_MAGIC = 2;
/** Cloud's current HP in the save, below its maximum (600), so a healing spell raises it. */
export const SAVE_HP = 200;

const MEMORY = {
  game_state: { addr: '0x8009c560', type: 'u16', description: 'g_GameState (s16 as u16; confirmed #76): field 1, menu 5.' },
  map_cur: { addr: '0x8009a05c', type: 'u16', description: 'g_FieldCurrentMap (s16 as u16; confirmed #77): the field ID.' },
  loading: { addr: '0x800965e8', type: 'u16', description: 'g_IsFieldLoading (s16 as u16; confirmed #77): 2 in a settled field (the field-loaded segment waits on it).' },
  row0: { addr: '0x8009a0d3', type: 'u8', description: 'menuCursor (confirmed #78): the main-menu cursor, row 0 = Item.' },
  menu_ovl: {
    addr: hex(entry('menuOverlay').address),
    type: 'u32',
    description: `menuOverlay (confirmed for 0, 1, 3, 4 and 10; ${OVERLAY_MAGIC} = Magic is the hypothesis this run tests): D_80062DD4, the menu overlay id SysMenuLoadMenuFileById last asked for. ${DECOMP} src/main/1F6B4.c`,
  },
  menu_prev: {
    addr: '0x80062dd0',
    type: 'u32',
    description: `D_80062DD0 (hypothesis): the overlay id before it. ${DECOMP} src/main/1F6B4.c`,
  },
  hp0: { addr: hex(entry('partyHp0').address), type: 'u16', description: `partyHp0 (confirmed #78): g_ActiveCharacters[0].hp; ${SAVE_HP} in the save.` },
  mp0: { addr: hex(entry('partyMp0').address), type: 'u16', description: 'partyMp0 (s16 as u16; confirmed #130): g_ActiveCharacters[0] current MP; 300 in the save.' },
};

/** Load the save and open the field menu, as save-boot-22a does; the main-menu cursor is then on row 0 (Item). */
const OPEN_MENU = [
  { wait: { until: { mem: 'game_state', equals: 1 }, timeout: 3600, press: { buttons: ['circle'], every: 30, hold: 4 } } },
  { segment: 'field-loaded' },
  { wait: { until: { mem: 'map_cur', equals: 116 }, timeout: 1 } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'game_state', equals: 5 }, timeout: 600, press: { buttons: ['triangle'], every: 60, hold: 4 } } },
  { wait: { frames: 60 } },
  { wait: { until: { mem: 'row0', equals: 0 }, timeout: 1 } },
];

export function magicScenarios() {
  const toMagic = menuPanelPlan(0, MAGIC_ROW);
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };

  // As #241's 22a: the planned move, then Circle every 60 frames (a party
  // pick may come first, as for Materia and Equip) until the overlay id is
  // asked for, then let the read finish.
  const openMagic = (rowMetric) => [
    ...OPEN_MENU,
    ...scriptFromPlan(toMagic, 'row0', rowMetric),
    { wait: { frames: 60 } },
    { mark: 'before-open' },
    { wait: { until: { mem: 'menu_ovl', equals: OVERLAY_MAGIC }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
    { wait: { frames: 120 } },
  ];

  const open = {
    ...base,
    name: 'save-boot-39a-magic-screen-open',
    description: `#348 (acceptance 1): the Magic screen asks for overlay ${OVERLAY_MAGIC}. Load harness/saves/${SAVE}.json (#253: Cloud alone, HP ${SAVE_HP} of 600, MP 300, materia 53 on the weapon), open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${MAGIC_ROW} (semantic/menu-panel.js; row_wait), wait 60 frames, mark, then press Circle every 60 frames until menu_ovl reads ${OVERLAY_MAGIC} (ovl_wait; 0 = it never did within 600 frames, and the script stops there), then 120 frames with no input. Reports the raw menu_ovl (to refute the source claim if it is another id), menu_prev and game_state. Checks: menu_ovl ${OVERLAY_MAGIC}; Cloud's HP and MP unchanged since the mark (hp_d, mp_d: the sign of the change); still in the menu; field unchanged.`,
    input: openMagic('row_wait'),
    assert: [
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { change: { mem: 'hp0', is: 'unchanged', since: 'before-open' }, metric: 'hp_d' },
      { change: { mem: 'mp0', is: 'unchanged', since: 'before-open' }, metric: 'mp_d' },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
    ],
    metrics: ['load_done', 'row_wait', 'ovl_wait', 'menu_ovl', 'menu_prev', 'hp_d', 'mp_d', 'game_state'],
  };

  // Acceptance 2: Circle until HP moves. The positions are hypotheses: the
  // screen opens on its category row (Magic), the next Circle opens the
  // spell list on spell 0, the next picks it, and the target cursor starts
  // on Cloud (alone in the party). No Magic-screen cursor is read.
  const cast = {
    ...base,
    name: 'save-boot-39b-magic-cast-plan',
    description: `#348 (acceptance 2): a pad sequence casts spell 0 on Cloud from the field menu's Magic screen, by pad input only, confirmed by reading partyHp0 and partyMp0. As 39a (planned move to Magic, Circle until menu_ovl reads ${OVERLAY_MAGIC}, 120 frames), mark, then press Circle every 60 frames until hp0 differs from ${SAVE_HP} (cast_wait; timeout 600; the presses are assumed to pick the category, spell 0 and the target Cloud), then 120 frames with no input. Checks: HP increased and MP decreased since the mark (hp_d, mp_d: the sign of each change); still on overlay ${OVERLAY_MAGIC} in the menu; field unchanged; a rerun matches (match). Reports menu_ovl. No HP or MP value leaves the run, only the signs.`,
    input: [
      ...openMagic(undefined),
      { mark: 'before-cast' },
      { wait: { until: { mem: 'hp0', differs: SAVE_HP }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'cast_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      { change: { mem: 'hp0', is: 'increased', since: 'before-cast' }, metric: 'hp_d' },
      { change: { mem: 'mp0', is: 'decreased', since: 'before-cast' }, metric: 'mp_d' },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'map_cur', equals: 116 } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'cast_wait', 'hp_d', 'mp_d', 'menu_ovl', 'match'],
  };
  return [open, cast];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of magicScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
