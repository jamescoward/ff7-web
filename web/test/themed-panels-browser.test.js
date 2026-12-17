// Tier 1 (#288 part 2): every native panel's existing browser suite, run
// unchanged a second time with the Labs flag `menu-theme` on (the suites run
// with it off on their own). It runs them in a child `node --test` with
// web/test/with-labs.mjs preloaded and WEB_LABS=menu-theme, and passes when
// the child does. The same browsers and WEB_REQUIRE_BROWSERS apply. Run one
// suite by hand the same way:
//
//   WEB_LABS=menu-theme node --import ./web/test/with-labs.mjs --test web/test/menu-panel-browser.test.js
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { WEB, loadPlaywright } from './helpers.js';

// The panels' own browser suites (menu-theme's THEMED_PANELS: main menu,
// battle, Item, Equip, Materia, Save, Magic, Status, Order).
export const PANEL_SUITES = [
  'menu-panel-browser.test.js',
  'battle-panel-browser.test.js',
  'battle-panel-list-browser.test.js',
  'native-item-browser.test.js',
  'native-item-scroll-browser.test.js',
  'native-equip-browser.test.js',
  'native-equip-party-browser.test.js',
  'native-materia-browser.test.js',
  'native-save-browser.test.js',
  'native-magic-browser.test.js',
  'native-status-browser.test.js',
  'native-order-browser.test.js',
];

test('panel suites pass with menu-theme on', { timeout: 20 * 60 * 1000 }, async (t) => {
  if (!loadPlaywright() && process.env.WEB_REQUIRE_BROWSERS !== '1') return t.skip('playwright is not installed');
  const files = PANEL_SUITES.map((f) => path.join(WEB, 'test', f));
  // A child of `node --test` inherits NODE_TEST_CONTEXT, which would make its
  // own runner report to us in the binary protocol instead of TAP.
  const env = { ...process.env, WEB_LABS: 'menu-theme' };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, ['--import', path.join(WEB, 'test', 'with-labs.mjs'), '--test', '--test-reporter=tap', ...files], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const code = await new Promise((resolve) => child.on('close', resolve));
  const count = (k) => Number(new RegExp(`^# ${k} (\\d+)$`, 'm').exec(out)?.[1] ?? NaN);
  const failing = out.split('\n').filter((l) => /^\s*not ok /.test(l)).join('\n');
  assert.equal(code, 0, `panel suites failed with menu-theme on:\n${failing || out.slice(-4000)}`);
  assert.equal(count('fail'), 0);
  assert.ok(count('pass') > 0, 'no panel test ran');
  t.diagnostic(`menu-theme on: ${count('pass')} pass, ${count('skipped')} skipped`);
});
