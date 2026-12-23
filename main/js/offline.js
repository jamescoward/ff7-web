// Offline support (#388), behind the Labs flag `offline` (off by default).
// Flag on: register ../sw.js for this folder, so the site (pages, scripts,
// styles, fonts, the core) loads with no network once it has been opened
// online. The disc and saves are already local. Flag off: unregister this
// folder's worker and delete its caches. Original project code,
// GPL-2.0-or-later.
//
// Only the worker for this page's own folder is touched: each preview folder
// (main/, pr-<n>/) has its own, and the others are left alone.

export const OFFLINE_FLAG = 'offline';
// The worker's cache names start with this, then the scope (see ../sw.js).
export const CACHE_PREFIX = 'ff7web-offline';

const scopeUrl = () => new URL('./', document.baseURI).href;

/** The site's precache version, or null (no list here, or offline). */
async function deployedVersion() {
  try {
    const res = await fetch(new URL('precache.json', scopeUrl()), { cache: 'no-store' });
    if (!res.ok) return null;
    const v = (await res.json())?.version;
    return typeof v === 'string' && /^[0-9a-f]{8,64}$/.test(v) ? v : null;
  } catch { return null; }
}

/**
 * Turn offline support on: register sw.js?v=<version> (a new version is a new
 * script URL, so the browser installs the new build). Resolves to
 * { state: 'on' | 'no-list' | 'offline' | 'unsupported' }.
 */
export async function enableOffline() {
  if (!('serviceWorker' in navigator)) return { state: 'unsupported' };
  const version = await deployedVersion();
  if (!version) {
    // Offline (an existing worker keeps serving), or a build with no list
    // (a local server): nothing to register.
    const reg = await navigator.serviceWorker.getRegistration(scopeUrl());
    return { state: reg ? 'offline' : 'no-list' };
  }
  const reg = await navigator.serviceWorker.register(new URL(`sw.js?v=${version}`, scopeUrl()), { scope: scopeUrl() });
  return { state: 'on', registration: reg, version };
}

/** Turn it off: unregister this folder's worker and delete its caches. */
export async function disableOffline() {
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration(scopeUrl());
    if (reg && reg.scope === scopeUrl()) await reg.unregister();
  }
  if (typeof caches !== 'undefined') {
    const own = `${CACHE_PREFIX} ${scopeUrl()} `;
    for (const name of await caches.keys()) if (name.startsWith(own)) await caches.delete(name);
  }
}

/** Follow the flag: apply it now and whenever it changes. */
export function createOffline(labs) {
  let last = Promise.resolve();
  const apply = () => {
    last = last.then(() => (labs.isOn(OFFLINE_FLAG) ? enableOffline() : disableOffline()))
      .catch((e) => ({ state: 'error', error: e?.message ?? String(e) }));
    return last;
  };
  labs.onChange((name) => { if (name === OFFLINE_FLAG) apply(); });
  return { ready: apply(), settled: () => last };
}
