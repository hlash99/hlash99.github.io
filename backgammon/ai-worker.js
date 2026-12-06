/* Web Worker host for BGAI. Loads engine.js, net.js (optional) and ai.js from its own directory.
 * Protocol: { id, method, args } → { id, ok: true, result } | { id, ok: false, error }.
 * Posts { type: 'ready', net } once loaded, or { type: 'fatal', error } if the AI could not load. */
'use strict';
(function () {
  try {
    importScripts('engine.js');
    try { importScripts('net.js'); } catch (e) { /* the neural net is optional */ }
    importScripts('ai.js');
  } catch (e) {
    self.postMessage({ type: 'fatal', error: String(e && e.message || e) });
    return;
  }
  const AI = self.BGAI;
  self.onmessage = function (ev) {
    const m = ev.data || {};
    const fn = AI._dispatch[m.method];
    if (!fn) { self.postMessage({ id: m.id, ok: false, error: 'unknown method ' + m.method }); return; }
    try {
      self.postMessage({ id: m.id, ok: true, result: fn.apply(null, m.args || []) });
    } catch (e) {
      self.postMessage({ id: m.id, ok: false, error: String(e && e.message || e) });
    }
  };
  self.postMessage({ type: 'ready', net: AI.hasNet() });
  setTimeout(function () { try { AI.warmup(); } catch (e) { /* ignore */ } }, 50);
})();
