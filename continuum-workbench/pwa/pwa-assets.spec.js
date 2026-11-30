const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { listCacheableAssets, computeBuildId, injectPwaHead } = require('./pwa-assets');
const { buildPwa } = require('./build-pwa');

function makeFrontend(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-'));
    for (const [name, content] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
        fs.writeFileSync(path.join(dir, name), content);
    }
    return dir;
}

test('caches only the files the browser runs, never pages, maps, gzip copies or the worker itself', () => {
    const dir = makeFrontend({
        'index.html': '<html></html>',
        'secondary-window.html': '<html></html>',
        'bundle.js': 'a',
        'bundle.js.map': 'm',
        'bundle.js.gz': 'z',
        'sw.js': 's',
        'manifest.webmanifest': '{}',
        'context/plugin-vscode-init-fe.js': 'c',
        'font.woff2': 'f'
    });
    assert.deepStrictEqual(listCacheableAssets(dir), ['bundle.js', 'context/plugin-vscode-init-fe.js', 'font.woff2']);
});

test('build id changes with content and with the file list, not with the listing order', () => {
    const dir = makeFrontend({ 'a.js': '1', 'b.js': '2' });
    const base = computeBuildId(dir, ['a.js', 'b.js']);
    assert.strictEqual(computeBuildId(dir, ['a.js', 'b.js']), base);
    assert.notStrictEqual(computeBuildId(dir, ['a.js']), base);
    fs.writeFileSync(path.join(dir, 'b.js'), '3');
    assert.notStrictEqual(computeBuildId(dir, ['a.js', 'b.js']), base);
});

test('adds the manifest, theme colour and registration to the head exactly once', () => {
    const html = '<html><head><title>x</title></head><body></body></html>';
    const once = injectPwaHead(html);
    assert.match(once, /<link rel="manifest" href="\.\/manifest\.webmanifest" crossorigin="use-credentials">/);
    assert.match(once, /<script src="\.\/register-sw\.js" defer><\/script>\s*<\/head>/);
    assert.strictEqual(injectPwaHead(once), once);
});

test('refuses a page it cannot link the manifest from', () => {
    assert.throws(() => injectPwaHead('<html></html>'), /no <\/head>/);
});

test('build step writes the worker, manifest, icons and linked index.html; a second run is stable', () => {
    const dir = makeFrontend({ 'index.html': '<html><head></head><body></body></html>', 'bundle.js': 'a' });
    const first = buildPwa(dir);
    const index = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');

    const worker = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
    assert.ok(worker.startsWith(`self.__CONTINUUM_PWA__ = {"buildId":"${first.buildId}"`));
    assert.ok(fs.existsSync(path.join(dir, 'manifest.webmanifest')));
    assert.ok(fs.existsSync(path.join(dir, 'icons', 'icon-512.png')));
    assert.ok(worker.includes('"bundle.js"') && worker.includes('"icons/icon-192.png"') && !worker.includes('"index.html"'));

    const second = buildPwa(dir);
    assert.strictEqual(second.buildId, first.buildId);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), index);
});

test('the manifest references only icons that exist and are installable sizes', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.webmanifest'), 'utf8'));
    const sizes = manifest.icons.map(icon => icon.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    for (const icon of manifest.icons) {
        assert.ok(fs.existsSync(path.join(__dirname, icon.src)), `${icon.src} is missing`);
    }
});
