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
- The worker fetches only `precache.json` and the listed files, all in its own folder. When it can serve a listed file from neither the network nor the cache, it posts `<url>: <why>` to the page that asked (a message, for debugging; nothing stored).
- `web/test/offline-browser.test.js` checks: after an online, worker-controlled reload plus an off-list fetch, a fetch with a query and a `blob:` fetch, and after booting a picked homebrew file offline, the cache keys are exactly the list (plus the stored list); and every request the server saw during the test was in `main/` and on the list, the worker script, the list itself, or the test's own two off-list fetches. Two planted faults (no cache fallback; a worker that stores everything it fetches) each fail it.

## Preview folders don't interfere
Each preview is served from `https://<owner>.github.io/ff7-web/<slot>/`, and its worker is at `<slot>/sw.js`, so its scope is `/ff7-web/<slot>/`. A worker's scope can't be wider than its script's folder (without a `Service-Worker-Allowed` header, which GitHub Pages doesn't send), so `main/` can't control `pr-1/`. Scopes end in `/`, so `pr-1/` doesn't prefix `pr-10/`. Cache storage is shared by the whole origin, which is why cache names carry the scope and a page or worker only deletes caches starting with its own scope. The browser suite registers `main/` and `pr-1/` on one origin and checks that removing one leaves the other's worker and cache.

## Not done
- **Web app manifest** (optional in the issue): not added. If one is added later, a home-screen app on iOS keeps its own storage, apart from Safari's, so memory cards and suspend states would need exporting first.
- **The iPhone itself:** not checked (Tier 3 deferred, `tier3-deferred`). Safari's service worker and Cache Storage limits, eviction, and whether a dedicated module worker's imports and `core.wasm` are served from the cache offline are covered in Chromium (and WebKit in CI), not on the device.

## WebKit CI failure (open, blocks the merge)
The boot test (flag on, core loaded, offline reload) fails intermittently on Playwright's WebKit in CI: 3 of 6 runs. Chromium passes every time, and the other three offline tests pass on WebKit, including the deploy test's offline reload. What the failure trail shows (`0d089d0` re-run, `46ca02a` re-run):

- The offline reload is answered by the worker: the page is controlled, `readyState` is `complete`, and the title is from the cached `index.html`.
- Then `js/main.js` and `css/app.css` fail with "WebKit encountered an internal error".
- The server sees no request at all, so the worker's `fetch()` never reached the network.
- The worker posts no report, so its catch path (network failed, try the cache) never ran for those requests.

Fixed along the way (test side): WebKit's `context.setOffline` broke `reload()` inside Playwright, so offline is now simulated by the server dropping connections; WebKit reports caught failed loads as page errors; `reload()` resolves before the main module runs.

Hypotheses, none tested:
1. WebKit's service-worker process is killed or stalls when the previous page had the core loaded in a dedicated worker. This test is the only one that awaits `ff7web.ready` before going offline.
2. An interaction between Playwright's WebKit network layer and service workers. Playwright documents service-worker network events as Chromium-only.

**Owner's iPhone check (chat, 2026-12-18):** offline support on the `pr-390` preview appears to work in initial testing. So the failure above is in Playwright's Linux WebKit, not in the worker on Safari. Fresh attempt 3: on WebKit, the boot test closes the page and opens it again in a fresh tab offline, instead of reloading the page whose core is running (hypothesis 1); Chromium still reloads.

What would have unblocked it (before the owner's check):
- a session that can run WebKit locally, to reproduce it and try a fresh page in place of `reload()`, or a reload with the core stopped first; or
- the owner's check of the PR preview on the iPhone (real Safari): `https://jamescoward.github.io/ff7-web/pr-390/?labs=offline`, with the checklist in the Labs panel.

## Resolution (owner decision, chat, 2026-12-18)
Fresh attempt 3 (a fresh tab instead of a reload) failed the same way on WebKit, so hypothesis 1 is ruled out. The owner decided that the boot test ("offline reload starts the app and the core…") runs on **Chromium only**, with the WebKit limitation documented here and the owner's iPhone check standing in for it. The other three offline tests still run on both browsers. WebKit reports the skip as a skip, with a reason that points to #388.
