/* Amorce ES5 du module Eapsilon (architecture §1.5, D-17). Aucune syntaxe ES2015+ (vérifiée au build).
   Teste les capacités exigées ; charge le runtime ou révèle la page d'information statique. */
(function () {
  'use strict';
  var me = document.currentScript || document.querySelector('script[data-runtime]');
  function has(cond) { try { return !!cond(); } catch (e) { return false; } }
  var ok = has(function () { return typeof Element.prototype.animate === 'function'; })
    && has(function () { return window.CSS && CSS.supports('animation-timing-function', 'linear(0, 0.5 50%, 1)'); })
    && has(function () { return window.CSS && typeof CSS.registerProperty === 'function'; })
    && has(function () { return window.CSS && CSS.supports('clip-path', "path('M0 0H1V1Z')"); })
    && has(function () { return typeof window.FontFace === 'function'; })
    && has(function () { return typeof window.CompressionStream === 'function'; })
    && has(function () { var a = document.createElement('div').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 10 }); a.pause(); a.currentTime = 5; var r = a.currentTime === 5; a.cancel(); return r; });
  if (!ok) {
    var info = document.getElementById('lrt-unsupported');
    if (info) info.hidden = false;
    return;
  }
  var s = document.createElement('script');
  s.src = me.getAttribute('data-runtime');
  s.setAttribute('data-lrt', '1');
  document.head.appendChild(s);
})();
