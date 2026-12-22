/* Generated at build time by vite.config.ts (route chunk preload). This
   placeholder keeps dev and non-Vite serving error-free, and carries the
   async-CSS promotion below so SSR medicine pages served without a Vite
   build still get their stylesheet applied. */
(function () {
  try {
    var observer = null;
    var promote = function (l) {
      if (!l || l.rel === 'stylesheet' || l.__dwCssPromoted) return;
      l.__dwCssPromoted = true;
      var apply = function () {
        l.rel = 'stylesheet';
        if (observer) observer.disconnect();
      };
      l.addEventListener('load', apply);
      if (l.sheet) apply();
    };
    var scan = function () {
      var ls = document.querySelectorAll('link[data-dw-async-css]');
      for (var i = 0; i < ls.length; i++) promote(ls[i]);
    };
    scan();
    observer = new MutationObserver(scan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { /* main.tsx promotes as a fallback before mounting */ }
})();
