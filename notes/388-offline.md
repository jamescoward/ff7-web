# #388: offline support (Labs flag `offline`)

## What it does
With the Labs flag `offline` on, `web/js/offline.js` fetches `precache.json` (network only) and registers `sw.js?v=<version>` for the page's own folder. The worker (`web/sw.js`):

- **install:** fetches `precache.json`, stores every listed file in a cache named `ff7web-offline <scope> <version>` (with `cache: 'reload'`, so one build's files are stored together), plus a copy of the list under `precache.json?stored`;
- **activate:** deletes every other cache of **its own scope** (older builds), then claims the page;
- **fetch:** answers only GET requests for listed URLs in its scope (a navigation to the folder or `index.html` with any query maps to `index.html`; anything else must match exactly, with no query). It goes to the network first and uses the cache only when the network fails. Every other request is left to the browser, as if there were no worker.

With the flag off, every load unregisters this folder's worker (if any) and deletes this folder's caches. `?labs=offline` is for one visit only (`js/labs.js`), so a later visit without it removes the worker. For everyday use, switch it on in the Labs panel.

## Why network first
Online, every load gets the deployed build, so an old cache can never hide a new deploy (acceptance: "never stuck on an old build"). The cost is no speed gain online, which today's site doesn't have either. Offline, the stored build runs. A slow ("lie-fi") connection waits for the network before falling back; no timeout was added (hypothesis that it matters on a phone; not measured).

## The precache list
`tools/preview/lib.js` `buildSite()` writes `precache.json` when the built site has `sw.js` at its root: `{ format: 1, version, files }`. `files` holds every file in the site except `sw.js`, `precache.json`, `preview.json`, `test/`, `bench/` and `*.map`. `version` is the first 16 hex digits of a SHA-256 over each file's path and content hash, so it changes exactly when a listed file changes. The workflow (`.github/workflows/preview.yml`, protected) already calls `buildSite`, after the core build has put `web/core/` in place, so no workflow change is needed. Sites with no `sw.js` (the existing preview tests' fixtures) are unchanged.

A local server for `web/` (the test helper, `python -m http.server`) has no `precache.json`: there, the flag registers nothing (`state: 'no-list'`).

## Game data (`docs/SECURITY.md`, "Browser runtime")
- Only listed files are written to the cache, and only by the install step. The list comes from the built site, which the asset guard has checked.
- Files the user picks are read in the page and never fetched; `blob:` URLs never reach a worker.
- The worker fetches only `precache.json` and the listed files, all in its own folder.
- `web/test/offline-browser.test.js` checks: after an online, worker-controlled reload plus an off-list fetch, a fetch with a query and a `blob:` fetch, and after booting a picked homebrew file offline, the cache keys are exactly the list (plus the stored list); and every request the server saw during the test was in `main/` and on the list, the worker script, the list itself, or the test's own two off-list fetches. Two planted faults (no cache fallback; a worker that stores everything it fetches) each fail it.

## Preview folders don't interfere
Each preview is served from `https://<owner>.github.io/ff7-web/<slot>/`, and its worker is at `<slot>/sw.js`, so its scope is `/ff7-web/<slot>/`. A worker's scope can't be wider than its script's folder (without a `Service-Worker-Allowed` header, which GitHub Pages doesn't send), so `main/` can't control `pr-1/`. Scopes end in `/`, so `pr-1/` doesn't prefix `pr-10/`. Cache storage is shared by the whole origin, which is why cache names carry the scope and a page or worker only deletes caches starting with its own scope. The browser suite registers `main/` and `pr-1/` on one origin and checks that removing one leaves the other's worker and cache.

## Not done
- **Web app manifest** (optional in the issue): not added. If one is added later, a home-screen app on iOS keeps its own storage, apart from Safari's, so memory cards and suspend states would need exporting first.
- **The iPhone itself:** not checked (Tier 3 deferred, `tier3-deferred`). Safari's service worker and Cache Storage limits, eviction, and whether a dedicated module worker's imports and `core.wasm` are served from the cache offline are covered in Chromium (and WebKit in CI), not on the device.
