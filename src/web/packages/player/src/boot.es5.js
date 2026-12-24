/* Amorce ES5 du module Eapsilon (architecture §1.5, D-17 ; jury T-10). Aucune syntaxe ES2015+ (vérifiée au build).
   Capacités testées : socle toujours exigé + capacités déclarées par la publication dans data-lrt-caps
   (ex. « deflate,mathml ») et testées seulement si le module les utilise. Aucune chaîne d'interface ici :
   la page d'information est une section statique de index.html, dans la langue du module. */
(function () {
  'use strict';
  var me = document.currentScript || document.querySelector('script[data-runtime]');
  function has(cond) { try { return !!cond(); } catch (e) { return false; } }
  var tests = {
    waapi: function () {
      var a = document.createElement('div').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 10 });
      a.pause(); a.currentTime = 5; var r = a.currentTime === 5; a.cancel(); return r;
    },
    linear: function () { return window.CSS && CSS.supports('animation-timing-function', 'linear(0, 0.5 50%, 1)'); },
    property: function () { return window.CSS && typeof CSS.registerProperty === 'function'; },
    clip: function () { return window.CSS && CSS.supports('clip-path', "path('M0 0H1V1Z')"); },
    fontface: function () { return typeof window.FontFace === 'function'; },
    deflate: function () { new window.CompressionStream('deflate-raw'); return true; },
    mathml: function () { return window.CSS && CSS.supports('display', 'math'); }
  };
  var base = ['waapi', 'linear', 'property', 'clip', 'fontface'];
  var declared = ((me && me.getAttribute('data-lrt-caps')) || '').split(',');
  var i, k, ok = true, missing = [];
  for (i = 0; i < declared.length; i++) { k = declared[i].replace(/\s+/g, ''); if (k && base.indexOf(k) < 0 && tests[k]) base.push(k); }
  for (i = 0; i < base.length; i++) { if (!has(tests[base[i]])) { ok = false; missing.push(base[i]); } }
  if (!ok) {
    var info = document.getElementById('lrt-unsupported');
    if (info) { info.hidden = false; info.setAttribute('data-missing', missing.join(',')); }
    var root = document.getElementById('lrt-root');
    if (root) root.hidden = true;
    return;
  }
  var css = me.getAttribute('data-style');
  if (css) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = css; document.head.appendChild(l); }
  var s = document.createElement('script');
  s.src = me.getAttribute('data-runtime');
  s.setAttribute('data-lrt', '1');
  document.head.appendChild(s);
})();
