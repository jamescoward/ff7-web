// The Tier 2 scenarios of #384: a generated save with author-chosen limit
// levels and learned limits (harness/saves/disc1-md1stin-limits.json, the
// `limits` field of the save description) reads back as written.
// limit-save.test.js checks the committed files equal this.
//
//   node runner/test/unit/limit-save-scenarios.js    rewrite the files
//
// The entries are characterLimitLevel (record + 0x0E, u8) and
// characterLimitLearned (record + 0x22, u16), confirmed by #377 only for the
// New Game values 1 and 0x0001. Here the save writes other values for
// records 0 and 1 and leaves record 2 at the baseline, as a control.
// Pass/fail and change signs leave the run; the bytes themselves do not.
// Original project code, GPL-2.0-or-later.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MENU_OVERLAY_LIMIT } from '../../../semantic/addresses.js';
import { menuPanelPlan } from '../../../semantic/menu-panel.js';
import { LEARN_OFFSET, LEVEL_OFFSET, LIMIT_ROW, NEW_GAME_LEARN, NEW_GAME_LEVEL, recordAddress } from './limit-scenarios.js';
import { SCENARIO_DIR, scriptFromPlan, serialise } from './planner-scenarios.js';
import { MEMORY as STATUS_MEMORY, OPEN_MENU } from './status-scenarios.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const hex = (n) => `0x${n.toString(16)}`;

export const SAVE = 'disc1-md1stin-limits';
export const SAVE_PATH = path.resolve(HERE, `../../../harness/saves/${SAVE}.json`);
/** The save's `limits`, by record: what each scenario expects to read. */
export const saveLimits = () => JSON.parse(readFileSync(SAVE_PATH, 'utf8')).limits;

const WHO = [['c', 0, 'Cloud'], ['b', 1, 'Barret'], ['t', 2, 'Tifa']];
/** Expected level and learned bits per record: the save's, or the New Game baseline's (record 2, the control). */
export function expected() {
  const byRecord = new Map(saveLimits().map((l) => [l.record, l]));
  return WHO.map(([k, rec, who]) => {
    const l = byRecord.get(rec);
    return { k, rec, who, level: l ? l.level : NEW_GAME_LEVEL, learned: l ? l.learned : NEW_GAME_LEARN, written: Boolean(l) };
  });
}

const pick = (...names) => Object.fromEntries(names.map((n) => [n, STATUS_MEMORY[n]]));
export const MEMORY = {
  ...pick('game_state', 'map_cur', 'loading', 'row0', 'menu_ovl', 'slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'),
  ...Object.fromEntries(WHO.map(([k, rec, who]) => [`lv_${k}`, {
    addr: hex(recordAddress(rec, LEVEL_OFFSET)),
    type: 'u8',
    description: `characterLimitLevel[${rec}] (${who}; confirmed #377 for the New Game value only): SavePartyMember +0x0E, 1-4. Compared inside the run only.`,
  }])),
  ...Object.fromEntries(WHO.map(([k, rec, who]) => [`ln_${k}`, {
    addr: hex(recordAddress(rec, LEARN_OFFSET)),
    type: 'u16',
    description: `characterLimitLearned[${rec}] (${who}; confirmed #377 for the New Game value only): SavePartyMember.limit_learn +0x22, a bit per limit. Compared inside the run only.`,
  }])),
};

const SAVEMAP_SAMPLE = ['slot0', 'slot1', 'slot2', 'hp0', 'hp1', 'hp2', 'mp0', 'inv0', 'weapon0', 'wmat0'];
const LIMIT_MEMS = WHO.flatMap(([k]) => [`lv_${k}`, `ln_${k}`]);
const unchangedSince = (mark, names) => names.map((mem) => ({ change: { mem, is: 'unchanged', since: mark } }));

export function limitSaveScenarios() {
  const exp = expected();
  const base = { $schema: '../schema/scenario.schema.json', format: 2, tier: 2, boot: { disc: 1, save: SAVE, slot: 1 }, memory: MEMORY };
  const values = exp.map((e) => `${e.who} level ${e.level}, learned ${hex(e.learned)}${e.written ? '' : ' (not written: the New Game baseline, the control)'}`).join('; ');
  const checks = [
    ...exp.map((e) => ({ expect: { mem: `lv_${e.k}`, equals: e.level }, metric: `lvok_${e.k}` })),
    ...exp.map((e) => ({ expect: { mem: `ln_${e.k}`, equals: e.learned }, metric: `lnok_${e.k}` })),
  ];
  // Up to the settled field, as OPEN_MENU starts (field 116 loaded).
  const loaded = OPEN_MENU.slice(0, OPEN_MENU.findIndex((x) => x.wait?.until?.mem === 'map_cur') + 1);
  assertLoaded(loaded);

  const readback = {
    ...base,
    name: 'save-boot-48a-limit-save-readback',
    description: `#384 (acceptance): the limit level (record +0x0E) and learned limits (record +0x22, u16) read back as harness/saves/${SAVE}.json writes them (the save generator's \`limits\` field). Load the save, wait for the field to settle (field 116), mark loaded, 120 frames. Expected: ${values}. Each limit entry and the savemap sample are unchanged over the 120 frames. A rerun matches (match). Pass/fail only; the bytes do not leave the run.`,
    input: [...loaded, { mark: 'loaded' }, { wait: { frames: 120 } }],
    assert: [
      ...checks,
      { expect: { mem: 'game_state', equals: 1 } },
      ...unchangedSince('loaded', [...LIMIT_MEMS, ...SAVEMAP_SAMPLE]),
      { sameState: 'rerun', metric: 'match' },
    ],
    metrics: ['load_done', ...checks.map((c) => c.metric), 'match'],
  };

  // As #377's 46c: open the Limit screen by the planned move (the first
  // Circle picks Cloud), then check the values again: the screen neither
  // rejects nor rewrites them.
  const onScreen = {
    ...base,
    name: 'save-boot-48b-limit-save-on-screen',
    description: `#384 (acceptance): the written values survive opening the Limit screen. Load harness/saves/${SAVE}.json, open the field menu (as save-boot-22a), plan the main-menu cursor 0 to ${LIMIT_ROW} (semantic/menu-panel.js), mark before-open, Circle every 60 frames until menu_ovl reads ${MENU_OVERLAY_LIMIT} (ovl_wait; the first Circle picks Cloud, #355), 120 frames. Expected: ${values}. Each limit entry and the savemap sample are unchanged since before-open; still on the Limit screen (menu_ovl ${MENU_OVERLAY_LIMIT}) in the menu (game_state 5). A rerun matches (checked; no metric, for the cap). Pass/fail only; the bytes do not leave the run.`,
    input: [
      ...OPEN_MENU,
      ...scriptFromPlan(menuPanelPlan(0, LIMIT_ROW), 'row0', undefined),
      { wait: { frames: 60 } },
      { mark: 'before-open' },
      { wait: { until: { mem: 'menu_ovl', equals: MENU_OVERLAY_LIMIT }, timeout: 600, press: { buttons: ['circle'], every: 60, hold: 4 } }, metric: 'ovl_wait' },
      { wait: { frames: 120 } },
    ],
    assert: [
      ...checks.map(({ expect }) => ({ expect })),
      ...unchangedSince('before-open', LIMIT_MEMS),
      { expect: { mem: 'menu_ovl', equals: MENU_OVERLAY_LIMIT } },
      { expect: { mem: 'game_state', equals: 5 } },
      ...unchangedSince('before-open', SAVEMAP_SAMPLE),
      { sameState: 'rerun' },
    ],
    metrics: ['load_done', 'ovl_wait'],
  };
  return [readback, onScreen];
}

function assertLoaded(steps) {
  if (!steps.some((x) => x.segment === 'field-loaded') || !steps.some((x) => x.wait?.until?.mem === 'map_cur')) {
    throw new Error('OPEN_MENU no longer starts with the field-loaded steps');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const s of limitSaveScenarios()) writeFileSync(path.join(SCENARIO_DIR, `${s.name}.json`), serialise(s));
}
