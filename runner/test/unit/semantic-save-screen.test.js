// #257 part 1: the Save screen's file plan (saveFileIndex, saveListStep,
// saveFilePlan, saveFilesUsed), its hypothesis address entries, and the
// generated Tier 2 scenarios (save-boot-32x). Tier 2 proves the plan.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ADDRESS_TABLE, MENU_OVERLAY_SAVE } from '../../../semantic/addresses.js';
import {
  SAVE_FILES, SAVE_MAX_OFFSET, SAVE_PAGE_ROWS, SAVE_SCREEN, saveFileIndex, saveFilePlan, saveFilesUsed, saveListStep,
} from '../../../semantic/save-screen.js';
import { loadScenario } from '../../scenario.js';
import { LIST_START, PROBES, SAVE_SCENARIOS, SCENARIOS, TARGETS, maskAfter } from './save-screen-scenarios.js';

const SAVES = SAVE_SCENARIOS;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(HERE, '../../../harness/scenarios');
const byName = (n) => ADDRESS_TABLE.entries.find((e) => e.name === n);

describe('#257 saveFileIndex', () => {
  test('file index = offset + row', () => {
    assert.equal(saveFileIndex(0, 0), 0);
    assert.equal(saveFileIndex(2, 0), 2);
    assert.equal(saveFileIndex(2, 2), 4);
    assert.equal(saveFileIndex(2, SAVE_MAX_OFFSET), SAVE_FILES - 1);
  });
  test('null for unread or out-of-range cursors', () => {
    for (const [r, o] of [[null, 0], [0, null], [-1, 0], [3, 0], [0, -1], [0, 13], [1.5, 0], [0, 0.5]]) assert.equal(saveFileIndex(r, o), null, `${r},${o}`);
  });
});

describe('#257 saveListStep', () => {
  test('Down moves the row, then scrolls at row 2, and stops on the last page', () => {
    assert.deepEqual(saveListStep({ row: 0, offset: 0 }, 'down'), { row: 1, offset: 0 });
    assert.deepEqual(saveListStep({ row: 2, offset: 0 }, 'down'), { row: 2, offset: 1 });
    assert.deepEqual(saveListStep({ row: 2, offset: SAVE_MAX_OFFSET }, 'down'), { row: 2, offset: SAVE_MAX_OFFSET });
  });
  test('Up moves the row, then scrolls back at row 0, and stops at the top', () => {
    assert.deepEqual(saveListStep({ row: 2, offset: 4 }, 'up'), { row: 1, offset: 4 });
    assert.deepEqual(saveListStep({ row: 0, offset: 4 }, 'up'), { row: 0, offset: 3 });
    assert.deepEqual(saveListStep({ row: 0, offset: 0 }, 'up'), { row: 0, offset: 0 });
  });
  test('other buttons throw', () => {
    assert.throws(() => saveListStep({ row: 0, offset: 0 }, 'left'), RangeError);
  });
});

describe('#257 saveFilePlan', () => {
  test('file 2 from the top is one Down', () => {
    const p = saveFilePlan({ row: 0, offset: 0 }, 1);
    assert.deepEqual(p.steps.map((s) => [s.button, s.row, s.offset, s.scrolls, s.expect]), [['down', 1, 0, false, 1]]);
    assert.deepEqual(p.start, { row: 0, offset: 0 });
  });
  test('file 5 from the top: two row moves, then two scrolls', () => {
    const p = saveFilePlan({ row: 0, offset: 0 }, 4);
    assert.deepEqual(p.steps.map((s) => [s.button, s.row, s.offset, s.scrolls]), [
      ['down', 1, 0, false], ['down', 2, 0, false], ['down', 2, 1, true], ['down', 2, 2, true],
    ]);
    assert.equal(saveFileIndex(p.steps.at(-1).row, p.steps.at(-1).offset), 4);
  });
  test('back up after a scroll moves the row first, then scrolls back', () => {
    const p = saveFilePlan({ row: 2, offset: 5 }, 1);
    assert.ok(p.steps.every((s) => s.button === 'up'));
    assert.deepEqual(p.steps.map((s) => [s.row, s.offset, s.scrolls]), [
      [1, 5, false], [0, 5, false], [0, 4, true], [0, 3, true], [0, 2, true], [0, 1, true],
    ]);
  });
  test('never wraps: file 15 from the top is 14 Downs; file 1 from the bottom is 14 Ups', () => {
    const down = saveFilePlan({ row: 0, offset: 0 }, SAVE_FILES - 1);
    assert.equal(down.steps.length, SAVE_FILES - 1);
    assert.ok(down.steps.every((s) => s.button === 'down'));
    assert.deepEqual(down.steps.at(-1), { ...down.steps.at(-1), row: 2, offset: SAVE_MAX_OFFSET });
    const up = saveFilePlan({ row: 2, offset: SAVE_MAX_OFFSET }, 0);
    assert.equal(up.steps.length, SAVE_FILES - 1);
    assert.ok(up.steps.every((s) => s.button === 'up'));
  });
  test('every step leaves the index the planner expects, for every start and target', () => {
    for (let off = 0; off <= SAVE_MAX_OFFSET; off++) {
      for (let row = 0; row < SAVE_PAGE_ROWS; row++) {
        for (let to = 0; to < SAVE_FILES; to++) {
          const p = saveFilePlan({ row, offset: off }, to);
          for (const s of p.steps) assert.equal(saveFileIndex(s.row, s.offset), s.expect);
          assert.equal(p.steps.length, Math.abs(to - (off + row)));
        }
      }
    }
  });
  test('the target already under the cursor is an empty plan', () => {
    assert.equal(saveFilePlan({ row: 1, offset: 3 }, 4).steps.length, 0);
  });
  test('bad input throws', () => {
    assert.throws(() => saveFilePlan({ row: 3, offset: 0 }, 1), RangeError);
    assert.throws(() => saveFilePlan(null, 1), RangeError);
    assert.throws(() => saveFilePlan({ row: 0, offset: 0 }, 15), RangeError);
    assert.throws(() => saveFilePlan({ row: 0, offset: 0 }, -1), RangeError);
    assert.throws(() => saveFilePlan({ row: 0, offset: 0 }, 1.5), RangeError);
  });
});

describe('#257 saveFilesUsed', () => {
  test('bit N is file N+1', () => {
    const used = saveFilesUsed(0b10011);
    assert.equal(used.length, SAVE_FILES);
    assert.deepEqual(used.slice(0, 6), [true, true, false, false, true, false]);
  });
  test('null for a value that is not a u16', () => {
    for (const v of [null, -1, 0x10000, 1.5, '1']) assert.equal(saveFilesUsed(v), null);
  });
});

describe('#257 Save screen address entries', () => {
  test('are confirmed by the Tier 2 save scenarios, with their source kept', () => {
    for (const n of ['saveScreenState', 'saveCardRow', 'saveFileRow', 'saveFileOffset', 'saveFileScrolling', 'saveConfirmRow', 'saveSlotMask']) {
      const e = byName(n);
      assert.ok(e, n);
      assert.equal(e.status, 'confirmed', n);
      assert.match(e.scenario, /^harness\/scenarios\/save-boot-32[ab]-/, n);
      assert.match(e.source, /ff7-decomp@33ce78c \(reference only, no code\)/, n);
    }
  });
  test('the file list table lays out as a MenuTable at menus + 0x12', () => {
    const table = 0x801e379c + 0x12;
    assert.equal(byName('saveFileOffset').address, table + 0x02);
    assert.equal(byName('saveFileScrolling').address, table + 0x08);
    assert.equal(byName('saveFileRow').address, table + 0x0b);
    assert.equal(byName('saveCardRow').address, 0x801e379c + 0x0b);
    assert.equal(byName('saveConfirmRow').address, 0x801e3808 + 0x12 + 0x0b);
  });
  test('the Save overlay id follows the main menu order (Save is row 9 → id 10)', () => {
    assert.equal(MENU_OVERLAY_SAVE, 10);
  });
});

describe('#257 save-screen scenarios', () => {
  test('committed files equal save-screen-scenarios.js (run node runner/test/unit/save-screen-scenarios.js to fix)', () => {
    for (const s of SCENARIOS) {
      const file = path.join(DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify(s, null, 2)}\n`, file);
    }
  });
  test('every scenario loads as tier 2 with at most 8 metrics; the save scenarios end in a world-map card check', () => {
    for (const s of SCENARIOS) {
      const sc = loadScenario(JSON.parse(readFileSync(path.join(DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
    }
    for (const s of SAVES) {
      const sc = loadScenario(s, { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.equal(sc.asserts.find((a) => a.kind === 'card').module, 3, s.name);
    }
  });
  test('the probes (attempt 2) use fixed waits only, so they always reach the end', () => {
    for (const s of PROBES) {
      const opened = s.input.findIndex((x) => x.wait?.until?.mem === 'row0');
      assert.ok(opened > 0 && s.input.slice(opened + 1).every((x) => !x.wait?.until), s.name);
      assert.ok(!s.assert.some((a) => 'card' in a || 'expect' in a), s.name);
    }
  });
  test('the acceptance saves to file 2 or 3', () => {
    assert.ok([1, 2].includes(TARGETS[0].file));
  });
  test('each scenario plays its plan step by step and waits for the target file\'s mask bit', () => {
    for (const [i, s] of SAVES.entries()) {
      const plan = saveFilePlan(LIST_START, TARGETS[i].file);
      const downs = s.input.filter((x) => x.buttons?.includes('down'));
      assert.equal(downs.length, plan.steps.length, s.name);
      const rowWaits = s.input.filter((x) => x.wait?.until?.mem === 'file_row' && x.wait.timeout > 1).map((x) => x.wait.until.equals);
      const offWaits = s.input.filter((x) => x.wait?.until?.mem === 'file_off' && x.wait.timeout > 1).map((x) => x.wait.until.equals);
      assert.deepEqual(rowWaits, plan.steps.filter((p) => !p.scrolls).map((p) => p.row), s.name);
      assert.deepEqual(offWaits, plan.steps.filter((p) => p.scrolls).map((p) => p.offset), s.name);
      const maskWait = s.input.find((x) => x.metric === 'mask_wait');
      assert.equal(maskWait.wait.until.equals, maskAfter(TARGETS[i].file), s.name);
    }
  });
  test('the screen states the scripts wait for are the source\'s', () => {
    assert.deepEqual(SAVE_SCREEN, { card: 0, file: 1, checking: 2, checked: 3, saving: 4, format: 6, confirm: 7 });
  });
});
