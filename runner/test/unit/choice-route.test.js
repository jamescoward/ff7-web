// #168 (fourth to sixth budgets): the choice-route probes are generated, load
// as tier 2 scenarios with at most 8 metrics, and fit the scenario cap. World
// probes (fifth budget, attempt 3) boot on the world map and report map_cur.
// Original project code, GPL-2.0-or-later.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PROBES, SCENARIOS } from './choice-route-scenarios.js';
import { loadScenario } from '../../scenario.js';
import { MAX_SCENARIOS } from '../../tier2.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(HERE, '../../../harness/scenarios');
const SAVES = path.resolve(HERE, '../../../harness/saves');

describe('#168 choice-route probes', () => {
  test('committed files equal choice-route-scenarios.js (run node runner/test/unit/choice-route-scenarios.js to fix)', () => {
    for (const s of SCENARIOS) {
      const file = path.join(DIR, `${s.name}.json`);
      assert.equal(readFileSync(file, 'utf8'), `${JSON.stringify(s, null, 2)}\n`, file);
    }
  });

  test('every probe loads as tier 2 with at most 8 metrics, and its save is the named field', () => {
    for (const [i, s] of SCENARIOS.entries()) {
      loadScenario(JSON.parse(readFileSync(path.join(DIR, `${s.name}.json`), 'utf8')), { allowTier2: true });
      assert.ok(s.metrics.length <= 8, s.name);
      const save = JSON.parse(readFileSync(path.join(SAVES, `${PROBES[i].save}.json`), 'utf8'));
      assert.equal(save.field.id, PROBES[i].field, s.name);
      // A world probe boots on the world map (module state 3) at location `field` and reports the field it enters.
      if (PROBES[i].world) {
        assert.equal(save.module.state, 3, s.name);
        assert.ok(s.metrics.includes('map_cur'), s.name);
        // Fifth budget attempt 3 pressed Circle before window 0 opened and never left the world map:
        // the entry waits 600 frames first, as #140's measured 7i.
        const first = s.input.findIndex((x) => x.buttons?.includes('circle'));
        assert.ok(s.input.slice(0, first).some((x) => x.wait?.frames >= 600), s.name);
      }
    }
  });

  test('every route step talks with ask noted and reports its own metrics', () => {
    for (const s of SCENARIOS) {
      const routes = s.input.filter((x) => x.route?.to.model !== undefined);
      assert.ok(routes.length > 0);
      // Sixth budget attempt 3: a gateway route first, which reports its outcome as g and talks to no one.
      for (const { route } of s.input.filter((x) => x.route?.to.gateway !== undefined)) {
        assert.equal(route.report.outcome, 'g');
        assert.ok(s.metrics.includes('g'), s.name);
      }
      for (const { route } of routes) {
        assert.equal(route.ask, 'note');
        assert.ok(route.talk > 0);
        const k = route.to.model;
        assert.equal(route.report.outcome, `o${k}`);
        assert.equal(route.report.talk, `t${k}`);
        assert.equal(route.report.ask, `a${k}`);
        assert.ok(route.scene > 0, 'scene drives handle leaving field mode (attempt 2: outcome 4)');
        assert.ok(route.battle.length > 0, 'battles are fought (fourth budget attempt 3: timed out in a battle)');
        assert.equal(route.report.battles, `b${k}`);
      }
    }
  });

  test('tier 2 scenarios fit the cap', () => {
    const tier2 = readdirSync(DIR).filter((f) => f.endsWith('.json') && JSON.parse(readFileSync(path.join(DIR, f), 'utf8')).tier === 2);
    assert.ok(tier2.length <= MAX_SCENARIOS, `${tier2.length}`);
  });
});
