// Unit (#319): the per-frame memory reads of the semantic layer stay within
// a recorded budget (docs/ARCHITECTURE_SURVEY.md §8: a native frontend on a
// slow CPU runs this work every frame). Counts readMem calls and bytes
// against a fake backend over a synthetic memory image; no core, no game data.
//
// The budget is what the code read on 2026-12-09 (#319), measured with this
// test's own counter: mode() 3 calls / 8 bytes (gameState, prevGameState,
// movieFrame), the debug overlay's sample (web/js/overlay-state.js, the
// largest set of readers polled together) 14 calls / 30 bytes, the same in
// field, battle, world and menu. Raise a number only with a reason in the
// PR that does it: each read is a copy across the core boundary, and on a
// native port possibly a call into another thread.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { ADDRESS_TABLE } from '../../../semantic/addresses.js';
import { createSemantic } from '../../../semantic/layer.js';
import { sampleState } from '../../../web/js/overlay-state.js';

export const BUDGET = Object.freeze({
  mode: Object.freeze({ calls: 3, bytes: 8 }),
  overlay: Object.freeze({ calls: 14, bytes: 30 }),
});

const GAME_STATE = 0x8009c560;
const off = (a) => a & 0x1fffffff;
const STATES = { field: 1, battle: 2, world: 3, menu: 5 };

/** A layer over a synthetic image with gameState `gs`, and its read counter. */
function counted(gs, { extra = 0 } = {}) {
  const bytes = new Uint8Array(0x200000);
  new DataView(bytes.buffer).setInt16(off(GAME_STATE), gs, true);
  const count = { calls: 0, bytes: 0 };
  let frame = 0;
  const backend = {
    get frame() {
      return frame;
    },
    readMem(a, len) {
      count.calls += 1;
      count.bytes += len;
      // `extra` models a regression: one more read per call (test of the test).
      for (let i = 0; i < extra; i++) {
        count.calls += 1;
        count.bytes += 4;
      }
      return bytes.slice(off(a), off(a) + len);
    },
    writeMem: () => assert.fail('writeMem called'),
  };
  const layer = createSemantic({ backend, exeSha1: ADDRESS_TABLE.exe, table: ADDRESS_TABLE });
  assert.ok(layer.active, 'the synthetic layer is active');
  return {
    layer,
    count,
    reset() {
      count.calls = 0;
      count.bytes = 0;
    },
    next() {
      frame += 1;
    },
  };
}

async function measure(gs, opts) {
  const c = counted(gs, opts);
  await c.layer.mode();
  const mode = { ...c.count };
  c.reset();
  c.next();
  const sample = await sampleState(c.layer);
  for (const row of sample.rows) assert.equal(row.reason, null, `${row.key} read (${row.reason})`);
  return { mode, overlay: { ...c.count } };
}

const within = (got, budget) => got.calls <= budget.calls && got.bytes <= budget.bytes;

describe('per-frame read budget (#319)', () => {
  for (const [name, gs] of Object.entries(STATES)) {
    test(`${name}: mode() and the overlay sample stay within budget`, async () => {
      const got = await measure(gs);
      assert.ok(within(got.mode, BUDGET.mode), `mode(): ${JSON.stringify(got.mode)} > ${JSON.stringify(BUDGET.mode)}`);
      assert.ok(within(got.overlay, BUDGET.overlay), `overlay: ${JSON.stringify(got.overlay)} > ${JSON.stringify(BUDGET.overlay)}`);
    });
  }

  test('the budget is the measured cost, not a loose bound', async () => {
    // If reads get cheaper, lower BUDGET to match so the next rise is caught.
    const got = await measure(STATES.field);
    assert.deepEqual(got, { mode: BUDGET.mode, overlay: BUDGET.overlay });
  });

  test('mode() polled every frame costs the same each frame (the movie window adds no reads)', async () => {
    const c = counted(STATES.field);
    const per = [];
    for (let f = 0; f < 120; f++) {
      c.reset();
      await c.layer.mode();
      per.push(c.count.calls * 1000 + c.count.bytes);
      c.next();
    }
    assert.equal(new Set(per).size, 1, `varying cost: ${[...new Set(per)].join(', ')}`);
  });

  test('a regression (one extra read per call) fails the budget', async () => {
    const got = await measure(STATES.field, { extra: 1 });
    assert.equal(within(got.mode, BUDGET.mode), false);
    assert.equal(within(got.overlay, BUDGET.overlay), false);
  });
});
