/* Backgammon trainer — tiny WebAudio sound kit. Everything is synthesised (no audio files).
 * Global: BGSound = { play(name), setMuted(bool), toggle(), muted, unlock() }
 * Names: dice, click, hit, cube, win, lose, tick, bad, good
 * Nothing is created or played before the first user gesture. Mute state persists in bg1.muted.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BGSound = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const hasDOM = typeof window !== 'undefined' && typeof document !== 'undefined';
  let ctx = null, master = null, noiseBuf = null, unlocked = false, muted = false;
  try { muted = hasDOM && localStorage.getItem('bg1.muted') === '1'; } catch (e) { /* ignore */ }

  function ensure() {
    if (ctx || !hasDOM) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.42;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 4;
      master.connect(comp); comp.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ctx = null; }
    return ctx;
  }
  function unlock() {
    unlocked = true;
    if (muted) return;
    const c = ensure();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }
  if (hasDOM) {
    const once = () => { unlock(); ['pointerdown', 'keydown', 'touchend'].forEach(t => window.removeEventListener(t, once, true)); };
    ['pointerdown', 'keydown', 'touchend'].forEach(t => window.addEventListener(t, once, true));
  }

  function noise(t, dur, freq, q, gain, type) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.02);
  }
  function tone(t, f0, f1, dur, gain, type) {
    const o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.03);
  }

  let lastDie = -1;
  const kit = {
    click(t) { noise(t, 0.028, 2600, 1.2, 0.22); tone(t, 520, 210, 0.05, 0.16, 'triangle'); },
    /* 3D board: loudness and brightness follow the real impact speed (m/s) */
    die(t, v, on) {
      if (t - lastDie < 0.02) return; lastDie = t;
      const a = Math.pow(Math.min(1, (v || 0.3) / 1.2), 1.25) * 0.5 + 0.015, p = 0.95 + Math.random() * 0.1;
      if (on === 'field') { noise(t, 0.035, 520 * p, 0.9, a * 0.9, 'lowpass'); tone(t, 240 * p, 120, 0.035, a * 0.35, 'triangle'); noise(t, 0.012, 2300 * p, 1.6, a * 0.22); }
      else if (on === 'wood') { noise(t, 0.03, 1500 * p, 1.6, a); tone(t, 560 * p, 260, 0.045, a * 0.5, 'triangle'); }
      else { noise(t, 0.018, 3300 * p, 2.4, a * 0.9); tone(t, 1500 * p, 900, 0.022, a * 0.3, 'triangle'); }
    },
    piece(t, v) {
      const a = Math.min(1, (v || 0.4) / 0.6), p = 0.94 + Math.random() * 0.12;
      noise(t, 0.04, 480 * p, 0.8, 0.26 * a, 'lowpass'); tone(t, 310 * p, 150, 0.05, 0.16 * a, 'triangle'); noise(t, 0.014, 2700 * p, 1.6, 0.11 * a); noise(t + 0.028, 0.02, 2100 * p, 1.4, 0.035 * a);
    },
    hit(t) { tone(t, 190, 62, 0.16, 0.42); noise(t, 0.07, 700, 0.8, 0.3, 'lowpass'); noise(t + 0.02, 0.03, 2400, 1.5, 0.12); },
    dice(t) {
      const n = 6 + Math.floor(Math.random() * 3);
      let at = t;
      for (let i = 0; i < n; i++) {
        const k = 1 - i / (n + 1);
        noise(at, 0.022, 1900 + Math.random() * 1900, 2.2, 0.2 * k + 0.03);
        tone(at, 900 + Math.random() * 500, 420, 0.03, 0.05 * k, 'triangle');
        at += 0.035 + Math.random() * 0.06 + i * 0.008;
      }
    },
    cube(t) { tone(t, 330, 190, 0.09, 0.28, 'triangle'); noise(t, 0.03, 1500, 1, 0.14); tone(t + 0.11, 260, 150, 0.12, 0.3, 'triangle'); noise(t + 0.11, 0.04, 1100, 1, 0.14); },
    win(t) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { tone(t + i * 0.13, f, f, 0.7, 0.11, 'triangle'); tone(t + i * 0.13, f * 2, f * 2, 0.4, 0.03); }); },
    lose(t) { [392, 311.13, 261.63].forEach((f, i) => tone(t + i * 0.22, f, f * 0.985, 0.6, 0.1)); },
    tick(t) { noise(t, 0.012, 3600, 2, 0.07); },
    good(t) { tone(t, 660, 660, 0.18, 0.08, 'triangle'); tone(t + 0.09, 880, 880, 0.3, 0.08, 'triangle'); },
    bad(t) { tone(t, 150, 110, 0.14, 0.13, 'triangle'); },
  };

  function play(name, a, b) {
    if (muted || !unlocked || !kit[name]) return;
    const c = ensure();
    if (!c) return;
    try {
      if (c.state === 'suspended') c.resume().catch(() => {});
      kit[name](c.currentTime + 0.005, a, b);
    } catch (e) { /* never let audio break the game */ }
  }
  function setMuted(m) {
    muted = !!m;
    try { localStorage.setItem('bg1.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
    if (!muted && unlocked) unlock();
  }
  return {
    play, setMuted, unlock,
    toggle() { setMuted(!muted); return muted; },
    get muted() { return muted; },
  };
});
