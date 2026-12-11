// Test support, not a test (#288 part 2): run any browser suite with extra
// Labs flags switched on, without changing the suite. Load it with --import
// and name the flags in WEB_LABS:
//
//   WEB_LABS=menu-theme node --import ./web/test/with-labs.mjs --test web/test/menu-panel-browser.test.js
//
// It wraps Playwright's launch() so that every new browser context first
// stores the flags in localStorage (`ff7web.labs`, the key js/labs.js reads),
// merged with whatever is stored already. Flags from a suite's own ?labs= add
// to these, as they do for the owner. The script runs on every navigation, so
// a suite that switches a flag off and then reloads gets it back. Suites that
// assert a WEB_LABS flag is off fail under it, by design;
// web/test/themed-panels-browser.test.js runs only the panel suites this way.
// Original project code, GPL-2.0-or-later.
import { STORAGE_KEY } from '../js/labs.js';
import { loadPlaywright } from './helpers.js';

export const LABS = (process.env.WEB_LABS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/** Init script body: merge `names` into the stored Labs flags. Runs in the page. */
export function storeFlags({ key, names }) {
  try {
    let v = [];
    try { v = JSON.parse(window.localStorage.getItem(key)) ?? []; } catch { v = []; }
    if (!Array.isArray(v)) v = [];
    window.localStorage.setItem(key, JSON.stringify([...new Set([...v, ...names])].sort()));
  } catch { /* No storage: the suite runs as it would without the flags. */ }
}

function wrapBrowser(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const ctx = await newContext(...args);
    await ctx.addInitScript(storeFlags, { key: STORAGE_KEY, names: LABS });
    return ctx;
  };
  return browser;
}

const pw = loadPlaywright();
if (pw && LABS.length) {
  for (const name of ['chromium', 'webkit', 'firefox']) {
    const type = pw[name];
    if (!type) continue;
    const launch = type.launch.bind(type);
    type.launch = async (...args) => wrapBrowser(await launch(...args));
  }
}
