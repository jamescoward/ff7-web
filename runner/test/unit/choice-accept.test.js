// #168 acceptance (seventh budget, attempt 3): the generated choice-cursor
// scenarios match their generator, load as tier 2 with at most 8 metrics,
// boot the named saves, and stop the route at the choice (ask 'stop').
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANDIDATES, SCENARIOS } from './choice-accept-scenarios.js';
import { loadScenario } from '../../scenario.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(HERE, '../../../harness/scenarios');
const SAVES = path.resolve(HERE, '../../../harness/saves');

describe('#168 choice acceptance scenarios', () => {
  test('committed files equal choice-accept-scenarios.js (run node runner/test/unit/choice-accept-scenarios.js to fix)', () => {
    for (const s of SCENARIOS) {
      const file = path.join(DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify(s, null, 2)}\n`, file);
    }
  });

  test('four scenarios per candidate, each tier 2 with at most 8 metrics and a rerun match', () => {
    assert.equal(SCENARIOS.length, CANDIDATES.length * 4);
    for (const s of SCENARIOS) {
      loadScenario(JSON.parse(readFileSync(path.join(DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      assert.ok(s.assert.some((a) => a.sameState === 'rerun'), s.name);
    }
  });

  test('saves boot where the candidate says, and the route stops at the choice', () => {
    for (const c of CANDIDATES) {
      const save = JSON.parse(readFileSync(path.join(SAVES, `${c.save}.json`), 'utf8'));
      // A world candidate boots on the world map (module state 3) and walks into its field.
      if (c.world) assert.equal(save.module.state, 3);
      else assert.equal(save.field.id, c.field);
    }
    for (const s of SCENARIOS) {
      const routes = s.input.filter((x) => x.route);
      assert.equal(routes.length, 1, s.name);
      assert.equal(routes[0].route.ask, 'stop', s.name);
      assert.ok(routes[0].route.talk > 0, s.name);
    }
  });

  test('window 0 is the window of semantic/addresses.js dialogPointer and dialogPointerY', async () => {
    const { ADDRESS_TABLE } = await import('../../../semantic/addresses.js');
    const byName = Object.fromEntries(ADDRESS_TABLE.entries.map((e) => [e.name, e]));
    const s = SCENARIOS.find((x) => x.name.endsWith('-kalm-8'));
    assert.equal(Number(s.memory.ptr.addr), byName.dialogPointer.address);
    assert.equal(Number(s.memory.y.addr), byName.dialogPointerY.address);
  });
});
