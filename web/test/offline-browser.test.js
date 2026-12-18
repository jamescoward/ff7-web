// Offline support (#388): the Labs flag `offline` and its service worker, on
// a site assembled by the preview build (tools/preview/lib.js), served from
// one origin in two preview folders (main/ and pr-1/), like gh-pages.
// Tests that boot a program need the core (core/build.sh, core/web/link.sh).
// The test program is original homebrew built at test time (no game data).
// Original project code, GPL-2.0-or-later.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import { buildExe as buildVblankCounter } from '../../runner/synth/vblank-counter.js';
import { buildSite, PRECACHE, writePrecache } from '../../tools/preview/lib.js';
import { BROWSERS, CORE_BUILT, launch, loadPlaywright, until, WEB } from './helpers.js';

const pw = loadPlaywright();
const NEEDS_CORE = CORE_BUILT ? false : 'web/core/ is not built (core/build.sh, core/web/link.sh)';
const SLOTS = ['main', 'pr-1'];

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
};

let tmp;
let pages;
let server;
let origin;
const requests = []; // every path the server was asked for
let down = false; // the server drops every connection (no network)

/** Rebuild one slot's site from web/ (fresh preview build). */
function build(slot) {
  rmSync(path.join(pages, slot), { recursive: true, force: true });
  buildSite({ out: path.join(pages, slot), webDir: WEB, slot });
}

before(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), 'offline-'));
  pages = path.join(tmp, 'pages');
  for (const slot of SLOTS) build(slot);
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    requests.push(url.pathname + url.search);
    if (down) { req.socket.destroy(); return; }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(pages, path.normalize(rel));
    if (!file.startsWith(pages + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server?.close();
  rmSync(tmp, { recursive: true, force: true });
});

const listOf = (slot) => JSON.parse(readFileSync(path.join(pages, slot, PRECACHE), 'utf8'));
const scope = (slot) => `${origin}/${slot}/`;

/** Registrations and this origin's cache names, read in the page. */
const swState = (page) => page.evaluate(async () => ({
  regs: (await navigator.serviceWorker.getRegistrations()).map((r) => ({
    scope: r.scope, script: (r.active ?? r.waiting ?? r.installing)?.scriptURL ?? null, active: Boolean(r.active),
  })),
  caches: await caches.keys(),
}));
/** Every key in one cache. */
const cacheKeys = (page, name) => page.evaluate(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url).sort(), name);
const ownCaches = (state, slot) => state.caches.filter((n) => n.startsWith(`ff7web-offline ${scope(slot)} `));

// "Offline": the server drops every connection (a real network failure, which is
// what the worker falls back on), and on Chromium the context is also set offline
// (context.setOffline). WebKit's setOffline makes a reload fail inside Playwright
// ("WebKit encountered an internal error", CI run on PR #390) before the page's
// worker is asked, so WebKit gets the dropped connections only.
async function setNetwork(context, name, online) {
  down = !online;
  if (name === 'chromium') await context.setOffline(!online);
}

// The page's main module has run (WebKit can resolve reload() before it does).
// On a timeout, the error carries what the page saw, for a CI log (#388: WebKit
// sometimes doesn't start after an offline reload; not reproduced locally).
const trail = new WeakMap(); // page -> lines (console, failed requests)
async function appUp(page) {
  const since = requests.length;
  try {
    await until(() => page.evaluate(() => Boolean(window.ff7web)).catch(() => false), { timeout: 20_000, what: 'the app to start' });
  } catch (e) {
    const state = await page.evaluate(() => ({
      readyState: document.readyState, title: document.title, controlled: Boolean(navigator.serviceWorker?.controller),
      scripts: [...document.scripts].map((s) => s.src),
    })).catch((err) => ({ evaluate: err.message }));
    e.message += `\nurl: ${page.url()}\npage: ${JSON.stringify(state)}\nserver saw: ${JSON.stringify(requests.slice(since))}`
      + `\npage trail (last 40):\n${(trail.get(page) ?? []).slice(-40).join('\n')}`;
    throw e;
  }
}
async function watch(page) {
  // The worker's reports of a listed file it could not serve (sw.js, report()).
  await page.addInitScript(() => {
    navigator.serviceWorker?.addEventListener('message', (e) => {
      if (e.data?.ff7webOffline) console.warn(`[sw] ${e.data.ff7webOffline}`);
    });
    navigator.serviceWorker?.startMessages?.();
  });
  const lines = [];
  trail.set(page, lines);
  page.on('console', (m) => lines.push(`console.${m.type()}: ${m.text()}`));
  page.on('requestfailed', (r) => lines.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) lines.push(`navigated: ${f.url()}`); });
  page.on('load', () => lines.push('load'));
}

async function open(context, slot, query = '') {
  const page = await context.newPage();
  await watch(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${scope(slot)}${query}`);
  await appUp(page);
  await page.evaluate(() => window.ff7web.offline.ready);
  return { page, errors };
}

/** Wait until the slot's worker is active with the given precache version, alone in its caches. */
async function untilInstalled(page, slot, version) {
  await until(async () => {
    const s = await swState(page);
    const reg = s.regs.find((r) => r.scope === scope(slot));
    const own = ownCaches(s, slot);
    return reg?.active && reg.script?.endsWith(`sw.js?v=${version}`) && own.length === 1 && own[0].endsWith(` ${version}`);
  }, { timeout: 20_000, what: `${slot}'s worker at ${version}` });
}

for (const name of BROWSERS) {
  describe(name, () => {
    let browser;
    let skip = false;
    before(async () => {
      const r = await launch(pw, name);
      skip = r.skip ?? false;
      browser = r.browser;
    });
    after(() => browser?.close());

    test('flag off: no service worker is registered and no cache is made', async (t) => {
      if (skip) return t.skip(skip);
      const context = await browser.newContext();
      try {
        const { page, errors } = await open(context, 'main');
        await page.evaluate(() => window.ff7web.offline.settled());
        const s = await swState(page);
        assert.deepEqual(s.regs, []);
        assert.deepEqual(s.caches, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });

    test('flag on: offline reload starts the app and the core, a homebrew program boots, and the cache holds only listed files',
      { skip: NEEDS_CORE }, async (t) => {
        if (skip) return t.skip(skip);
        const context = await browser.newContext();
        try {
          const { version, files } = listOf('main');
          const first = requests.length;
          let { page } = await open(context, 'main', '?labs=offline');
          await untilInstalled(page, 'main', version);
          await page.evaluate(() => window.ff7web.ready);

          // Online and controlled by the worker: a reload, an off-list request and a blob: URL store nothing.
          await page.reload();
          await appUp(page);
          await page.evaluate(() => window.ff7web.ready);
          assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'the reloaded page is controlled');
          await page.evaluate(async () => {
            const u = URL.createObjectURL(new Blob(['x']));
            await fetch(u);
            URL.revokeObjectURL(u);
            await fetch('not-listed.json');
            await fetch('js/main.js?x=1');
          });
          const [cacheName] = ownCaches(await swState(page), 'main');
          const expected = [...files.map((f) => `${scope('main')}${f}`), `${scope('main')}precache.json?stored`].sort();
          assert.deepEqual(await cacheKeys(page, cacheName), expected, 'the cache holds exactly the listed files (and the stored list)');

          await setNetwork(context, name, false);
          let errors = [];
          if (name === 'webkit') {
            // Playwright's Linux WebKit fails sub-resources of a reload made while the old page's
            // core is running (CI on PR #390: 3 of 6 runs, "internal error", the worker's fetch
            // handler never runs), while the owner's iPhone check of the same build passed
            // (2026-12-18). WebKit opens the page again in a fresh tab instead; Chromium reloads.
            await page.close();
            ({ page, errors } = await open(context, 'main', '?labs=offline'));
          } else {
            page.on('pageerror', (e) => errors.push(e.message));
            await page.reload();
            await appUp(page);
          }
          await page.evaluate(() => window.ff7web.ready); // the core loaded with no network
          assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), 'the page is served by the worker');

          // A file the user picks is read locally and never stored.
          await page.setInputFiles('#file-input', { name: 'vblank-counter.exe', mimeType: 'application/octet-stream', buffer: buildVblankCounter() });
          await until(() => page.evaluate(() => Boolean(window.ff7web.backend?.loaded)), { what: 'the program to boot offline' });
          await until(() => page.evaluate(() => window.ff7web.drawnFrame() > 3), { what: 'frames offline' });
          // A blob: URL and an off-list request are not stored either.
          await page.evaluate(async () => {
            const u = URL.createObjectURL(new Blob(['x']));
            await fetch(u);
            URL.revokeObjectURL(u);
            await fetch('not-listed.json').catch(() => {});
          });
          assert.deepEqual(await cacheKeys(page, cacheName), expected, 'still only the listed files');
          // WebKit reports a failed load as a page error even when the page catches it. Two loads
          // fail offline by design: offline.js's check of precache.json, and this test's off-list fetch.
          const expectedOffline = /^(TypeError: Load failed|\S*\/main\/(precache|not-listed)\.json\.)$/;
          assert.deepEqual(errors.filter((m) => !(name === 'webkit' && m.split('\n').every((l) => expectedOffline.test(l.trim())))), []);

          // Everything the page and the worker asked the server for was in main/, and was the list,
          // the worker script, or a listed file: the worker sends nothing anywhere else.
          const allowed = new Set(['/main/', '/main/precache.json', `/main/sw.js?v=${version}`, '/main/?labs=offline', '/main/not-listed.json', '/main/js/main.js?x=1',
            ...files.map((f) => `/main/${f}`)]);
          const extra = requests.slice(first).filter((r) => !allowed.has(r));
          assert.deepEqual(extra, [], 'no request off the list');

          // Back online, switching the flag off unregisters the worker and deletes its cache.
          await setNetwork(context, name, true);
          await page.evaluate(async () => {
            window.ff7web.labs.setFlag('offline', false);
            await window.ff7web.offline.settled();
          });
          const s = await swState(page);
          assert.deepEqual(s.regs, []);
          assert.deepEqual(ownCaches(s, 'main'), []);
        } finally {
          down = false;
          await context.close();
        }
      });

    test('a new deploy replaces the old cache, and online loads use the new build', async (t) => {
      if (skip) return t.skip(skip);
      const context = await browser.newContext();
      try {
        const v1 = listOf('pr-1').version;
        const { page } = await open(context, 'pr-1', '?labs=offline');
        await untilInstalled(page, 'pr-1', v1);

        // Deploy: a changed file and a new list.
        const css = path.join(pages, 'pr-1', 'css', 'app.css');
        appendFileSync(css, '\n/* deploy-2 */\n');
        const v2 = writePrecache(path.join(pages, 'pr-1')).version;
        assert.notEqual(v2, v1);

        await page.reload();
        await appUp(page);
        await page.evaluate(() => window.ff7web.offline.ready);
        const fresh = await page.evaluate(async () => (await fetch('css/app.css')).text());
        assert.ok(fresh.includes('deploy-2'), 'online, the page gets the new build at once');
        await untilInstalled(page, 'pr-1', v2); // the old version's cache is gone
        const [name] = ownCaches(await swState(page), 'pr-1');
        const stored = await page.evaluate(async ([n, u]) => (await (await caches.open(n)).match(u)).text(), [name, `${scope('pr-1')}css/app.css`]);
        assert.ok(stored.includes('deploy-2'), 'the new cache holds the new build');

        await setNetwork(context, name, false);
        await page.reload();
        await appUp(page);
        await page.evaluate(() => window.ff7web.offline.ready);
        const offlineCss = await page.evaluate(async () => (await fetch('css/app.css')).text());
        assert.ok(offlineCss.includes('deploy-2'), 'offline, the new build is served');
        await setNetwork(context, name, true);
      } finally {
        down = false;
        await context.close();
        build('pr-1');
      }
    });

    test('each preview folder has its own worker and caches; switching one off leaves the other', async (t) => {
      if (skip) return t.skip(skip);
      const context = await browser.newContext();
      try {
        const a = await open(context, 'main', '?labs=offline');
        await untilInstalled(a.page, 'main', listOf('main').version);
        const b = await open(context, 'pr-1', '?labs=offline');
        await untilInstalled(b.page, 'pr-1', listOf('pr-1').version);

        let s = await swState(a.page);
        assert.deepEqual(s.regs.map((r) => r.scope).sort(), [scope('main'), scope('pr-1')]);
        assert.equal(ownCaches(s, 'main').length, 1);
        assert.equal(ownCaches(s, 'pr-1').length, 1);
        // main's cache holds only main/ files.
        const keys = await cacheKeys(a.page, ownCaches(s, 'main')[0]);
        assert.ok(keys.every((k) => k.startsWith(scope('main'))));

        // Without the flag, pr-1 removes its own worker only.
        await b.page.goto(scope('pr-1'));
        await b.page.evaluate(() => window.ff7web.offline.settled());
        s = await swState(a.page);
        assert.deepEqual(s.regs.map((r) => r.scope), [scope('main')]);
        assert.equal(ownCaches(s, 'main').length, 1);
        assert.deepEqual(ownCaches(s, 'pr-1'), []);
      } finally { await context.close(); }
    });
  });
}
