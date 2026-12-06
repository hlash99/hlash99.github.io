/* Web Worker host for BGAI. Loads engine.js, wnet.js (or net.js as fallback; both optional) and ai.js from its own directory.
 * Protocol: { id, method, args } → { id, ok: true, result } | { id, ok: false, error }.
 * Posts { type: 'ready', net } once loaded, or { type: 'fatal', error } if the AI could not load. */
'use strict';
(function () {
  try {
    importScripts('engine.js');
    try { importScripts('wnet.js'); } catch (e) { /* wildbg nets are optional */ }
    if (!self.BGWild) { try { importScripts('net.js'); } catch (e) { /* the fallback net is optional too */ } }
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
