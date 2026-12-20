/* Dawaya boot scripts (moved out of index.html so CSP script-src needs no 'unsafe-inline').
   1) splash progress animation, 2) stale service-worker self-heal on asset load error. */
(function(){var fill=document.getElementById('dw-init-fill'),pct=document.getElementById('dw-init-pct'),ring=document.getElementById('dw-init-ring-fill'),st=document.getElementById('dw-init-status');if(!fill)return;var phrases=['بنجهّز منصتك','بنراجع أحدث الأسعار','لحظات وتبدأ'],t0=null,last=0;
        function tick(now){if(t0===null)t0=now;var t=Math.max(0,(now-t0)/1000);var p=Math.min(.92,1-Math.pow(1-Math.min(1,t/1.1),3));fill.style.width=(p*100)+'%';pct.textContent=Math.round(p*100)+'%';ring.style.strokeDashoffset=String(377*(1-p));var i=t<.4?0:(t<.8?1:2);if(i!==last){last=i;st.textContent=phrases[i];st.style.animation='none';void st.offsetWidth;st.style.animation='';}if(document.getElementById('dw-init-fill'))requestAnimationFrame(tick);}
        requestAnimationFrame(tick);})();

(function () {
        window.addEventListener('error', function (e) {
          var t = e && e.target;
          if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
            if (!sessionStorage.getItem('dw_sw_healed')) {
              sessionStorage.setItem('dw_sw_healed', '1');
              if ('caches' in window) {
                caches.keys().then(function (ks) {
                  return Promise.all(ks.map(function (k) { return caches.delete(k); }));
                }).finally(function () { location.reload(); });
              } else {
                location.reload();
              }
            }
          }
        }, true);
      })();
