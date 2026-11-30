const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCOPE = 'https://workbench.example/';
const source = fs.readFileSync(path.join(__dirname, 'service-worker.js'), 'utf8');

const COMPLETE_REPLY = { status: 200, type: 'basic', clone: () => 'copy' };

function loadWorker({ cached = new Map(), caches: existingCaches = [], reply = COMPLETE_REPLY } = {}) {
    const listeners = {};
    const stored = new Map();
    const deleted = [];
    const fetched = [];
    const self = {
        __CONTINUUM_PWA__: { buildId: 'b2', assets: ['bundle.js', 'sub dir/chunk é.js'] },
        registration: { scope: SCOPE },
        addEventListener: (type, listener) => { listeners[type] = listener; },
        skipWaiting: async () => 'skipped',
        clients: { claim: async () => 'claimed' }
    };
    const cache = {
        match: async request => cached.get(request.url),
        put: async (request, response) => { stored.set(request.url, response); }
    };
    const context = {
        self,
        URL,
        caches: {
            open: async () => cache,
            keys: async () => existingCaches,
            delete: async name => { deleted.push(name); return true; }
        },
        fetch: async request => { fetched.push(request.url); return reply; }
    };
    vm.runInNewContext(source, context);
    return { listeners, stored, deleted, fetched };
}

function dispatchFetch(worker, url, { method = 'GET', mode = 'no-cors', headers = [] } = {}) {
    const result = { responded: undefined, waited: [] };
    worker.listeners.fetch({
        request: { url, method, mode, headers: { has: name => headers.includes(name) } },
        respondWith: promise => { result.responded = promise; },
        waitUntil: promise => { result.waited.push(promise); }
    });
    return result;
}

test('lets everything outside the build go to the network', () => {
    const worker = loadWorker();
    const passThrough = [
        [SCOPE + 'services/ws'],
        [SCOPE + 'file/home/user/bundle.js'],
        ['https://other.example/bundle.js'],
        [SCOPE + 'bundle.js', { method: 'POST' }],
        [SCOPE + 'bundle.js', { mode: 'navigate' }],
        [SCOPE + 'bundle.js', { headers: ['range'] }],
        [SCOPE + 'index.html']
    ];
    for (const [url, options] of passThrough) {
        assert.strictEqual(dispatchFetch(worker, url, options).responded, undefined, url);
    }
});

test('serves a cached build file without touching the network', async () => {
    const hit = { status: 200, type: 'basic' };
    const worker = loadWorker({ cached: new Map([[SCOPE + 'bundle.js?v=1', hit]]) });
    const { responded } = dispatchFetch(worker, SCOPE + 'bundle.js?v=1');
    assert.strictEqual(await responded, hit);
    assert.deepStrictEqual(worker.fetched, []);
});

test('fetches and stores a build file on first use, including names with spaces and accents', async () => {
    const worker = loadWorker();
    const url = SCOPE + 'sub%20dir/chunk%20%C3%A9.js';
    const result = dispatchFetch(worker, url);
    await result.responded;
    await Promise.all(result.waited);
    assert.deepStrictEqual(worker.fetched, [url]);
    assert.strictEqual(worker.stored.get(url), 'copy');
});

test('does not store replies that are not a complete same-origin file', async () => {
    const notStored = [
        { status: 206, type: 'basic', clone: () => 'copy' },
        { status: 404, type: 'basic', clone: () => 'copy' },
        { status: 200, type: 'cors', clone: () => 'copy' },
        { status: 200, type: 'opaqueredirect', clone: () => 'copy' }
    ];
    for (const reply of notStored) {
        const worker = loadWorker({ reply });
        const result = dispatchFetch(worker, SCOPE + 'bundle.js');
        assert.strictEqual(await result.responded, reply);
        assert.deepStrictEqual(result.waited, []);
        assert.strictEqual(worker.stored.size, 0);
    }
});

test('activation drops caches of other builds only', async () => {
    const worker = loadWorker({ caches: ['continuum-workbench-b1', 'continuum-workbench-b2', 'other-app'] });
    const waited = [];
    worker.listeners.activate({ waitUntil: promise => waited.push(promise) });
    await Promise.all(waited);
    assert.deepStrictEqual(worker.deleted, ['continuum-workbench-b1']);
});
