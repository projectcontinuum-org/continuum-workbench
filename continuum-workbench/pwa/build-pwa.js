#!/usr/bin/env node
/*
 * Turns the finished `theia build` output (lib/frontend) into an installable, cacheable web app: copies the manifest,
 * icons and registration script, writes a build-specific service worker (sw.js) and links it all from index.html.
 * Runs after every `theia build`, because the build rewrites index.html.
 */
const fs = require('fs');
const path = require('path');
const { listCacheableAssets, computeBuildId, injectPwaHead } = require('./pwa-assets');

const PWA_FILES = ['manifest.webmanifest', 'register-sw.js', 'icons'];

function buildPwa(frontendDir) {
    const indexPath = path.join(frontendDir, 'index.html');
    if (!fs.existsSync(indexPath)) {
        throw new Error(`${indexPath} not found: run "theia build" first`);
    }

    for (const file of PWA_FILES) {
        fs.cpSync(path.join(__dirname, file), path.join(frontendDir, file), { recursive: true });
    }

    const assets = listCacheableAssets(frontendDir);
    const buildId = computeBuildId(frontendDir, assets);
    const config = `self.__CONTINUUM_PWA__ = ${JSON.stringify({ buildId, assets })};\n`;
    fs.writeFileSync(path.join(frontendDir, 'sw.js'), config + fs.readFileSync(path.join(__dirname, 'service-worker.js')));

    fs.writeFileSync(indexPath, injectPwaHead(fs.readFileSync(indexPath, 'utf8')));
    return { buildId, assetCount: assets.length };
}

if (require.main === module) {
    const frontendDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'lib', 'frontend'));
    const { buildId, assetCount } = buildPwa(frontendDir);
    console.log(`PWA: service worker for build ${buildId} caches ${assetCount} files`);
}

module.exports = { buildPwa };
