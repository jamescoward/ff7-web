// Offline support (#388), behind the Labs flag `offline`. Registered by
// js/offline.js only while the flag is on. Original project code,
// GPL-2.0-or-later.
//
// What it stores: only the files named in precache.json, which the preview
// build generates from the built site (tools/preview/lib.js). Nothing else is
// ever written to the cache: not a file the user picked (those are read
// locally and never fetched), not a blob: URL, not a request off the list.
// It fetches only precache.json and the files on it, from its own folder.
//
// Strategy: network first, the cache when the network fails. Online, every
// load gets the deployed build, so a new deploy is never hidden by an old
// cache; offline, the stored build runs. A new deploy changes the list's
// version; the page then registers sw.js?v=<version>, the new worker stores
// the new build, and the old one's cache is deleted.
//
// Scope: each preview folder (main/, pr-<n>/) has its own worker, scoped to
// its folder. Cache storage is shared by the whole origin, so every cache name
// carries the scope, and a worker only ever deletes caches of its own scope.
'use strict';

const PREFIX = 'ff7web-offline';
const SCOPE = self.registration.scope; // e.g. https://host/ff7-web/main/
const OWN = `${PREFIX} ${SCOPE} `; // cache names: "<prefix> <scope> <version>"
const LIST_URL = new URL('precache.json', SCOPE).href;

let allowed = null; // Set of absolute URLs on the list, for the active cache.
let activeCache = null; // name of the cache this worker serves from.

const inScope = (href) => href.startsWith(SCOPE) && !href.includes('#');

async function readList(response) {
  const list = await response.json();
  if (!list || list.format !== 1 || typeof list.version !== 'string' || !/^[0-9a-f]{8,64}$/.test(list.version)
    || !Array.isArray(list.files)) throw new Error('bad precache list');
  const urls = [];
  for (const f of list.files) {
    if (typeof f !== 'string' || !f || f.startsWith('/') || f.includes('..') || f.includes('?') || f.includes(':')) continue;
    const href = new URL(f, SCOPE).href;
    if (inScope(href)) urls.push(href);
  }
  return { version: list.version, urls };
}

// The cache keeps the list beside the files, under a key that is itself on
// no list, so a restarted worker knows what it may serve.
const LIST_KEY = new URL('precache.json?stored', SCOPE).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const res = await fetch(LIST_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`precache list: HTTP ${res.status}`);
    const { version, urls } = await readList(res.clone());
    const name = OWN + version;
    const cache = await caches.open(name);
    // Bypass the HTTP cache so one build's files are stored together.
    await cache.addAll(urls.map((u) => new Request(u, { cache: 'reload' })));
    await cache.put(LIST_KEY, new Response(JSON.stringify({ format: 1, version, urls }),
      { headers: { 'content-type': 'application/json' } }));
    await self.skipWaiting();
  })());
});

async function currentCache() {
  if (activeCache) return activeCache;
  // The newest complete cache of this scope: one with its stored list.
  for (const name of (await caches.keys()).filter((n) => n.startsWith(OWN)).reverse()) {
    const c = await caches.open(name);
    const stored = await c.match(LIST_KEY);
    if (!stored) continue;
    const { urls } = await stored.json();
    allowed = new Set(urls);
    activeCache = name;
    return name;
  }
  return null;
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // The cache this worker just filled is the last one opened with a list;
    // find it, then delete every other cache of this scope (older builds).
    activeCache = null;
    const names = (await caches.keys()).filter((n) => n.startsWith(OWN));
    let keep = null;
    for (const name of names) {
      const c = await caches.open(name);
      if (await c.match(LIST_KEY)) keep = name; // keys() is in creation order
    }
    for (const name of names) if (name !== keep) await caches.delete(name);
    await currentCache();
    await self.clients.claim();
  })());
});

// The page's navigation is answered by the stored index.html (the URL may
// carry ?labs=...); every other request must match a listed URL exactly.
function listedKey(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  const bare = url.origin + url.pathname;
  if (request.mode === 'navigate' && (bare === SCOPE || bare === `${SCOPE}index.html`)) return `${SCOPE}index.html`;
  if (url.search || !inScope(url.href)) return null;
  return url.href;
}

self.addEventListener('fetch', (event) => {
  const key = listedKey(event.request);
  if (!key) return; // Not ours: the browser handles it as if there were no worker.
  event.respondWith((async () => {
    try {
      return await fetch(event.request);
    } catch (err) {
      let why = `network: ${err?.message ?? err}`;
      try {
        const name = await currentCache();
        if (!name) why += '; no cache';
        else if (!allowed.has(key)) why += `; not on ${name}'s list`;
        else {
          const hit = await (await caches.open(name)).match(key);
          if (hit) return hit;
          why += `; missing from ${name}`;
        }
      } catch (e) { why += `; cache: ${e?.message ?? e}`; }
      report(event.clientId || event.resultingClientId, `${key}: ${why}`);
      throw err;
    }
  })());
});

// A listed file that could be served neither from the network nor from the
// cache: tell the page (a message only, to the page that asked; nothing is
// stored or sent anywhere else). For debugging on a device and in tests.
function report(clientId, text) {
  self.clients.get(clientId || '').then((c) => c?.postMessage({ ff7webOffline: text })).catch(() => {});
}
