// The Tier 2 scenarios of #352 (native Magic panel), generated so every
// cursor move is the output of semantic/magic-screen.js, the module the
// panel runs, not hand-written presses.
// native-magic.test.js checks the committed files equal this.
//
//   node runner/test/unit/native-magic-scenarios.js    rewrite the files
//
// 42a (diagnostic): a track search for a byte that tells the Magic screen's
//   three pages apart (category, spell list, target); the Magic overlay is
//   not decompiled, so it has no source (notes/351-magic-cursors.md).
// 42b (acceptance, issue #352 Tier 2): the panel's plans for "spell 0 on
//   party slot 1" cast it, checked on the #351 cursors at every press.
// 42c: the same for list entry 1 on party slot 2 (a column move).
// 42d (hypothesis read): the member's spell list in the menu (the battle
//   list, g_ActiveCharacters[0].enabledMagic, may hold the menu's list too).
// 42e: the panel's page model, by cursor responses after a cast and after
//   each Cross (attempt 2: 42a found no page byte).
// 42f: the screen opened for party slot 1: partyPick and slot 1's list.
// Original project code, GPL-2.0-or-later.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { magicSpellPlan, magicTargetPlan } from '../../../semantic/magic-screen.js';
import { MAGIC_ROW, MEMORY, OPEN_MENU, OVERLAY_MAGIC, OVERLAY_RANGE, SAVE } from './magic-cursor-scenarios.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';

const hex = (n) => `0x${n.toString(16)}`;
const entry = (name) => {
  const e = ADDRESS_TABLE.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no address entry ${name}`);
  return e;
};

/** HP of each party slot in the save (author-chosen, notes/351-magic-cursors.md). */
export const SAVE_HP = Object.freeze([200, 100, 100]);
/**
 * 42a: pages after each mark: the screen opens on the category (#348), Circle
 * opens the list, Cross goes back to the category (hypothesis), Circle opens
 * the list again, Circle picks the first spell (the target page, #351 40e).
 */
export const PAGE_PRESSES = Object.freeze(['circle', 'cross', 'circle', 'circle']);
/** Two encodings searched (each may miss): pages 0, 1, 2 and 1, 2, 3. */
export const PAGE_VALUES = Object.freeze({ zero: Object.freeze([0, 1, 0, 1, 2]), one: Object.freeze([1, 2, 1, 2, 3]) });
/** 42b: the issue's acceptance, spell list entry 0 on party slot 1. */
export const CAST_B = Object.freeze({ index: 0, slot: 1 });
/** 42c: list entry 1 (one Right) on party slot 2. */
export const CAST_C = Object.freeze({ index: 1, slot: 2 });
/** 42e: the party slot the first spell is cast on before the page checks. */
export const CAST_E = Object.freeze({ index: 0, slot: 1 });
/** 42f: the party slot the Magic screen is opened for (Barret, no materia). */
export const PICK_F = 1;
/** enabledMagic entries read in 42c (list indexes 0-3; #253 read 0, 1, 2, 0xFF in battle with these materia). */
export const LIST_READS = Object.freeze([0, 1, 2, 3]);

const magicId = entry('battleMagicId0');
const magicId1 = entry('battleMagicId1');
const memory = {
  ...MEMORY,
  ...Object.fromEntries(LIST_READS.map((n) => [`e${n}`, {
    addr: hex(magicId.address + n * magicId.stride),
    type: 'u8',
    description: `g_ActiveCharacters[0].enabledMagic[${n}].id (battleMagicId0 entry ${n}; confirmed in battle, #253). Hypothesis (#352): the Magic screen's list entry ${n} for party slot 0; 0xFF = none.`,
  }])),
  ...Object.fromEntries(LIST_READS.map((n) => [`f${n}`, {
    addr: hex(magicId1.address + n * magicId1.stride),
    type: 'u8',
    description: `g_ActiveCharacters[1].enabledMagic[${n}].id (battleMagicId1 entry ${n}; hypothesis: slot 0's layout at + 0x440). Party slot 1 (Barret) has no materia in the save, so every entry should read 0xFF.`,
  }])),
  pick: { addr: hex(entry('partyPick').address), type: 'u8', description: 'partyPick (s8 as u8; confirmed #215 on the party pick and the Equip screen): the party slot whose screen opens.' },
};

const PRESS = (button) => ({ buttons: [button], frames: 4 });
const until = (mem, equals, metric, timeout = 30) => ({ wait: { until: { mem, equals }, timeout }, ...(metric ? { metric } : {}) });

/**
 * A spell plan as script: each press, then waits until the row, offset and
 * column read the step's values (the panel's magicSpellCursor checks all
 * three), with the plan's gap between presses.
 */
export function scriptFromSpellPlan(plan, metric) {
  const out = [];
  plan.steps.forEach((s, i) => {
    if (i > 0 && plan.timing.gap > 0) out.push({ wait: { frames: plan.timing.gap } });
    out.push({ buttons: [s.button], frames: plan.timing.hold });
    out.push(until('s_row', s.row, undefined, plan.timing.settle));
    out.push(until('s_off', s.offset, undefined, 1));
    out.push(until('s_col', s.column, metric && i === plan.steps.length - 1 ? metric : undefined, 1));
  });
  return out;
}

export function nativeMagicScenarios() {
  const openMagic = [
    ...OPEN_MENU,
    ...scriptFromPlan(menuPanelPlan(0, MAGIC_ROW), 'row0', undefined),
    { wait: { frames: 60 } },
    { wait: { until: { mem: 'menu_ovl', equals: OVERLAY_MAGIC }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
    { wait: { frames: 120 } },
  ];
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory };
  const opening = `Load harness/saves/${SAVE}.json (party Cloud, Barret, Tifa below maximum HP; materia 53 and 49 on Cloud's weapon), open the field menu, plan the main-menu cursor 0 to ${MAGIC_ROW} (semantic/menu-panel.js), Circle every 60 frames until menu_ovl reads ${OVERLAY_MAGIC} (ovl_wait; the first Circle picks Cloud, #348), 120 frames.`;

  const range = { from: hex(OVERLAY_RANGE.from), bytes: OVERLAY_RANGE.bytes };
  const pageInput = [...openMagic, { mark: 'q0' }];
  PAGE_PRESSES.forEach((b, i) => pageInput.push(PRESS(b), { wait: { frames: 60 } }, { mark: `q${i + 1}` }));
  const marks = PAGE_VALUES.zero.map((_, i) => `q${i}`);
  const phase = {
    ...base,
    name: 'save-boot-42a-magic-page-track',
    description: `#352 (diagnostic): candidates for a byte that names the Magic screen's page. ${opening} Then mark q0 (the category), and ${PAGE_PRESSES.join(', ')}, each a 4-frame press, 60 frames and a mark (q1-q4). Hypothesis: the pages are category, list, category (Cross goes back one page), list, target. Two encodings searched, each may miss: ${PAGE_VALUES.zero.join(', ')} (z_n, z_a1-z_a2) and ${PAGE_VALUES.one.join(', ')} (o_n, o_a1). Searches the overlay window (${range.from}, ${hex(range.bytes)} bytes). Reports the raw menu_ovl at the end (${OVERLAY_MAGIC} if Cross did not close the screen). Only match counts, addresses and that id leave the run.`,
    input: pageInput,
    assert: [
      { track: { ...range, marks, values: [...PAGE_VALUES.zero], found: ['z_a1', 'z_a2'], mayMiss: true }, metric: 'z_n', note: 'page 0/1/2' },
      { track: { ...range, marks, values: [...PAGE_VALUES.one], found: ['o_a1'], mayMiss: true }, metric: 'o_n', note: 'page 1/2/3' },
    ],
    metrics: ['load_done', 'ovl_wait', 'z_n', 'z_a1', 'z_a2', 'o_n', 'o_a1', 'menu_ovl'],
  };

  /** Open the list, run the panel's spell plan and target plan, cast, confirm by HP and MP. */
  const cast = (letter, { index, slot }) => {
    const start = { row: 0, offset: 0, column: 0 };
    const spellPlan = magicSpellPlan(start, index);
    const targetPlan = magicTargetPlan(0, slot);
    const others = [0, 1, 2].filter((s) => s !== slot && s !== 0);
    const hpMem = `hp${slot}`;
    return {
      ...base,
      name: `save-boot-42${letter}-magic-panel-cast-${index}-on-${slot}`,
      description: `#352 (${letter === 'b' ? 'acceptance' : 'acceptance, a column move'}): the native Magic panel's plans cast list entry ${index} on party slot ${slot}. ${opening} Circle (the spell list), 60 frames; the spell row, offset and column read 0. The panel's magicSpellPlan({0,0,0}, ${index}) (semantic/magic-screen.js: ${spellPlan.steps.map((s) => s.button).join(', ') || 'no presses'}), each press checked on row, offset and column (w_s); Circle, 60 frames; the target reads 0; the panel's magicTargetPlan(0, ${slot}) (${targetPlan.steps.map((s) => s.button).join(', ')}), checked on the target (w_t); mark; Circle; wait until ${hpMem} differs from ${SAVE_HP[slot]} (cast_wait, at most 120 frames), then 120 frames. Checks: slot ${slot}'s HP increased and Cloud's MP decreased since the mark (hp_d, mp_d: signs only); ${others.length ? `slot ${others.join(', ')}'s HP and ` : ''}Cloud's HP unchanged; still on overlay ${OVERLAY_MAGIC} in the menu; a rerun matches. No HP or MP value leaves the run.`,
      input: [
        ...openMagic,
        PRESS('circle'), { wait: { frames: 60 } },
        until('s_col', 0, undefined, 1), until('s_row', 0, undefined, 1), until('s_off', 0, undefined, 1),
        ...scriptFromSpellPlan(spellPlan, spellPlan.steps.length ? 'w_s' : undefined),
        { wait: { frames: 10 } },
        PRESS('circle'), { wait: { frames: 60 } },
        until('tgt', 0, undefined, 1),
        ...scriptFromPlan(targetPlan, 'tgt', 'w_t'),
        { wait: { frames: 10 } },
        { mark: 'before-cast' },
        PRESS('circle'),
        { wait: { until: { mem: hpMem, differs: SAVE_HP[slot] }, timeout: 120 }, metric: 'cast_wait' },
        { wait: { frames: 120 } },
      ],
      assert: [
        { change: { mem: hpMem, is: 'increased', since: 'before-cast' }, metric: 'hp_d' },
        { change: { mem: 'mp0', is: 'decreased', since: 'before-cast' }, metric: 'mp_d' },
        { change: { mem: 'hp0', is: 'unchanged', since: 'before-cast' } },
        ...others.map((s) => ({ change: { mem: `hp${s}`, is: 'unchanged', since: 'before-cast' } })),
        { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
        { expect: { mem: 'game_state', equals: 5 } },
        { sameState: 'rerun', metric: 'match' },
      ],
      metrics: ['load_done', 'ovl_wait', ...(spellPlan.steps.length ? ['w_s'] : []), 'w_t', 'cast_wait', 'hp_d', 'mp_d', 'match'],
    };
  };

  const list = {
    ...base,
    name: 'save-boot-42d-magic-list-read',
    description: `#352 (hypothesis read): the member's spell list in the menu. ${opening} Circle (the spell list), 60 frames, mark; 120 frames with no input. Reports the raw e0-e3, g_ActiveCharacters[0].enabledMagic[0-3].id (hypothesis: ${LIST_READS.map((n) => (n < 3 ? n : 255)).join(', ')}, what #253 read in battle with these materia, so the battle list also holds the Magic screen's list; small spell ids, no game text). Checks: they do not change while the list is open; still on overlay ${OVERLAY_MAGIC} in the menu; HP and MP unchanged (nothing cast).`,
    input: [...openMagic, PRESS('circle'), { wait: { frames: 60 } }, { mark: 'list-open' }, { wait: { frames: 120 } }],
    assert: [
      ...LIST_READS.map((n) => ({ change: { mem: `e${n}`, is: 'unchanged', since: 'list-open' } })),
      { change: { mem: 'mp0', is: 'unchanged', since: 'list-open' } },
      { change: { mem: 'hp1', is: 'unchanged', since: 'list-open' } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { expect: { mem: 'game_state', equals: 5 } },
    ],
    metrics: ['load_done', 'ovl_wait', ...LIST_READS.map((n) => `e${n}`)],
  };
  // 42e: the page model by cursor responses (no page byte, 42a). After a
  // cast, a Down moves the target (still the target page); Cross, then Down
  // moves the spell row (the list page); Cross, then Down moves the category
  // (the category page).
  const pages = {
    ...base,
    name: 'save-boot-42e-magic-pages-after-cast',
    description: `#352 (acceptance, the panel's page model): which page each press leaves. ${opening} Circle (the list), 60 frames; Circle (picks entry 0, the target page), 60 frames; the target reads 0; the panel's magicTargetPlan(0, ${CAST_E.slot}) (w_t); mark; Circle (cast); wait until hp${CAST_E.slot} differs from ${SAVE_HP[CAST_E.slot]} (cast_wait), 60 frames. Then Down: the target reads ${CAST_E.slot + 1} (w_tt: the cast leaves the target page open). Cross, 60 frames; Down: the spell row reads 1 and the target stays ${CAST_E.slot + 1} (w_l: Cross from the target page opens the list). Cross, 60 frames; Down: the category reads 1 (w_k: Cross from the list opens the category page); Up: 0. Each wait is at most 30 frames. Checks: slot ${CAST_E.slot}'s HP increased, Cloud's MP decreased since the mark; the menu still shows overlay ${OVERLAY_MAGIC}; partyPick reads 0 (the member the screen was opened for); a rerun matches. Only frame counts and signs leave the run.`,
    input: [
      ...openMagic,
      PRESS('circle'), { wait: { frames: 60 } },
      PRESS('circle'), { wait: { frames: 60 } },
      until('tgt', 0, undefined, 1),
      ...scriptFromPlan(magicTargetPlan(0, CAST_E.slot), 'tgt', 'w_t'),
      { wait: { frames: 10 } },
      { mark: 'before-cast' },
      PRESS('circle'),
      { wait: { until: { mem: `hp${CAST_E.slot}`, differs: SAVE_HP[CAST_E.slot] }, timeout: 120 }, metric: 'cast_wait' },
      { wait: { frames: 60 } },
      PRESS('down'), until('tgt', CAST_E.slot + 1, 'w_tt'), { wait: { frames: 10 } },
      PRESS('cross'), { wait: { frames: 60 } },
      PRESS('down'), until('s_row', 1, 'w_l'), until('tgt', CAST_E.slot + 1, undefined, 1), { wait: { frames: 10 } },
      PRESS('cross'), { wait: { frames: 60 } },
      PRESS('down'), until('cat', 1, 'w_k'), { wait: { frames: 10 } },
      PRESS('up'), until('cat', 0), { wait: { frames: 30 } },
    ],
    assert: [
      { change: { mem: `hp${CAST_E.slot}`, is: 'increased', since: 'before-cast' } },
      { change: { mem: 'mp0', is: 'decreased', since: 'before-cast' } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
      { expect: { mem: 'game_state', equals: 5 } },
      { expect: { mem: 'pick', equals: 0 } },
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', 'ovl_wait', 'w_t', 'cast_wait', 'w_tt', 'w_l', 'w_k', 'match'],
  };

  // 42f: the screen opened for party slot 1 (Barret, no materia).
  const other = {
    ...base,
    name: 'save-boot-42f-magic-screen-slot1',
    description: `#352 (acceptance, the member): the Magic screen opened for party slot ${PICK_F}. As 41a to the main menu on Magic (the planned move); Circle (the party pick), 60 frames; Down, wait until partyPick reads ${PICK_F} (w_p); 10 frames; Circle every 60 frames until menu_ovl reads ${OVERLAY_MAGIC} (ovl_wait), 120 frames. Checks: partyPick still reads ${PICK_F} on the Magic screen; g_ActiveCharacters[1].enabledMagic[0-3] (f0-f3) read 0xFF (Barret holds no materia; reported raw: f0, f3); slot 0's entries e0 and e1 read 0 and 1 (Cloud's list is not the one shown, but is unchanged); HP and MP unchanged. Only frame counts and small ids leave the run.`,
    input: [
      ...OPEN_MENU,
      ...scriptFromPlan(menuPanelPlan(0, MAGIC_ROW), 'row0', undefined),
      { wait: { frames: 60 } },
      { mark: 'before-open' },
      PRESS('circle'), { wait: { frames: 60 } },
      PRESS('down'), until('pick', PICK_F, 'w_p'), { wait: { frames: 10 } },
      { wait: { until: { mem: 'menu_ovl', equals: OVERLAY_MAGIC }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      { expect: { mem: 'pick', equals: PICK_F } },
      ...LIST_READS.map((n) => ({ expect: { mem: `f${n}`, equals: 0xff } })),
      { expect: { mem: 'e0', equals: 0 } },
      { expect: { mem: 'e1', equals: 1 } },
      { change: { mem: 'mp0', is: 'unchanged', since: 'before-open' } },
      { change: { mem: 'hp1', is: 'unchanged', since: 'before-open' } },
      { expect: { mem: 'menu_ovl', equals: OVERLAY_MAGIC } },
    ],
    metrics: ['load_done', 'w_p', 'ovl_wait', 'pick', 'f0', 'f3'],
  };
  return [phase, cast('b', CAST_B), cast('c', CAST_C), list, pages, other];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of nativeMagicScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
