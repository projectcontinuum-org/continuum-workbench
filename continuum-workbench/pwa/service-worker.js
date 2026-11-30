/*
 * Caches the workbench's static build files so repeat visits skip the network.
 *
 * build-pwa.js prepends `self.__CONTINUUM_PWA__ = { buildId, assets }`, where `assets` lists every cacheable file of this
 * build relative to the worker's scope. Only those files are ever touched: pages (the backend sets its connection-token
 * cookie when it serves them), the JSON-RPC/WebSocket services and the user's files all go straight to the network.
 *
 * Chunk file names are not content-hashed in every build mode, so each build gets its own cache and an older one is
 * deleted on activation; a file is never served from a different build than the page that asked for it.
 */
const { buildId, assets } = self.__CONTINUUM_PWA__;
const CACHE_PREFIX = 'continuum-workbench-';
const CACHE_NAME = CACHE_PREFIX + buildId;
const assetSet = new Set(assets);

function assetPath(requestUrl) {
    const url = new URL(requestUrl);
    const scope = new URL(self.registration.scope);
    if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) {
        return undefined;
    }
    try {
        return decodeURIComponent(url.pathname.slice(scope.pathname.length));
    } catch {
        return undefined;
    }
}

async function cacheFirst(event) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: true, ignoreVary: true });
    if (cached) {
        return cached;
    }
    const response = await fetch(event.request);
    // Only complete same-origin replies: a redirect to a login page or a partial reply must not be stored as the file.
    if (response.status === 200 && response.type === 'basic') {
        event.waitUntil(cache.put(event.request, response.clone()));
    }
    return response;
}

self.addEventListener('install', event => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names
            .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET' || request.mode === 'navigate' || request.headers.has('range')) {
        return;
    }
    const path = assetPath(request.url);
    if (path !== undefined && assetSet.has(path)) {
        event.respondWith(cacheFirst(event));
    }
});
