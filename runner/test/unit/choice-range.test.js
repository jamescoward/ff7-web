// #328: the generated choice-range scenarios match their generator, load as
// tier 2 with at most 8 metrics, and read the ask through the same addresses
// as semantic/addresses.js (windowEntity, fieldScriptPc, fieldScripts,
// FIELD_ASK).
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANDIDATES } from './choice-accept-scenarios.js';
import { ASK, SCENARIOS, SCRIPTS, SCRIPT_PC, WINDOW_ENTITY } from './choice-range-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { ADDRESS_TABLE, FIELD_ASK } from '../../../semantic/addresses.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(HERE, '../../../harness/scenarios');

describe('#328 choice range scenarios', () => {
  test('committed files equal choice-range-scenarios.js (run node runner/test/unit/choice-range-scenarios.js to fix)', () => {
    for (const s of SCENARIOS) {
      const file = path.join(DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify(s, null, 2)}\n`, file);
    }
  });

  test('two scenarios per candidate, each tier 2 with at most 8 metrics, a rerun match and the route stopping at the choice', () => {
    assert.equal(SCENARIOS.length, CANDIDATES.length * 2);
    for (const s of SCENARIOS) {
      const sc = loadScenario(JSON.parse(readFileSync(path.join(DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.ok(s.assert.some((a) => a.sameState === 'rerun'), s.name);
      const routes = s.input.filter((x) => x.route);
      assert.equal(routes.length, 1, s.name);
      assert.equal(routes[0].route.ask, 'stop', s.name);
      // The index chain resolves: op -> pc -> ent.
      assert.equal(sc.memory.op.index.loc, sc.memory.pc);
      assert.equal(sc.memory.pc.index.loc, sc.memory.ent);
    }
  });

  test('the chain uses the semantic table\'s addresses and FIELD_ASK offsets', () => {
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    assert.equal(WINDOW_ENTITY, byName.windowEntity.address);
    assert.equal(SCRIPT_PC, byName.fieldScriptPc.address);
    assert.equal(SCRIPTS, byName.fieldScripts.address);
    assert.equal(ASK.opcode, FIELD_ASK.opcode);
    for (const k of ['window', 'first', 'last']) assert.equal(ASK[k], FIELD_ASK[k], k);
    for (const c of CANDIDATES) {
      const s = SCENARIOS.find((x) => x.name === `save-boot-38a-choice-range-${c.id}`);
      assert.equal(Number(s.memory.ent.addr), WINDOW_ENTITY + c.window);
      assert.deepEqual(s.memory.pc.index, { mem: 'ent', stride: 2 });
      assert.equal(Number(s.memory.first.deref), FIELD_ASK.first);
      assert.equal(Number(s.memory.last.deref), FIELD_ASK.last);
      assert.ok(s.assert.some((a) => a.expect?.mem === 'win' && a.expect.equals === c.window), c.id);
    }
  });
});
