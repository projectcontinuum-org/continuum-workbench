const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PWA_MARKER = '<!-- continuum-pwa -->';

const PWA_HEAD_TAGS = `  ${PWA_MARKER}
  <link rel="manifest" href="./manifest.webmanifest" crossorigin="use-credentials">
  <meta name="theme-color" content="#292D3E">
  <link rel="apple-touch-icon" href="./icons/icon-192.png">
  <script src="./register-sw.js" defer></script>
`;

// Never cached: source maps and the .gz copies are not what the browser runs, pages must always come from the backend,
// and the worker and manifest have to be re-fetched by the browser itself to notice a new build.
const NOT_CACHEABLE = /(\.map|\.gz|\.html)$|^(sw\.js|manifest\.webmanifest)$/;

function listFiles(dir, prefix = '') {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative];
    });
}

/** Files of the build the service worker may cache, relative to `frontendDir` and sorted. */
function listCacheableAssets(frontendDir) {
    return listFiles(frontendDir).filter(file => !NOT_CACHEABLE.test(file)).sort();
}

/** Changes whenever any cacheable file is added, removed or changes content. */
function computeBuildId(frontendDir, assets) {
    const hash = crypto.createHash('sha256');
    for (const asset of assets) {
        hash.update(asset);
        hash.update('\0');
        hash.update(crypto.createHash('sha256').update(fs.readFileSync(path.join(frontendDir, asset))).digest());
    }
    return hash.digest('hex').slice(0, 16);
}

/** Adds the manifest link and worker registration to the page's head; a page that already has them is unchanged. */
function injectPwaHead(html) {
    if (html.includes(PWA_MARKER)) {
        return html;
    }
    if (!html.includes('</head>')) {
        throw new Error('index.html has no </head> to add the PWA tags to');
    }
    return html.replace('</head>', `${PWA_HEAD_TAGS}</head>`);
}

module.exports = { PWA_MARKER, listCacheableAssets, computeBuildId, injectPwaHead };
