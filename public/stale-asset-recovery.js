/* Stale-shell recovery: async in <head> so it never blocks first paint,
   yet still races the hashed chunks. An asset that already failed before
   this ran is caught by the resource-timing scan below, so deferring the
   script does not lose the deleted-asset case even when the entry module
   never runs. Bounded to 2 attempts per 10 minutes; forces fresh HTML,
   drops caches and unregisters the service worker before reloading once. */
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
          if ('caches' in window) {
            jobs.push(caches.keys().then(function (ks) {
              return Promise.all(ks.map(function (k) { return caches.delete(k); }));
            }).catch(function () {}));
          }
          if ('serviceWorker' in navigator) {
            jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (r) { return r.unregister(); }));
            }).catch(function () {}));
          }
          // Force the HTTP cache to replace the stale HTML that named the
          // deleted chunk; a plain reload could be served the same copy.
          jobs.push(fetch(location.href, { cache: 'reload', credentials: 'same-origin' }).catch(function () {}));
          Promise.all(jobs).finally(function () { location.reload(); });
        }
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
