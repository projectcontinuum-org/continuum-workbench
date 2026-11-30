(function () {
    if (!('serviceWorker' in navigator)) {
        return;
    }

    // A controller at page start means this page came out of an earlier build's cache. When a newer build's worker takes
    // over, reload once so the page and its lazily loaded files come from the same build. The first install has no
    // controller yet and must not reload.
    var hadController = !!navigator.serviceWorker.controller;
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (hadController && !reloading) {
            reloading = true;
            window.location.reload();
        }
    });

    // Wait for the page to finish loading so the registration does not compete with the application bundle.
    window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function (error) {
            console.warn('Continuum: service worker registration failed', error);
        });
    });
})();
