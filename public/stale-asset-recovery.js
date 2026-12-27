/* Stale-shell recovery: async in <head> so it never blocks first paint,
   yet still races the hashed chunks. An asset that already failed before
   this ran is caught by the resource-timing scan below, so deferring the
   script does not lose the deleted-asset case even when the entry module
   never runs. Bounded to 2 attempts per 10 minutes.
   Recovery is surgical (2026-12-27): it drops only cached HTML entries and
   forces a fresh, edge-bypassing HTML fetch before reloading once. It must
   NOT delete every cache or unregister the service worker — that destroyed
   the offline last-opened copy and forced a full re-precache. Hashed
   chunks, fonts and the IndexedDB medicine database stay untouched. */
(function () {
        var recovering = false;
        function recover() {
          if (recovering || !navigator.onLine) return;
          var now = Date.now();
          var attempts = [];
          try { attempts = JSON.parse(sessionStorage.getItem('dw_sw_healed') || '[]'); } catch (e) { attempts = []; }
          attempts = attempts.filter(function (ts) { return now - ts < 10 * 60 * 1000; });
          if (attempts.length >= 2) return; // bounded: never reload-loop
          attempts.push(now);
          try { sessionStorage.setItem('dw_sw_healed', JSON.stringify(attempts)); } catch (e) {}
          recovering = true;
          var jobs = [];
          // Prove fresh HTML is reachable before dropping the saved copy:
          // if the network just died, keep the offline shell untouched.
          var freshOk = fetch(location.href, {
            cache: 'reload',
            credentials: 'same-origin',
            headers: { 'cache-control': 'no-cache' },
          }).then(function (r) { return Boolean(r && r.ok); }).catch(function () { return false; });
          if ('caches' in window) {
            // Delete cached HTML only (the shell and SSR pages that can name
            // deleted chunks); keep hashed assets/fonts for offline use.
            jobs.push(freshOk.then(function (ok) { if (!ok) return null; return caches.keys().then(function (ks) {
              return Promise.all(ks.map(function (k) {
                return caches.open(k).then(function (cache) {
                  return cache.keys().then(function (reqs) {
                    return Promise.all(reqs
                      .filter(function (r) {
                        try {
                          var p = new URL(r.url).pathname;
                          return p === '/' || p === location.pathname || /\.html$/i.test(p) ||
                            p.indexOf('/medicine/') === 0 || p.indexOf('/medicines') === 0;
                        } catch (e) { return false; }
                      })
                      .map(function (r) { return cache.delete(r); }));
                  });
                }).catch(function () {});
              }));
            }); }).catch(function () {}));
          }
          // The fetch above (cache:'reload' + no-cache header) forced
          // browser + edge caches to replace the stale HTML that named the
          // deleted chunk; a plain reload could be served the same copy.
          Promise.all([freshOk].concat(jobs)).then(function (results) {
            if (results[0]) location.reload();
            else recovering = false; // offline again: saved shell still serves
          });
        }
        // Shared entry point for the app's lazy-chunk retry and error
        // boundary, so every chunk failure uses this one bounded recovery
        // instead of a plain reload that can re-serve the stale shell.
        window.__dwRecoverStaleShell = recover;
        window.addEventListener('error', function (e) {
          var t = e && e.target;
          if (t && (t.tagName === 'SCRIPT' || (t.tagName === 'LINK' && t.rel !== 'modulepreload'))) {
            var src = t.src || t.href || '';
            if (src.indexOf('/assets/') !== -1) recover();
          }
        }, true);
        window.addEventListener('unhandledrejection', function (e) {
          var msg = String((e && e.reason && (e.reason.message || e.reason)) || '');
          if (/dynamically imported module|ChunkLoadError|Loading chunk/i.test(msg)) recover();
        });
        // Vite fires this when a lazy chunk (or its CSS) fails to preload.
        window.addEventListener('vite:preloadError', function (e) {
          if (e && e.preventDefault) e.preventDefault();
          recover();
        });
        // This script is async: a hashed asset named by stale HTML may have
        // 404'd before the listeners above existed. Resource timing keeps
        // that failure (responseStatus where exposed; otherwise a finished
        // entry that transferred and decoded zero bytes — a cache hit still
        // decodes bytes, so it is not mistaken for a failure).
        try {
          var entries = performance.getEntriesByType('resource');
          for (var i = 0; i < entries.length; i++) {
            var en = entries[i];
            if (en.name.indexOf('/assets/') === -1) continue;
            var failed = en.responseStatus >= 400 ||
              ((en.responseStatus === undefined || en.responseStatus === 0) &&
               en.duration > 0 && en.transferSize === 0 && en.decodedBodySize === 0);
            if (failed) { recover(); break; }
          }
        } catch (e) { /* listeners above still guard everything after us */ }
      })();
