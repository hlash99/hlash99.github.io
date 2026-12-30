/* Backgammon trainer — UI (board, input, game flow, trainer features). Global: BGUI.
 * Depends on BG (engine.js). Uses BGAI (ai.js), BGCoach (coach.js), BGSound (sound.js) when present and
 * degrades gracefully when they are not (built-in fallback opponent, trainer features hidden).
 * Human = player 0 (ivory, home bottom-right), computer = player 1 (oxblood).
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module === 'object' && module.exports) module.exports = {};
    return;
  }
  const BG = window.BG;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let ANIM = 1;   // animation duration factor (0 = instant)
  let PACE = 1;   // pause factor between steps
  const noMotion = () => ANIM === 0 || mqReduce.matches;
  const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms * PACE)));
  const snd = name => { try { if (window.BGSound) window.BGSound.play(name); } catch (e) { /* ignore */ } };
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('bg1.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('bg1.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
    del(k) { try { localStorage.removeItem('bg1.' + k); } catch (e) { /* ignore */ } },
  };

  // =====================================================================================
  // FX — confetti / sparks on a full-screen canvas (runs only while particles are alive)
  // =====================================================================================
  const FX = (function () {
    const cv = $('#fx'); const cx = cv.getContext('2d');
    let parts = [], raf = 0, last = 0, dpr = 1;
    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.round(window.innerWidth * dpr); cv.height = Math.round(window.innerHeight * dpr);
    }
    function tick(t) {
      const dt = Math.min(0.04, (t - last) / 1000 || 0.016); last = t;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const H = window.innerHeight;
      parts = parts.filter(p => p.life > 0 && p.y < H + 40);
      for (const p of parts) {
        p.vy += p.g * dt; p.vx *= (1 - p.drag * dt); p.vy *= (1 - p.drag * dt);
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
        const a = clamp(p.life / p.fade, 0, 1);
        cx.save(); cx.globalAlpha = a; cx.translate(p.x, p.y); cx.rotate(p.rot);
        cx.fillStyle = p.color;
        if (p.shape === 'dot') { cx.beginPath(); cx.arc(0, 0, p.s, 0, 6.283); cx.fill(); }
        else { cx.scale(1, Math.cos(p.rot * 1.7 + p.ph)); cx.fillRect(-p.s, -p.s * 0.55, p.s * 2, p.s * 1.1); }
        cx.restore();
      }
      if (parts.length) raf = requestAnimationFrame(tick);
      else { raf = 0; cx.clearRect(0, 0, window.innerWidth, window.innerHeight); }
    }
    function kick() { if (!raf) { size(); last = performance.now(); raf = requestAnimationFrame(tick); } }
    function burst(x, y, n, colors, power) {
      if (mqReduce.matches || document.hidden) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, v = (0.3 + Math.random()) * (power || 160);
        parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, g: 380, drag: 2.2, rot: 0, vr: 0, s: 1 + Math.random() * 2.2,
          life: 0.45 + Math.random() * 0.4, fade: 0.35, color: colors[i % colors.length], shape: 'dot', ph: 0 });
      }
      kick();
    }
    function confetti(big) {
      if (mqReduce.matches || document.hidden) return;
      const W = window.innerWidth, H = window.innerHeight;
      const colors = ['#e3b866', '#f4d48d', '#f3ead7', '#3ec9c4', '#c9a45c', '#ffffff', '#8d2b2b'];
      const shoot = (ox, dir, n) => {
        for (let i = 0; i < n; i++) {
          const a = (-Math.PI / 2) + dir * (0.25 + Math.random() * 0.75), v = 520 + Math.random() * 620;
          parts.push({ x: ox, y: H * 0.78, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 620, drag: 0.9, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14,
            s: 3 + Math.random() * 4, life: 2.6 + Math.random() * 1.6, fade: 0.8, color: colors[(Math.random() * colors.length) | 0], shape: Math.random() < 0.18 ? 'dot' : 'rect', ph: Math.random() * 6 });
        }
      };
      const n = big ? 150 : 90;
      shoot(W * 0.08, 1, n); shoot(W * 0.92, -1, n);
      if (big) setTimeout(() => { shoot(W * 0.3, 0.5, 80); shoot(W * 0.7, -0.5, 80); kick(); }, 450);
      kick();
    }
    window.addEventListener('resize', () => { if (raf) size(); });
    function clear() { parts = []; }
    return { burst, confetti, clear };
  })();

  // =====================================================================================
  // BOARD DESIGNS — materials and colours only. A design restyles the board (field, points, frame,
  // bar, tray, checkers, dice, cube, highlights) and the few bits of chrome that show a checker
  // colour (name chips, log dots, win meter). The :root tokens are never touched.
  // The human is always the LIGHT set (index 0), the computer the DARK set (index 1).
  // =====================================================================================
  const disc = (a, b, c, d, e) => 'radial-gradient(circle at 34% 28%,' + a + ' 0%,' + b + ' 30%,' + c + ' 60%,' + d + ' 85%,' + e + ' 100%)';
  const slab = (a, b, c) => 'linear-gradient(180deg,' + a + ',' + b + ' 55%,' + c + ')';
  const lin = (a, b, c) => 'linear-gradient(145deg,' + a + ',' + b + ' 58%,' + c + ')';
  const pipDark = 'radial-gradient(circle at 40% 35%,#4a3a22,#1b140a)', pipLight = 'radial-gradient(circle at 40% 35%,#fffaf0,#e2d3b3)';
  const LIGHT = { rim: 'rgba(173,152,112,.55)', rw: '.055', lo: 'rgba(90,70,35,.35)', hi: 'rgba(255,255,255,.7)', out: 'transparent', gd: 'rgba(0,0,0,.28)', gl: 'rgba(255,255,255,.35)',
    spec: 'rgba(255,255,255,.75)', badge: '#3b2a14', badgesh: '0 1px 0 rgba(255,255,255,.5)' };
  const DARK = { rim: 'rgba(58,12,12,.6)', rw: '.055', lo: 'rgba(20,0,0,.5)', hi: 'rgba(255,170,150,.35)', out: 'transparent', gd: 'rgba(0,0,0,.5)', gl: 'rgba(255,160,140,.22)',
    spec: 'rgba(255,215,200,.42)', badge: '#f6dcd3', badgesh: '0 1px 1px rgba(0,0,0,.6)' };
  const L = o => Object.assign({}, LIGHT, o), D = o => Object.assign({}, DARK, o);
  const BRASS = ['#f6dc9c', '#b98b3c', '#f0cf85'], STEEL = ['#f4f6f8', '#8b929a', '#dde1e5'];
  const THEMES = [
    { id: 'midnight', name: 'Midnight Lounge',
      frame: { kind: 'wood', c: ['#6a4326', '#422a18', '#553621', '#2f1d10'], edge: 'rgba(255,225,170,.28)' },
      field: { c: ['#1a6263', '#0f4344', '#092a2e'], tex: 'felt' },
      pts: { a: ['#e2c079', '#a8843f'], b: ['#963a36', '#5d1f1f'], inset: 0.05 },
      trim: BRASS, bar: ['#2b1a0e', '#55361f'], hinge: 'plate', tray: '#081f23', num: 'rgba(246,220,156,.62)', trayN: '#e3b866',
      ck: [L({ bg: 'radial-gradient(circle at 34% 28%,#fffdf6 0%,#f6eedc 30%,#e4d7bc 62%,#c6b594 86%,#a99a7c 100%)', slab: slab('#fffaf0', '#e4d7bc', '#b3a283'), dot: '#f3ead7', meter: 'linear-gradient(90deg,#cdbd9d,#f3ead7)' }),
        D({ bg: 'radial-gradient(circle at 34% 28%,#d86a62 0%,#a63a36 28%,#8d2b2b 55%,#641a1a 84%,#451010 100%)', slab: slab('#c9554f', '#8d2b2b', '#4f1212'), dot: '#8d2b2b', meter: 'linear-gradient(90deg,#6d2020,#8d2b2b)' })],
      die: [{ bg: 'linear-gradient(145deg,#fffdf7,#efe4cb 60%,#d5c5a2)', edge: 'rgba(150,130,95,.5)', pip: pipDark }, { bg: 'linear-gradient(145deg,#b9443f,#8d2b2b 55%,#5e1818)', edge: 'rgba(50,8,8,.6)', pip: pipLight }],
      cube: { bg: 'linear-gradient(145deg,#fff6dc,#ecd9a8 55%,#cfb376)', ink: '#3b2a14', edge: 'rgba(160,120,50,.7)', inksh: '0 1px 0 rgba(255,255,255,.6)' },
      glow: '62,201,196', sel: '227,184,102', hit: '255,120,100', arrow: '#e3b866', arrowBad: '#ff6b6b' },

    { id: 'saddle', name: 'Saddle',
      frame: { kind: 'leather', c: ['#b9793d', '#8f5a28'], edge: 'rgba(255,225,180,.25)', stitch: 'rgba(255,240,212,.9)', round: 0.62 },
      field: { c: ['#cf9659', '#b87c43', '#9a622f'], tex: 'leather', texOp: 0.5 },
      pts: { a: ['#f6ead0', '#dcc9a2'], b: ['#5c3822', '#39200f'], inset: 0.06 },
      trim: ['#fff0d2', '#e3cfa6', '#fff0d2'], trimOp: 0.0, bar: ['#7d4f28', '#98663a'], hinge: 'stitch', tray: '#6f4320', num: 'rgba(58,32,10,.9)', trayN: '#fff0d2',
      ck: [L({ bg: disc('#fffdf5', '#fbf1dc', '#efdfbf', '#d6c198', '#b39a6b'), rim: 'rgba(120,84,40,.6)', out: 'rgba(70,42,14,.75)', slab: slab('#fffaf0', '#eedfc0', '#b9a274'), dot: '#f6ead0', meter: 'linear-gradient(90deg,#d8c59c,#fbf1dc)' }),
        D({ bg: disc('#8a5c3e', '#5e3a24', '#432616', '#2c170b', '#1a0c05'), rim: 'rgba(16,7,2,.7)', out: 'rgba(240,205,160,.7)', hi: 'rgba(255,205,160,.3)', gl: 'rgba(255,200,150,.2)', spec: 'rgba(255,225,195,.4)', badge: '#fbe9d2',
          slab: slab('#7a5035', '#4a2b19', '#24120a'), dot: '#5c3822', meter: 'linear-gradient(90deg,#3a2112,#6a4129)' })],
      die: [{ bg: lin('#fffdf6', '#f3e6c9', '#d8c49a'), edge: 'rgba(110,78,36,.6)', pip: 'radial-gradient(circle at 40% 35%,#5a3822,#22100a)' }, { bg: lin('#70472d', '#4a2b19', '#2a160b'), edge: 'rgba(240,205,160,.45)', pip: pipLight }],
      cube: { bg: lin('#fffaf0', '#f0e0bf', '#d2ba8a'), ink: '#42250f', edge: 'rgba(90,56,22,.75)', inksh: '0 1px 0 rgba(255,255,255,.6)' },
      glow: '0,214,205', sel: '255,208,0', hit: '255,60,40', arrow: '#ffe45c', arrowBad: '#ff4d4d' },

    { id: 'noir', name: 'Noir',
      frame: { kind: 'leather', c: ['#232528', '#0c0d0e'], edge: 'rgba(235,240,245,.35)', piping: 'trim', tex: 'saffiano' },
      field: { c: ['#2b2e32', '#1b1d20', '#0e0f11'], tex: 'saffiano' },
      pts: { a: ['#f3eee3', '#cfc8b8'], b: ['#666c75', '#3d4149'], inset: 0.17 },
      trim: STEEL, bar: ['#0d0e10', '#1f2124'], hinge: 'plate', tray: '#08090a', num: 'rgba(225,230,236,.7)', trayN: '#e8ecf0',
      ck: [L({ bg: 'radial-gradient(circle at 34% 28%,rgba(255,255,255,.75) 0%,rgba(255,255,255,0) 45%),conic-gradient(from 30deg,#f6f8fa,#aab1b9,#eef1f4,#929aa3,#f6f8fa,#b3bac2,#eef1f4,#9aa2aa,#f6f8fa)',
          rim: 'rgba(60,68,78,.7)', out: 'rgba(0,0,0,.7)', lo: 'rgba(40,48,58,.4)', badge: '#14161a', slab: slab('#f6f8fa', '#c2c8cf', '#7f8790'), dot: '#d5dae0', meter: 'linear-gradient(90deg,#9aa2aa,#eef1f4)' }),
        D({ bg: disc('#5a6069', '#33373d', '#1d1f23', '#0f1012', '#050506'), rim: 'rgba(205,212,220,.9)', rw: '.075', out: 'rgba(0,0,0,.85)', lo: 'rgba(0,0,0,.6)', hi: 'rgba(255,255,255,.25)', gl: 'rgba(255,255,255,.16)', spec: 'rgba(255,255,255,.4)',
          badge: '#eef1f4', slab: 'linear-gradient(180deg,#cfd5db,#2a2d32 28%,#0c0d0f)', dot: '#4a4f57', meter: 'linear-gradient(90deg,#2d3035,#565c65)' })],
      die: [{ bg: lin('#ffffff', '#e6e9ec', '#b9bfc6'), edge: 'rgba(70,78,88,.7)', pip: 'radial-gradient(circle at 40% 35%,#3a3f46,#0b0c0e)' }, { bg: lin('#3a3e44', '#1b1d20', '#08090a'), edge: 'rgba(205,212,220,.7)', pip: 'radial-gradient(circle at 40% 35%,#ffffff,#c9cfd6)' }],
      cube: { bg: lin('#fafbfc', '#d9dde2', '#a5acb4'), ink: '#111316', edge: 'rgba(60,68,78,.85)', inksh: '0 1px 0 rgba(255,255,255,.7)' },
      glow: '62,220,214', sel: '255,214,110', hit: '255,110,90', arrow: '#f2c24e', arrowBad: '#ff6b6b' },

    { id: 'club', name: 'Club Blue',
      frame: { kind: 'leather', c: ['#bd8448', '#8d5a28'], edge: 'rgba(255,230,190,.3)', corners: true, stitch: 'rgba(255,236,205,.55)', texOp: 0.2 },
      field: { c: ['#24437a', '#172f5a', '#0c1b3a'], tex: 'leather', texOp: 0.42 },
      pts: { a: ['#f5ead0', '#d9c89f'], b: ['#d93a2f', '#9a1d16'], inset: 0.06 },
      trim: BRASS, bar: ['#8a5727', '#b07a41'], hinge: 'plate', tray: '#0a1730', num: 'rgba(255,238,205,.8)', trayN: '#f6dc9c',
      ck: [L({ bg: disc('#fffef8', '#f8f0de', '#e6dabf', '#c8b896', '#a8987a'), out: 'rgba(40,30,15,.6)', slab: slab('#fffaf0', '#e4d7bc', '#b3a283'), dot: '#f5ead0', meter: 'linear-gradient(90deg,#cdbd9d,#f8f0de)' }),
        D({ bg: disc('#ff8375', '#e04236', '#bd281e', '#8e1710', '#5f0c08'), rim: 'rgba(70,8,4,.65)', out: 'rgba(255,225,205,.7)', badge: '#fff1ea', slab: slab('#f0685c', '#bd281e', '#6a0e09'), dot: '#d93a2f', meter: 'linear-gradient(90deg,#8e1710,#d93a2f)' })],
      die: [{ bg: lin('#fffdf7', '#efe4cb', '#d5c5a2'), edge: 'rgba(150,130,95,.55)', pip: 'radial-gradient(circle at 40% 35%,#2a3f6e,#0c1836)' }, { bg: lin('#e8483c', '#bd281e', '#7a120c'), edge: 'rgba(70,8,4,.6)', pip: pipLight }],
      cube: { bg: lin('#fff6dc', '#ecd9a8', '#cfb376'), ink: '#14254a', edge: 'rgba(160,120,50,.75)', inksh: '0 1px 0 rgba(255,255,255,.6)' },
      glow: '70,225,215', sel: '255,214,110', hit: '255,170,60', arrow: '#f6cf5a', arrowBad: '#ff7a6b' },

    { id: 'tiger', name: 'Tiger’s Eye',
      frame: { kind: 'leather', c: ['#33241a', '#150d07'], edge: 'rgba(240,190,100,.3)', piping: 'trim' },
      field: { c: ['#4a3626', '#33241a', '#1e140d'], tex: 'leather', texOp: 0.4 },
      pts: { a: ['#c98522', '#8f560d'], b: ['#191715', '#070605'], inset: 0.06, strokeB: 'rgba(214,160,70,.35)' },
      trim: ['#f3c868', '#a8741c', '#e8b450'], bar: ['#1a110a', '#33241a'], hinge: 'plate', tray: '#150d07', num: 'rgba(243,200,104,.75)', trayN: '#f3c868',
      ck: [L({ bg: 'linear-gradient(118deg,rgba(255,255,255,0) 28%,rgba(255,244,196,.85) 45%,rgba(255,250,225,.4) 53%,rgba(255,255,255,0) 68%),repeating-linear-gradient(118deg,rgba(96,52,8,.28) 0 1.5px,rgba(255,255,255,0) 1.5px 6px),' + disc('#ffe29a', '#f0b84a', '#d4922a', '#a86a14', '#7a470a'),
          rim: 'rgba(84,44,6,.75)', out: 'rgba(255,240,205,.75)', lo: 'rgba(80,40,5,.45)', hi: 'rgba(255,250,220,.55)', gd: 'rgba(70,35,5,.4)', gl: 'rgba(255,240,190,.4)', spec: 'rgba(255,255,255,.55)', badge: '#2a1503', badgesh: '0 1px 0 rgba(255,240,200,.7)',
          slab: slab('#ffe29a', '#d4922a', '#7a470a'), dot: '#f0b84a', meter: 'linear-gradient(90deg,#b87a1c,#ffd77a)' }),
        D({ bg: disc('#6a6a70', '#2c2c30', '#141416', '#070708', '#000000'), rim: 'rgba(0,0,0,.8)', out: 'rgba(215,200,175,.6)', lo: 'rgba(0,0,0,.6)', hi: 'rgba(255,255,255,.3)', gl: 'rgba(255,255,255,.18)', spec: 'rgba(255,255,255,.7)',
          badge: '#f4efe6', slab: 'linear-gradient(180deg,#8a8a90,#1c1c1f 30%,#000)', dot: '#17171a', meter: 'linear-gradient(90deg,#0c0c0e,#3a3a40)' })],
      die: [{ bg: lin('#fff3cf', '#f3d48a', '#d9a445'), edge: 'rgba(110,64,10,.65)', pip: 'radial-gradient(circle at 40% 35%,#3a2408,#120a02)' }, { bg: lin('#3a3a3f', '#161618', '#000'), edge: 'rgba(243,200,104,.6)', pip: 'radial-gradient(circle at 40% 35%,#ffe9a8,#e0a93c)' }],
      cube: { bg: lin('#2c2c30', '#141416', '#000'), ink: '#f3c868', edge: 'rgba(243,200,104,.85)', inksh: '0 1px 1px rgba(0,0,0,.8)' },
      glow: '80,230,220', sel: '255,255,255', hit: '255,96,80', arrow: '#7df0e4', arrowBad: '#ff6b6b' },

    { id: 'riviera', name: 'Riviera',
      frame: { kind: 'leather', c: ['#f6f2e9', '#d6cdbc'], edge: 'rgba(255,255,255,.7)', piping: 'trim' },
      field: { c: ['#fcfaf4', '#f0ebdf', '#ded5c3'], tex: 'leather', texOp: 0.32 },
      pts: { a: ['#324b7c', '#1a2a4c'], b: ['#e3cfa3', '#c9b07c'], inset: 0.06, strokeB: 'rgba(120,96,50,.45)' },
      trim: ['#f3d98a', '#bd9638', '#ecd07a'], bar: ['#d8cfbd', '#f1ece2'], hinge: 'plate', tray: '#cdc3b0', trayTex: 0.25, num: 'rgba(40,54,88,.8)', trayN: '#1a2a4c', shade: 0.28,
      ck: [L({ bg: 'radial-gradient(circle at 34% 28%,rgba(255,255,255,.95) 0%,rgba(255,255,255,0) 42%),conic-gradient(from 200deg at 46% 42%,#ffffff,#f4e6ee,#e2eff5,#fffaf0,#ece3f4,#dff0ea,#ffffff)',
          rim: 'rgba(96,106,140,.6)', rw: '.06', out: 'rgba(30,42,76,.8)', lo: 'rgba(70,80,120,.35)', gd: 'rgba(60,70,110,.4)', gl: 'rgba(255,255,255,.8)', badge: '#16244a', badgesh: '0 1px 0 rgba(255,255,255,.8)',
          slab: slab('#ffffff', '#e9e4ee', '#a9adc4'), dot: '#f4f1ee', meter: 'linear-gradient(90deg,#cfd3e2,#ffffff)' }),
        D({ bg: disc('#6f8cc4', '#34518a', '#1f3462', '#132244', '#0a142c'), rim: 'rgba(6,12,30,.7)', out: 'rgba(255,255,255,.75)', lo: 'rgba(0,5,20,.5)', hi: 'rgba(190,210,255,.35)', gl: 'rgba(180,200,255,.22)', spec: 'rgba(225,235,255,.5)',
          badge: '#f1f5ff', slab: slab('#5873a8', '#1f3462', '#0a142c'), dot: '#2c426e', meter: 'linear-gradient(90deg,#16264a,#34518a)' })],
      die: [{ bg: lin('#ffffff', '#f3efe8', '#d2cbbd'), edge: 'rgba(40,54,88,.7)', pip: 'radial-gradient(circle at 40% 35%,#34518a,#0a142c)' }, { bg: lin('#3d5a94', '#1f3462', '#0a142c'), edge: 'rgba(255,255,255,.5)', pip: 'radial-gradient(circle at 40% 35%,#ffffff,#e6dcc0)' }],
      cube: { bg: lin('#34518a', '#1f3462', '#0c1836'), ink: '#f3d98a', edge: 'rgba(243,217,138,.9)', inksh: '0 1px 1px rgba(0,0,0,.6)' },
      glow: '0,122,158', sel: '226,150,0', hit: '224,36,36', arrow: '#e89b00', arrowBad: '#e02424', glowA: 1 },

    { id: 'marquetry', name: 'Marquetry',
      frame: { kind: 'wood', c: ['#6b452a', '#3a2412', '#5a3a22', '#2c1a0c'], edge: 'rgba(255,225,170,.28)', band: '#7c2f1e' },
      field: { c: ['#2a6a47', '#184a30', '#0c2c1b'], tex: 'leather', texOp: 0.4 },
      pts: { a: ['#8f2640', '#5a1223'], b: ['#efd096', '#c69a52'], inset: 0.05 },
      trim: BRASS, bar: ['#4a1a10', '#7c2f1e'], hinge: 'plate', tray: '#0b2417', num: 'rgba(246,220,156,.7)', trayN: '#f0cf85',
      ck: [L({ bg: 'repeating-linear-gradient(96deg,rgba(150,104,40,.16) 0 1px,rgba(255,255,255,0) 1px 5px),' + disc('#fff3d2', '#f6dfaa', '#e6c682', '#c9a45c', '#a17c3c'), rim: 'rgba(120,84,30,.6)', out: 'rgba(50,30,8,.7)',
          slab: slab('#fff0cc', '#e6c682', '#a17c3c'), dot: '#efd096', meter: 'linear-gradient(90deg,#c9a45c,#f6dfaa)' }),
        D({ bg: disc('#c2506c', '#8f2640', '#6c1830', '#4c0e20', '#310713'), rim: 'rgba(40,4,14,.65)', out: 'rgba(255,220,200,.65)', badge: '#ffe7e0', slab: slab('#b04460', '#6c1830', '#310713'), dot: '#8f2640', meter: 'linear-gradient(90deg,#4c0e20,#8f2640)' })],
      die: [{ bg: lin('#fff6de', '#f0d9a6', '#cfa862'), edge: 'rgba(120,84,30,.6)', pip: 'radial-gradient(circle at 40% 35%,#5a1223,#1c0409)' }, { bg: lin('#a3324e', '#6c1830', '#3a0915'), edge: 'rgba(40,4,14,.6)', pip: pipLight }],
      cube: { bg: lin('#fff6dc', '#ecd9a8', '#cfb376'), ink: '#3b2a14', edge: 'rgba(160,120,50,.7)', inksh: '0 1px 0 rgba(255,255,255,.6)' },
      glow: '90,235,225', sel: '255,255,255', hit: '255,84,70', arrow: '#ffe07a', arrowBad: '#ff8a7a' },
  ];
  const themeById = id => THEMES.find(t => t.id === id) || null;
  function themeVars(t) {
    const v = {};
    [0, 1].forEach(p => {
      const c = t.ck[p], d = t.die[p];
      ['bg', 'rim', 'rw', 'lo', 'hi', 'out', 'gd', 'gl', 'spec', 'badge', 'badgesh', 'slab', 'dot', 'meter'].forEach(k => { v['--ck' + p + '-' + k] = c[k]; });
      v['--die' + p + '-bg'] = d.bg; v['--die' + p + '-edge'] = d.edge; v['--die' + p + '-pip'] = d.pip;
    });
    v['--cube-bg'] = t.cube.bg; v['--cube-ink'] = t.cube.ink; v['--cube-edge'] = t.cube.edge; v['--cube-inksh'] = t.cube.inksh;
    v['--rail-a'] = t.frame.c[0]; v['--rail-b'] = t.frame.c[t.frame.c.length - 1]; v['--rail-edge'] = t.frame.edge || 'rgba(255,255,255,.14)'; v['--rail-felt'] = t.field.c[1];
    v['--glow'] = t.glow; v['--sel'] = t.sel; v['--hit'] = t.hit; v['--tray-n'] = t.trayN; v['--glow-a'] = t.glowA ? '1' : '.75';
    return v;
  }
  /** tiny static preview of a design for the settings picker */
  function swatchSVG(t) {
    const tri = (x, up, c) => '<polygon points="' + x + ',' + (up ? 33 : 5) + ' ' + (x + 8) + ',' + (up ? 33 : 5) + ' ' + (x + 4) + ',' + (up ? 21 : 17) + '" fill="' + c + '"/>';
    return '<svg viewBox="0 0 56 38" aria-hidden="true"><rect width="56" height="38" rx="6" fill="' + t.frame.c[0] + '"/><rect x="4" y="4" width="48" height="30" rx="2.5" fill="' + t.field.c[1] + '" stroke="' + t.trim[1] + '" stroke-width=".8"/>' +
      tri(7, false, t.pts.b[0]) + tri(16, false, t.pts.a[0]) + tri(7, true, t.pts.a[0]) + tri(16, true, t.pts.b[0]) +
      '<circle cx="36" cy="13" r="6" fill="' + t.ck[1].dot + '" stroke="rgba(' + (t.id === 'riviera' ? '255,255,255' : '0,0,0') + ',.45)" stroke-width="1"/><circle cx="42" cy="25" r="6" fill="' + t.ck[0].dot + '" stroke="rgba(0,0,0,.45)" stroke-width="1"/></svg>';
  }

  // =====================================================================================
  // BOARD VIEW — art (SVG), checkers (DOM + WAAPI), highlights, arrows, dice, cube
  // =====================================================================================
  const Board = (function () {
    const root = $('#board');
    const art = document.createElementNS(SVGNS, 'svg'); art.setAttribute('class', 'art');
    const hl = document.createElementNS(SVGNS, 'svg');
    const ckLayer = h('div', 'layer');
    const diceLayer = h('div', 'layer');
    const ringLayer = h('div', 'layer');
    const arrows = document.createElementNS(SVGNS, 'svg');
    root.append(art, hl, ckLayer, diceLayer, ringLayer, arrows);
    hl.style.zIndex = 1; ckLayer.style.zIndex = 2; diceLayer.style.zIndex = 3; ringLayer.style.zIndex = 4; arrows.style.zIndex = 5;
    const trayN = [h('div', 'tray-n'), h('div', 'tray-n')];
    ringLayer.append(trayN[0], trayN[1]);

    let g = null;                 // geometry
    let showNumbers = true;
    let theme = THEMES[0];
    const cks = [];               // {el, badge, p, q, x, y, tx, ty, z}
    let stacks = {};
    let lastTargets = null, lastArrows = null, lastSel = null, lastSources = null;
    let view = null;              // 3D renderer (board3d.js); null = the plain 2D board
    const wake = () => { if (view) view.invalidate(); };

    for (let p = 0; p < 2; p++) for (let i = 0; i < 15; i++) {
      const el = h('div', 'ck p' + p, '<div class="disc"></div><div class="badge"></div>');
      ckLayer.appendChild(el);
      cks.push({ el, badge: el.lastChild, p, q: Promise.resolve(), x: 0, y: 0, tx: 0, ty: 0, z: 10 });
    }

    const T = (x, y) => 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
    const keyOf = (p, loc) => (loc === BG.BAR ? 'bar' + p : loc === BG.OFF ? 'off' + p : 'p' + loc);

    function computeGeo(W, H) {
      const fx = clamp(W * 0.02, 7, 20), fy = clamp(W * 0.032, 13, 24), div = fx * 0.75;
      const BARU = 1.0, TRAYU = 1.08;
      const u = (W - 2 * fx - div) / (12 + BARU + TRAYU);
      const top = fy, bot = H - fy, innerH = bot - top;
      const d = Math.floor(Math.min(u * 0.9, innerH / 11.4));
      const barL = fx + 6 * u, barW = u * BARU, trayL = fx + 12 * u + barW + div, trayW = u * TRAYU;
      g = { W, H, fx, fy, div, u, top, bot, innerH, d, ds: Math.round(view ? Math.max(d * 0.66, Math.min(d * 0.9, 20)) : d * 0.92), qs: Math.round(d * (view ? 0.84 : 0.92)), barL, barW, trayL, trayW, x0: fx,
        cy: (top + bot) / 2, bx: barL + barW / 2, tx: trayL + trayW / 2,
        pointH: Math.min(innerH * 0.435, d * 5.6), cxL: fx + 3 * u, cxR: barL + barW + 3 * u,
        th: Math.max(3, Math.min(d * 0.27, (innerH / 2 - d * 0.4) / 15 - 1)) };
      root.style.setProperty('--d', g.d + 'px'); root.style.setProperty('--u', u.toFixed(2) + 'px');
      root.style.setProperty('--th', g.th.toFixed(2) + 'px'); root.style.setProperty('--ds', g.ds + 'px'); root.style.setProperty('--qs', g.qs + 'px');
    }
    const colOf = idx => (idx <= 11 ? 11 - idx : idx - 12);
    const colLeft = col => (col < 6 ? g.x0 + col * g.u : g.barL + g.barW + (col - 6) * g.u);
    const colX = col => colLeft(col) + g.u / 2;

    /** 3D board: pieces can't overlap, so a sixth checker goes on top of the first five, like on a real board */
    function layer(key, k) {
      if (key[0] === 'b') return [k / 3 | 0, k % 3 + (k / 3 | 0) % 2 * 0.5];
      return k < 5 ? [0, k] : k < 9 ? [1, k - 4.5] : k < 14 ? [2, k - 9] : [3, k - 13.5];
    }
    function slot(key, k, n) {
      const d = g.d, pad = Math.max(1.5, d * 0.05);
      if (view && key[0] === 'p') {
        const idx = +key.slice(1), y = pad + d / 2 + layer(key, k)[1] * d;
        return [colX(colOf(idx)), idx >= 12 ? g.top + y : g.bot - y];
      }
      if (view && key[0] === 'b') { const y = d * (1.15 + layer(key, k)[1] * 1.01); return [g.bx, key === 'bar0' ? g.cy - y : g.cy + y]; }
      if (key[0] === 'p') {
        const idx = +key.slice(1), sp = n <= 5 ? d : (d * 4) / (n - 1);
        return [colX(colOf(idx)), idx >= 12 ? g.top + pad + d / 2 + k * sp : g.bot - pad - d / 2 - k * sp];
      }
      if (key[0] === 'b') {
        const sp = n <= 3 ? d * 0.92 : (d * 1.84) / (n - 1);
        return [g.bx, key === 'bar0' ? g.cy - d * 1.3 - k * sp : g.cy + d * 1.3 + k * sp];
      }
      const st = g.th + 1;
      return [g.tx, key === 'off0' ? g.bot - pad - g.th / 2 - 1 - k * st : g.top + pad + g.th / 2 + 1 + k * st];
    }

    // ---------- art ----------
    function drawArt() {
      if (view) {
        const box = '0 0 ' + g.W.toFixed(1) + ' ' + g.H.toFixed(1);
        art.innerHTML = ''; hl.setAttribute('viewBox', box); arrows.setAttribute('viewBox', box);
        root.style.borderRadius = (g.u * (theme.frame.round || 0.42)).toFixed(1) + 'px';
        view.layout(g, theme, showNumbers); return;
      }
      const t = theme, fr = t.frame, { W, H, fx, fy, u, top, bot, barL, barW, trayL, trayW, x0, pointH } = g;
      const r = u * (fr.round || 0.42);
      const P = n => n.toFixed(1);
      const stops = (arr) => arr.map((c, i) => '<stop offset="' + (arr.length === 1 ? 0 : (i / (arr.length - 1)).toFixed(2)) + '" stop-color="' + c + '"/>').join('');
      const fc = fr.kind === 'wood' ? [[0, fr.c[0]], [0.35, fr.c[1]], [0.7, fr.c[2]], [1, fr.c[3]]] : [[0, fr.c[0]], [0.5, fr.c[1]], [1, fr.c[0]]];
      let s = '<defs>' +
        '<linearGradient id="bgu-wood" x1="0" y1="0" x2="1" y2="1">' + fc.map(a => '<stop offset="' + a[0] + '" stop-color="' + a[1] + '"/>').join('') + '</linearGradient>' +
        '<filter id="bgu-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.006 0.28" numOctaves="3" seed="11"/><feColorMatrix values="0 0 0 0 0.05  0 0 0 0 0.02  0 0 0 0 0  1.5 0 0 0 -0.52"/></filter>' +
        '<filter id="bgu-feltn" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.95" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.42 0 0 0 -0.15"/></filter>' +
        // pebbled leather: lit turbulence, blended over the colour underneath
        '<filter id="bgu-leather" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves="3" seed="9" result="n"/><feDiffuseLighting in="n" lighting-color="#ffffff" surfaceScale="1.25" diffuseConstant="1.05"><feDistantLight azimuth="235" elevation="62"/></feDiffuseLighting></filter>' +
        // cross-hatched leather
        '<pattern id="bgu-saf" width="4.6" height="4.6" patternUnits="userSpaceOnUse" patternTransform="rotate(34)"><path d="M0 .4H4.6M0 2.7H4.6" stroke="rgba(255,255,255,.085)" stroke-width=".55"/><path d="M.4 0V4.6M2.7 0V4.6" stroke="rgba(0,0,0,.42)" stroke-width=".6"/></pattern>' +
        '<radialGradient id="bgu-felt" cx=".5" cy=".5" r=".72"><stop offset="0" stop-color="' + t.field.c[0] + '"/><stop offset=".55" stop-color="' + t.field.c[1] + '"/><stop offset="1" stop-color="' + t.field.c[2] + '"/></radialGradient>' +
        '<linearGradient id="bgu-brass" x1="0" y1="0" x2="1" y2="1">' + stops(t.trim) + '</linearGradient>' +
        '<linearGradient id="bgu-aD" x1="0" y1="0" x2="0" y2="1">' + stops(t.pts.a) + '</linearGradient><linearGradient id="bgu-aU" x1="0" y1="1" x2="0" y2="0">' + stops(t.pts.a) + '</linearGradient>' +
        '<linearGradient id="bgu-bD" x1="0" y1="0" x2="0" y2="1">' + stops(t.pts.b) + '</linearGradient><linearGradient id="bgu-bU" x1="0" y1="1" x2="0" y2="0">' + stops(t.pts.b) + '</linearGradient>' +
        '<linearGradient id="bgu-shade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="' + (t.shade || 0.5) + '"/><stop offset=".12" stop-color="#000" stop-opacity="0"/><stop offset=".9" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="' + ((t.shade || 0.5) * 0.6).toFixed(2) + '"/></linearGradient>' +
        '<linearGradient id="bgu-bar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="' + t.bar[0] + '"/><stop offset=".5" stop-color="' + t.bar[1] + '"/><stop offset="1" stop-color="' + t.bar[0] + '"/></linearGradient>' +
        '<clipPath id="bgu-clip"><rect width="' + P(W) + '" height="' + P(H) + '" rx="' + P(r) + '"/></clipPath>' +
        '</defs>';
      const rect = (x, y, w, h, extra) => '<rect x="' + P(x) + '" y="' + P(y) + '" width="' + P(w) + '" height="' + P(h) + '" ' + extra + '/>';
      const leather = (x, y, w, h, op, rx) => rect(x, y, w, h, (rx ? 'rx="' + rx + '" ' : '') + 'filter="url(#bgu-leather)" opacity="' + op + '" style="mix-blend-mode:overlay"');
      const texture = (kind, x, y, w, h, op, rx) => kind === 'felt' ? rect(x, y, w, h, (rx ? 'rx="' + rx + '" ' : '') + 'filter="url(#bgu-feltn)" opacity="' + (op || 0.8) + '"')
        : kind === 'saffiano' ? rect(x, y, w, h, (rx ? 'rx="' + rx + '" ' : '') + 'fill="url(#bgu-saf)"') + leather(x, y, w, h, 0.22, rx)
        : leather(x, y, w, h, op || 0.45, rx);
      s += '<g clip-path="url(#bgu-clip)">';
      // ---- frame ----
      s += rect(0, 0, W, H, 'fill="url(#bgu-wood)"');
      if (fr.kind === 'wood') s += rect(0, 0, W, H, 'filter="url(#bgu-grain)"');
      else s += texture(fr.tex || 'leather', 0, 0, W, H, fr.texOp || 0.34);
      s += '<rect x="1" y="1" width="' + P(W - 2) + '" height="' + P(H - 2) + '" rx="' + P(r) + '" fill="none" stroke="' + fr.edge + '" stroke-width="1.2"/>';
      const inset = (d, extra) => '<rect x="' + P(d) + '" y="' + P(d) + '" width="' + P(W - 2 * d) + '" height="' + P(H - 2 * d) + '" rx="' + P(Math.max(2, r - d)) + '" fill="none" ' + extra + '/>';
      if (fr.band) s += inset(fx * 0.62, 'stroke="' + fr.band + '" stroke-width="' + P(Math.max(1.6, fx * 0.34)) + '" opacity=".95"') + inset(fx * 0.62, 'stroke="rgba(0,0,0,.35)" stroke-width=".7"');
      if (fr.piping) s += inset(fx * 0.5, 'stroke="rgba(0,0,0,.35)" stroke-width="' + P(Math.max(1.6, fx * 0.2) + 1) + '"') + inset(fx * 0.5, 'stroke="url(#bgu-brass)" stroke-width="' + P(Math.max(1.3, fx * 0.2)) + '"');
      if (fr.stitch) {
        const dash = P(Math.max(3, u * 0.13)) + ' ' + P(Math.max(2, u * 0.085)), sw = P(clamp(u * 0.035, 1, 1.9));
        s += inset(Math.max(2.4, fx * 0.24) + 0.7, 'stroke="rgba(0,0,0,.4)" stroke-width="' + sw + '" stroke-dasharray="' + dash + '" stroke-linecap="round"');
        s += inset(Math.max(2.4, fx * 0.24), 'stroke="' + fr.stitch + '" stroke-width="' + sw + '" stroke-dasharray="' + dash + '" stroke-linecap="round"');
      }
      // ---- fields ----
      const wells = [[x0, 6 * u], [barL + barW, 6 * u]];
      for (const [wx, ww] of wells) {
        s += rect(wx, top, ww, bot - top, 'fill="url(#bgu-felt)"');
        s += texture(t.field.tex, wx, top, ww, bot - top, t.field.texOp);
      }
      // ---- points ----
      const pin = t.pts.inset, strokeA = t.pts.strokeA || 'rgba(0,0,0,.28)', strokeB = t.pts.strokeB || 'rgba(0,0,0,.28)';
      for (let col = 0; col < 12; col++) {
        const xl = colLeft(col) + u * pin, xr = colLeft(col) + u * (1 - pin), xm = colLeft(col) + u / 2;
        const a = col % 2 === 0;
        s += '<polygon points="' + P(xl) + ',' + P(top) + ' ' + P(xr) + ',' + P(top) + ' ' + P(xm) + ',' + P(top + pointH) + '" fill="url(#bgu-' + (a ? 'b' : 'a') + 'D)" stroke="' + (a ? strokeB : strokeA) + '" stroke-width=".8"/>';
        s += '<polygon points="' + P(xl) + ',' + P(bot) + ' ' + P(xr) + ',' + P(bot) + ' ' + P(xm) + ',' + P(bot - pointH) + '" fill="url(#bgu-' + (a ? 'a' : 'b') + 'U)" stroke="' + (a ? strokeA : strokeB) + '" stroke-width=".8"/>';
      }
      const trimOp = t.trimOp == null ? 0.75 : t.trimOp;
      for (const [wx, ww] of wells) {
        s += rect(wx, top, ww, bot - top, 'fill="url(#bgu-shade)"');
        if (trimOp > 0) s += rect(wx, top, ww, bot - top, 'fill="none" stroke="url(#bgu-brass)" stroke-width="1.3" opacity="' + trimOp + '"');
        else s += rect(wx, top, ww, bot - top, 'fill="none" stroke="rgba(0,0,0,.3)" stroke-width="1"');
      }
      // ---- bar ----
      s += rect(barL + 1, top, barW - 2, bot - top, 'fill="url(#bgu-bar)" opacity="' + (fr.kind === 'wood' ? 0.85 : 0.92) + '"');
      if (fr.kind !== 'wood') s += texture(fr.tex || 'leather', barL + 1, top, barW - 2, bot - top, 0.4);
      const bm = barL + barW / 2;
      if (t.hinge === 'stitch') {
        const dash = P(Math.max(3, u * 0.13)) + ' ' + P(Math.max(2, u * 0.085)), sw = P(clamp(u * 0.035, 1, 1.9));
        for (const sx of [barL + barW * 0.2, barL + barW * 0.8]) s += '<line x1="' + P(sx) + '" y1="' + P(top + 2) + '" x2="' + P(sx) + '" y2="' + P(bot - 2) + '" stroke="' + fr.stitch + '" stroke-width="' + sw + '" stroke-dasharray="' + dash + '" stroke-linecap="round" opacity=".85"/>';
      } else {
        s += '<line x1="' + P(bm) + '" y1="' + P(top) + '" x2="' + P(bm) + '" y2="' + P(bot) + '" stroke="rgba(0,0,0,.45)" stroke-width="1"/>';
        const hw = barW * 0.5, hh = Math.max(6, u * 0.34);
        for (const hy of [top + (bot - top) * 0.2, top + (bot - top) * 0.8]) {
          s += '<rect x="' + P(bm - hw / 2) + '" y="' + P(hy - hh / 2) + '" width="' + P(hw) + '" height="' + P(hh) + '" rx="2" fill="url(#bgu-brass)" stroke="rgba(30,25,15,.6)" stroke-width=".7"/>';
          s += '<circle cx="' + P(bm - hw * 0.27) + '" cy="' + P(hy) + '" r="' + P(Math.max(1, hh * 0.12)) + '" fill="rgba(30,25,15,.7)"/><circle cx="' + P(bm + hw * 0.27) + '" cy="' + P(hy) + '" r="' + P(Math.max(1, hh * 0.12)) + '" fill="rgba(30,25,15,.7)"/>';
        }
      }
      // ---- tray ----
      const th2 = (bot - top) / 2 - u * 0.12;
      for (const ty of [top, bot - th2]) {
        s += rect(trayL, ty, trayW, th2, 'rx="3" fill="' + t.tray + '"');
        s += texture(t.field.tex, trayL, ty, trayW, th2, t.trayTex || (t.field.tex === 'felt' ? 0.5 : 0.3), 3);
        s += rect(trayL, ty, trayW, th2, 'rx="3" fill="url(#bgu-shade)"');
        s += rect(trayL, ty, trayW, th2, 'rx="3" fill="none" stroke="' + (trimOp > 0 ? 'url(#bgu-brass)' : fr.stitch || 'rgba(0,0,0,.3)') + '" stroke-width="1.1" opacity="' + (trimOp > 0 ? 0.7 : 0.55) + '"');
      }
      // ---- metal corners ----
      if (fr.corners) {
        const c = fy * 1.08, rv = Math.max(1, c * 0.085);
        [[0, 0, 1, 1], [W, 0, -1, 1], [0, H, 1, -1], [W, H, -1, -1]].forEach(k => {
          s += '<polygon points="' + P(k[0]) + ',' + P(k[1]) + ' ' + P(k[0] + k[2] * c) + ',' + P(k[1]) + ' ' + P(k[0]) + ',' + P(k[1] + k[3] * c) + '" fill="url(#bgu-brass)" stroke="rgba(40,28,8,.65)" stroke-width=".8"/>';
          s += '<circle cx="' + P(k[0] + k[2] * c * 0.3) + '" cy="' + P(k[1] + k[3] * c * 0.3) + '" r="' + P(rv) + '" fill="rgba(40,28,8,.6)"/>';
        });
      }
      // ---- point numbers (human's perspective) ----
      if (showNumbers) {
        const fs = clamp(g.fy * 0.56, 7, 11.5);
        for (let col = 0; col < 12; col++) {
          s += '<text x="' + P(colX(col)) + '" y="' + P(g.fy / 2 + fs * 0.36) + '" text-anchor="middle" font-size="' + P(fs) + '" fill="' + t.num + '" font-family="-apple-system,Helvetica,Arial,sans-serif" font-weight="600">' + (13 + col) + '</text>';
          s += '<text x="' + P(colX(col)) + '" y="' + P(H - g.fy / 2 + fs * 0.36) + '" text-anchor="middle" font-size="' + P(fs) + '" fill="' + t.num + '" font-family="-apple-system,Helvetica,Arial,sans-serif" font-weight="600">' + (12 - col) + '</text>';
        }
      }
      s += '</g>';
      art.setAttribute('viewBox', '0 0 ' + P(W) + ' ' + P(H));
      art.innerHTML = s;
      hl.setAttribute('viewBox', '0 0 ' + P(W) + ' ' + P(H));
      arrows.setAttribute('viewBox', '0 0 ' + P(W) + ' ' + P(H));
      root.style.borderRadius = P(r) + 'px';
    }
    function setTheme(t) {
      if (!t) return;
      theme = t;
      const app = $('#app'), v = themeVars(t);
      for (const k in v) app.style.setProperty(k, v[k]);
      app.dataset.theme = t.id; root.dataset.theme = t.id;
      if (g) { drawArt(); if (lastArrows) showArrows(lastArrows); }
    }

    // ---------- checker motion ----------
    function placeEl(c) { const s = view ? view.shift(c) : null; c.el.style.transform = s ? T(s[0] - g.d / 2, s[1] - g.d / 2) : T(c.x - g.d / 2, c.y - g.d / 2); }
    function place(c) { placeEl(c); wake(); }
    const settle3 = c => { c.z3 = c.bz; c.st = c.off3 ? 1 : 0; c.tx3 = c.ty3 = 0; };
    const thud = v => { if (window.BGSound) { try { window.BGSound.play('piece', v); } catch (e) { /* ignore */ } } };
    function fly(c, x, y, o) {
      o = o || {};
      if (view && !o.snap && !noMotion() && (Math.hypot(x - c.x, y - c.y) >= 0.5 || Math.abs((c.z3 || 0) - c.bz) > 0.5)) {
        c.el.style.zIndex = 600 + (o.zBoost || 0);
        if (!o.flat) c.el.classList.add('fly');
        const onLand = v => { if (o.sound === 'hit') snd('hit'); else if (o.sound || o.recoil) thud(v); c.el.classList.remove('fly'); if (o.onLand) o.onLand(); };
        return view.fly(c, x, y, { flat: o.flat, recoil: o.recoil, onLand }).then(() => { c.el.classList.remove('fly'); c.el.style.zIndex = c.z; });
      }
      if (view) settle3(c);
      const x0 = c.x, y0 = c.y, d = g.d;
      c.x = x; c.y = y;
      const dist = Math.hypot(x - x0, y - y0);
      const done = () => { place(c); c.el.style.zIndex = c.z; };
      if (o.snap || noMotion() || dist < 0.5) {
        done();
        if (o.sound && dist >= 0.5) snd(o.sound);
        if (o.onLand) o.onLand();
        return Promise.resolve();
      }
      const flat = !!o.flat;
      const dur = (o.dur || clamp(230 + dist * 0.5, 280, 560)) * ANIM;
      const lift = flat ? 0 : Math.min(dist * 0.2, d * 1.3), grow = flat ? 0 : 0.17;
      const land = flat ? 1 : 0.86, N = 14, kf = [];
      const off = v => (v - d / 2).toFixed(1);
      for (let i = 0; i <= N; i++) {
        const t = i / N, e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, a = Math.sin(Math.PI * e);
        kf.push({ offset: t * land, transform: 'translate3d(' + off(x0 + (x - x0) * e) + 'px,' + (y0 + (y - y0) * e - lift * a - d / 2).toFixed(1) + 'px,0) scale(' + (1 + grow * a).toFixed(3) + ')' });
      }
      if (!flat) {
        const base = 'translate3d(' + off(x) + 'px,' + off(y) + 'px,0) ';
        kf.push({ offset: 0.93, transform: base + 'scale(1.05)' }, { offset: 1, transform: base + 'scale(1)' });
      }
      c.el.style.zIndex = 600 + (o.zBoost || 0);
      if (!flat) c.el.classList.add('fly');
      let an;
      try { an = c.el.animate(kf, { duration: dur, easing: 'linear', fill: 'both' }); }
      catch (e) { done(); if (o.onLand) o.onLand(); return Promise.resolve(); }
      const lt = setTimeout(() => { if (o.sound) snd(o.sound); c.el.classList.remove('fly'); if (o.onLand) o.onLand(); }, dur * land);
      return an.finished.then(() => { done(); an.cancel(); }, () => { clearTimeout(lt); done(); });
    }
    function enqueue(c, x, y, o) {
      c.tx = x; c.ty = y;
      c.q = c.q.then(() => fly(c, x, y, o));
      return c.q;
    }
    function decorate(key) {
      const st = stacks[key], n = st.length;
      const lim = key[0] === 'p' ? 5 : key[0] === 'b' ? 3 : 99;
      st.forEach((c, i) => {
        if (view) { c.off3 = key[0] === 'o'; c.onBar = key[0] === 'b'; const h3 = view.heights; c.bz = c.off3 ? 0 : layer(key, i)[0] * h3.thick + (c.onBar ? h3.bar : 0); c.floor = c.bz; }
        c.z = 10 + i; if (!c.el.classList.contains('fly')) c.el.style.zIndex = c.z;
        c.badge.textContent = (i === n - 1 && n > lim) ? n : '';
        c.el.classList.toggle('off', key[0] === 'o');
      });
      if (key[0] === 'o') {
        const p = +key[3], lab = trayN[p];
        lab.textContent = n || '';
        const y = p === 0 ? g.bot - (n * (g.th + 1)) - g.d * 0.42 : g.top + (n * (g.th + 1)) + g.d * 0.42;
        lab.style.transform = 'translate(' + g.tx + 'px,' + y + 'px) translate(-50%,-50%)';
      }
    }
    function restack(key, skip, snap) {
      const st = stacks[key], n = st.length;
      st.forEach((c, i) => {
        if (c === skip) return;
        const [x, y] = slot(key, i, n);
        if (snap) { c.x = c.tx = x; c.y = c.ty = y; place(c); }
        else if (Math.abs(c.tx - x) > 0.5 || Math.abs(c.ty - y) > 0.5) enqueue(c, x, y, { flat: true, dur: 150 });
      });
      decorate(key);
      if (snap && view) st.forEach(c => { if (c !== skip) settle3(c); });
      wake();
    }
    function emptyStacks() {
      const s = { bar0: [], bar1: [], off0: [], off1: [] };
      for (let i = 0; i < 24; i++) s['p' + i] = [];
      return s;
    }
    function setPosition(pos, animate) {
      const want = [[], []];
      for (let i = 0; i < 24; i++) { const v = pos.pts[i], p = v > 0 ? 0 : 1; for (let k = 0; k < Math.abs(v); k++) want[p].push('p' + i); }
      for (let p = 0; p < 2; p++) { for (let k = 0; k < pos.bar[p]; k++) want[p].push('bar' + p); for (let k = 0; k < pos.off[p]; k++) want[p].push('off' + p); }
      const cur = new Map();
      for (const k in stacks) for (const c of stacks[k]) cur.set(c, k);
      const ns = emptyStacks();
      for (let p = 0; p < 2; p++) {
        const need = {}; want[p].forEach(k => { need[k] = (need[k] || 0) + 1; });
        const free = [];
        for (const c of cks) {
          if (c.p !== p) continue;
          const k = cur.get(c);
          if (k && need[k] > 0) { need[k]--; ns[k].push(c); } else free.push(c);
        }
        for (const k in need) while (need[k]-- > 0) { const c = free.pop(); if (c) ns[k].push(c); }
        free.forEach(c => { c.el.style.display = 'none'; });
      }
      stacks = ns;
      for (const c of cks) if (cur.size === 0 || !animate) c.q = Promise.resolve();
      for (const k in stacks) { stacks[k].forEach(c => { c.el.style.display = ''; }); restack(k, null, !animate || cur.size === 0); }
      clearMarks();
    }
    /** Apply one engine MOVE visually. Resolves when the checker (and any hit checker) has landed. */
    function move(p, m, o) {
      o = o || {};
      const fk = keyOf(p, m.from), tk = keyOf(p, m.to);
      const c = stacks[fk].pop();
      if (!c) return Promise.resolve();
      let hitC = null, hitP = null;
      const bk = 'bar' + (1 - p);
      if (m.hit && stacks[tk].length && stacks[tk][stacks[tk].length - 1].p !== p) { hitC = stacks[tk].pop(); stacks[bk].push(hitC); }
      stacks[tk].push(c);
      const n = stacks[tk].length, [x, y] = slot(tk, n - 1, n);
      let onLand = null;
      const fl = Math.hypot(x - c.x, y - c.y) || 1, from3 = [(x - c.x) / fl, (y - c.y) / fl];
      if (view && !noMotion()) view.makeRoom(x, y);
      if (hitC) {
        const nb = stacks[bk].length, [hx, hy] = slot(bk, nb - 1, nb);
        let res; hitP = new Promise(r => { res = r; });
        hitC.tx = hx; hitC.ty = hy;
        onLand = () => {
          const rc = root.getBoundingClientRect();
          if (!view) FX.burst(rc.left + x, rc.top + y, 16, ['#f4d48d', '#e3b866', '#fff', '#ff8a70'], g.d * 5);
          hitC.q = hitC.q.then(() => fly(hitC, hx, hy, { dur: 430, zBoost: 5, recoil: from3 })).then(res);
        };
      }
      const pr = enqueue(c, x, y, { sound: m.hit ? 'hit' : 'click', onLand, dur: o.dur, flat: o.flat });
      restack(fk); restack(tk, c);
      if (hitC) restack(bk, hitC);
      return hitP ? Promise.all([pr, hitP]) : pr;
    }
    function unmove(p, m) {
      const fk = keyOf(p, m.from), tk = keyOf(p, m.to), bk = 'bar' + (1 - p);
      const c = stacks[tk].pop();
      if (!c) return Promise.resolve();
      stacks[fk].push(c);
      let n = stacks[fk].length, xy = slot(fk, n - 1, n);
      const pr = enqueue(c, xy[0], xy[1], { dur: 240, sound: 'tick' });
      if (m.hit) {
        const hc = stacks[bk].pop();
        if (hc) { stacks[tk].push(hc); n = stacks[tk].length; xy = slot(tk, n - 1, n); enqueue(hc, xy[0], xy[1], { dur: 260 }); }
      }
      restack(fk, c); restack(tk); restack(bk);
      return pr;
    }
    const topOf = (p, loc) => { const st = stacks[keyOf(p, loc)]; return st && st.length ? st[st.length - 1] : null; };
    const idle = () => Promise.all(cks.map(c => c.q));

    // ---------- highlights ----------
    function clearMarks() {
      cks.forEach(c => c.el.classList.remove('can', 'sel'));
      $$('.ring', ringLayer).forEach(e => e.remove());
      hl.innerHTML = '';
      lastTargets = lastSel = lastSources = null;
      wake();
    }
    function markSources(locs) {
      lastSources = locs;
      cks.forEach(c => c.el.classList.remove('can'));
      (locs || []).forEach(loc => { const c = topOf(0, loc); if (c) c.el.classList.add('can'); });
    }
    function select(loc) {
      lastSel = loc;
      cks.forEach(c => c.el.classList.remove('sel'));
      if (loc != null) { const c = topOf(0, loc); if (c) c.el.classList.add('sel'); }
      wake();
    }
    function showTargets(dests) {
      lastTargets = dests;
      $$('.ring', ringLayer).forEach(e => e.remove());
      let s = '';
      const P = n => n.toFixed(1);
      (dests || []).forEach(dst => {
        if (dst.to === BG.OFF) {
          const th2 = (g.bot - g.top) / 2 - g.u * 0.12;
          s += '<rect class="tray-hl" x="' + P(g.trayL) + '" y="' + P(g.bot - th2) + '" width="' + P(g.trayW) + '" height="' + P(th2) + '" rx="3"/>';
          return;
        }
        const idx = dst.to, col = colOf(idx), isTop = idx >= 12;
        const hit = dst.path[dst.path.length - 1].hit;
        const xl = colLeft(col) + g.u * 0.05, xr = colLeft(col) + g.u * 0.95, xm = colX(col);
        const yb = isTop ? g.top : g.bot, yt = isTop ? g.top + g.pointH : g.bot - g.pointH;
        s += '<polygon class="pt-hl' + (hit ? ' hit' : '') + '" points="' + P(xl) + ',' + P(yb) + ' ' + P(xr) + ',' + P(yb) + ' ' + P(xm) + ',' + P(yt) + '"/>';
        const key = 'p' + idx, n0 = hit ? 0 : stacks[key].length;
        const xy = slot(key, n0, Math.max(n0 + 1, 1));
        const r = h('div', 'ring' + (hit ? ' hit' : ''));
        r.style.transform = T(xy[0] - g.d / 2, xy[1] - g.d / 2);
        ringLayer.appendChild(r);
      });
      if (view && s) {   // the canvas lies under the highlights: cut the pieces out so the glow stays on the board
        const all = [].concat.apply([], Object.keys(stacks).filter(k => k[0] === 'p').map(k => stacks[k]));
        s = '<defs><mask id="hlCut" maskUnits="userSpaceOnUse" x="0" y="0" width="' + P(g.W) + '" height="' + P(g.H) + '"><rect width="' + P(g.W) + '" height="' + P(g.H) + '" fill="#fff"/>' +
          all.map(c => { const q = view.shift(c); return '<circle cx="' + P(q[0]) + '" cy="' + P(q[1]) + '" r="' + P(g.d / 2) + '" fill="#000"/>'; }).join('') + '</mask></defs><g mask="url(#hlCut)">' + s + '</g>';
      }
      hl.innerHTML = s;
    }
    /** list: [{moves, color, player}] drawn on the CURRENT position (call before the moves are played) */
    function showArrows(list) {
      lastArrows = list;
      if (!list || !list.length) { arrows.innerHTML = ''; return; }
      let defs = '<defs>', body = '';
      const P = n => n.toFixed(1);
      list.forEach((a, ai) => {
        defs += '<marker id="bgu-ah' + ai + '" viewBox="0 0 10 10" refX="7.5" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto-start-reverse"><path d="M0,0.6 L10,5 L0,9.4 L2.6,5 z" fill="' + a.color + '"/></marker>';
        const p = a.player || 0;
        const cnt = {};  // simulate stack heights so chained moves start/end in sensible places
        const height = k => (k in cnt ? cnt[k] : (cnt[k] = stacks[k].length));
        (a.moves || []).forEach((m, mi) => {
          const fk = keyOf(p, m.from), tk = keyOf(p, m.to);
          const nf = Math.max(1, height(fk)); const from = slot(fk, nf - 1, Math.max(nf, stacks[fk].length));
          cnt[fk] = height(fk) - 1;
          if (m.hit) cnt[tk] = 0;
          const nt = height(tk); const to = slot(tk, nt, Math.max(nt + 1, stacks[tk].length + 1));
          cnt[tk] = nt + 1;
          const dx = to[0] - from[0], dy = to[1] - from[1], len = Math.hypot(dx, dy) || 1;
          const bend = Math.min(len * 0.16, g.d * 1.1) * (ai % 2 ? -1 : 1);
          const mx = (from[0] + to[0]) / 2 - (dy / len) * bend, my = (from[1] + to[1]) / 2 + (dx / len) * bend;
          const ex = to[0] - (dx / len) * g.d * 0.18, ey = to[1] - (dy / len) * g.d * 0.18;
          body += '<path class="arrow draw under" pathLength="1" style="animation-delay:' + (mi * 0.14).toFixed(2) + 's" d="M' + P(from[0]) + ',' + P(from[1]) + ' Q' + P(mx) + ',' + P(my) + ' ' + P(ex) + ',' + P(ey) + '" stroke="rgba(0,0,0,.55)" stroke-width="' + P(Math.max(3, g.d * 0.13) + 2.4) + '" opacity="' + (a.opacity || 0.95) + '"/>';
          body += '<path class="arrow draw" pathLength="1" style="animation-delay:' + (mi * 0.14).toFixed(2) + 's" d="M' + P(from[0]) + ',' + P(from[1]) + ' Q' + P(mx) + ',' + P(my) + ' ' + P(ex) + ',' + P(ey) + '" stroke="' + a.color + '" stroke-width="' + P(Math.max(3, g.d * 0.13)) + '" opacity="' + (a.opacity || 0.95) + '" marker-end="url(#bgu-ah' + ai + ')"/>';
        });
      });
      arrows.innerHTML = defs + '</defs>' + body;
    }

    // ---------- hit testing ----------
    function locAt(clientX, clientY) {
      const r = root.getBoundingClientRect();
      const x = clientX - r.left, y = clientY - r.top;
      if (y < -g.d || y > g.H + g.d || x < -g.d) return null;
      if (x >= g.trayL - g.div / 2) return BG.OFF;
      if (x >= g.barL && x <= g.barL + g.barW) return BG.BAR;
      const col = x < g.barL ? clamp(Math.floor((x - g.x0) / g.u), 0, 5) : clamp(6 + Math.floor((x - g.barL - g.barW) / g.u), 6, 11);
      return y < g.cy ? 12 + col : 11 - col;
    }
    const localXY = (clientX, clientY) => { const r = root.getBoundingClientRect(); return [clientX - r.left, clientY - r.top]; };

    // ---------- dice ----------
    const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    const ROT = { 1: [0, 0], 6: [0, 180], 2: [0, -90], 5: [0, 90], 3: [-90, 0], 4: [90, 0] };
    let dice = [];   // {el, c3, v, side, i, n, x, y, r, own}
    function makeDie(own, v) {
      let s = '<div class="sh"></div><div class="c3">';
      for (let f = 1; f <= 6; f++) {
        s += '<div class="f f' + f + '">';
        for (let k = 0; k < 9; k++) s += '<i' + (PIPS[f].indexOf(k) >= 0 ? ' class="on"' : '') + '></i>';
        s += '</div>';
      }
      const el = h('div', 'die p' + own, s + '</div>');
      diceLayer.appendChild(el);
      return { el, c3: el.lastChild, v, own, r: (Math.random() - 0.5) * 16, x: 0, y: 0 };
    }
    const c3T = (v, ex, ey, ez) => 'translateZ(' + (-g.ds / 2) + 'px) rotateX(' + (ROT[v][0] + (ex || 0)) + 'deg) rotateY(' + (ROT[v][1] + (ey || 0)) + 'deg) rotateZ(' + (ez || 0) + 'deg)';
    const dieT = o => 'translate3d(' + (o.x - g.ds / 2).toFixed(1) + 'px,' + (o.y - g.ds / 2).toFixed(1) + 'px,0) rotate(' + o.r.toFixed(1) + 'deg)';
    function dieRest(o) {
      const cx = o.side === 0 ? g.cxR : g.cxL, gap = g.ds * 1.24;
      o.x = cx + (o.i - (o.n - 1) / 2) * gap; o.y = g.cy + (o.jy || 0) * g.ds;
    }
    function settleDie(o) {
      if (view && o.rest) { o.x = (o.side === 0 ? g.cxR : g.cxL) + o.rest[0] * g.u; o.y = g.cy + o.rest[1] * g.d; }
      else dieRest(o);
      if (view) view.restDie(o);
      o.el.style.transform = dieT(o); o.c3.style.transform = c3T(o.v); }
    function throwDie(o, delay) {
      dieRest(o);
      const end = dieT(o);
      o.c3.style.transform = c3T(o.v);
      if (noMotion()) { o.el.style.transform = end; return Promise.resolve(); }
      const fromX = o.side === 0 ? g.barL + g.barW + 6 * g.u + g.ds : g.x0 - g.ds;
      const dir = o.side === 0 ? -1 : 1, dur = 760 * ANIM;
      const sx = fromX, sy = o.y + (Math.random() - 0.5) * g.ds * 2.4;
      const mid = (t, lift, sc, rot) => 'translate3d(' + (sx + (o.x - sx) * t - g.ds / 2).toFixed(1) + 'px,' + (sy + (o.y - sy) * t - lift - g.ds / 2).toFixed(1) + 'px,0) rotate(' + rot.toFixed(1) + 'deg) scale(' + sc + ')';
      const spin = dir * (200 + Math.random() * 160);
      o.el.style.transform = end;
      const a1 = o.el.animate([
        { offset: 0, transform: mid(0, 0, 1.25, o.r + spin), opacity: 0 },
        { offset: 0.08, opacity: 1 },
        { offset: 0.42, transform: mid(0.62, g.ds * 0.5, 1.3, o.r + spin * 0.45) },
        { offset: 0.62, transform: mid(0.84, 0, 1, o.r + spin * 0.2) },
        { offset: 0.8, transform: mid(0.95, g.ds * 0.16, 1.08, o.r + spin * 0.06) },
        { offset: 1, transform: end + ' scale(1)' },
      ], { duration: dur, delay: delay || 0, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'backwards' });
      const ex = (2 + ((Math.random() * 2) | 0)) * 360 * (Math.random() < 0.5 ? -1 : 1), ey = (2 + ((Math.random() * 2) | 0)) * 360 * dir;
      o.c3.animate([{ transform: c3T(o.v, ex, ey, 140 * dir) }, { transform: c3T(o.v, 0, 0, 0) }],
        { duration: dur * 0.92, delay: delay || 0, easing: 'cubic-bezier(.15,.7,.25,1)', fill: 'backwards' });
      return a1.finished.catch(() => {});
    }
    let left4 = null;
    function clearDice() { dice.forEach(o => o.el.remove()); dice = []; if (view) view.clearDice(); if (left4) { left4.remove(); left4 = null; } }
    /** 3D board: a double is played with the two real dice; this small counter shows how many of the four moves are left */
    function place4() {
      if (!left4 || !dice.length) return;
      const y = Math.max.apply(null, dice.map(o => o.y)) + g.ds * 0.95, x = dice.reduce((s, o) => s + o.x, 0) / dice.length;
      left4.style.transform = T(x, Math.min(y, g.bot - 12)) + ' translate(-50%,-50%)';
    }
    const rest3 = o => { o.el.style.transform = dieT(o); };
    function throw3(side, list) { return view.throwDice(side, list).then(() => list.forEach(rest3)); }
    /** Show a roll for `side`. animate=false places the dice at rest (resume). */
    function rollDice(side, vals, animate) {
      clearDice();
      const dbl = vals[0] === vals[1], n = dbl && !view ? 4 : 2;
      const mk = (v, i) => { const o = makeDie(side, v); o.side = side; o.i = i; o.n = n; o.jy = (Math.random() - 0.5) * 0.18; dice.push(o); return o; };
      const a = mk(vals[0], dbl && !view ? 1 : 0), b = mk(vals[1], dbl && !view ? 2 : 1);
      if (view) {
        const four = () => { if (dbl && dice[0] === a) { left4 = h('div', 'left4', '<i></i><i></i><i></i><i></i>'); diceLayer.appendChild(left4); place4(); } };
        if (!animate || noMotion()) { settleDie(a); settleDie(b); four(); return Promise.resolve(); }
        return throw3(side, [a, b]).then(four);
      }
      const ghosts = () => { if (dbl) { [0, 3].forEach(i => { const o = mk(vals[0], i); o.jy = 0; o.el.classList.add('ghost'); settleDie(o); }); dice.sort((p, q) => p.i - q.i); } };
      if (!animate) { settleDie(a); settleDie(b); ghosts(); return Promise.resolve(); }
      snd('dice');
      return Promise.all([throwDie(a, 0), throwDie(b, 70 * ANIM)]).then(ghosts);
    }
    function rollOpening(a, b) {
      clearDice();
      const o0 = makeDie(0, a); o0.side = 0; o0.i = 0; o0.n = 1;
      const o1 = makeDie(1, b); o1.side = 1; o1.i = 0; o1.n = 1;
      dice.push(o0, o1);
      if (view) { if (noMotion()) { settleDie(o0); settleDie(o1); return Promise.resolve(); } return Promise.all([throw3(0, [o0]), throw3(1, [o1])]); }
      snd('dice');
      return Promise.all([throwDie(o0, 0), throwDie(o1, 90 * ANIM)]);
    }
    /** after the opening roll: slide both dice to the starter's side (order: [human die, computer die]) */
    function gatherDice(first) {
      dice.forEach((o, i) => {
        o.side = first; o.n = 2; o.i = i; o.jy = 0;
        if (view) {
          const px = o.x, py = o.y; dieRest(o); const nx = o.x, ny = o.y;
          o.rest = [(nx - (first === 0 ? g.cxR : g.cxL)) / g.u, (ny - g.cy) / g.d]; o.x = px; o.y = py;
          if (noMotion()) settleDie(o); else view.slideDie(o, nx, ny, 0.36).then(() => rest3(o));
          return;
        }
        const from = dieT(o); dieRest(o); const to = dieT(o);
        o.el.style.transform = to;
        if (!noMotion()) o.el.animate([{ transform: from }, { transform: to }], { duration: 420 * ANIM, easing: 'cubic-bezier(.3,.9,.3,1)' });
      });
      return new Promise(r => setTimeout(r, noMotion() ? 0 : 430 * ANIM));
    }
    /** playable = how many dice the rules let this roll use (fewer than rolled when blocked); the rest are struck out */
    function markDice(vals, prefix, done, playable) {
      if (!dice.length || !vals) return;
      const left = BG.remainingDice(vals, prefix || []);
      if (view) setTimeout(wake, 0);
      if (view && vals[0] === vals[1]) {
        const used = done ? 4 : 4 - left.length, lim = playable == null ? 4 : playable;
        dice.forEach((o, i) => { o.el.classList.toggle('used', used >= (i + 1) * 2 || lim <= i * 2); });
        if (left4) Array.from(left4.children).forEach((e, i) => { e.className = i >= lim ? 'dead' : i < used ? 'used' : ''; });
        return;
      }
      if (vals[0] === vals[1]) {
        const used = 4 - left.length;
        dice.forEach((o, i) => { const dead = playable != null && i >= playable; o.el.classList.toggle('dead', dead); o.el.classList.toggle('used', !dead && (done || i < used)); });
      }
      else { const l = left.slice(); dice.forEach(o => { const k = l.indexOf(o.v); if (k >= 0) { l.splice(k, 1); o.el.classList.toggle('used', !!done); } else o.el.classList.add('used'); }); }
    }
    const dimDice = () => { dice.forEach(o => o.el.classList.add('used')); if (left4) Array.from(left4.children).forEach(e => { e.className = 'used'; }); wake(); };
    function diceHit(clientX, clientY) {
      const [x, y] = localXY(clientX, clientY);
      const r = Math.max(g.ds * 0.8, 18);
      return dice.some(o => Math.abs(x - o.x) < r && Math.abs(y - o.y) < r);
    }

    // ---------- doubling cube ----------
    const cubeEl = h('div', 'dcube', '<div class="sh"></div><div class="c3"></div>');
    const cubeTag = h('div', 'cube-tag'); cubeTag.hidden = true;
    diceLayer.append(cubeEl, cubeTag);
    const CUBE_FACES = [[64, 0, 0], [2, 0, 90], [4, 90, 0], [8, 0, 180], [16, 0, -90], [32, -90, 0]]; // value, rotateX, rotateY of the face
    const CUBE_SHOW = { 1: [0, 0], 64: [0, 0], 2: [0, -90], 4: [-90, 0], 8: [0, 180], 16: [0, 90], 32: [90, 0] };
    CUBE_FACES.forEach(f => { const e = h('div', 'f' + (f[0] >= 16 ? ' sm' : ''), String(f[0])); e.dataset.rx = f[1]; e.dataset.ry = f[2]; cubeEl.lastChild.appendChild(e); });
    const cube = { v: 1, owner: -1, offerTo: -1, spin: 0, hidden: false, dead: false };
    function layoutCube(noAnim) {
      const hs = g.qs / 2;
      $$('.f', cubeEl).forEach(e => { e.style.transform = 'rotateX(' + e.dataset.rx + 'deg) rotateY(' + e.dataset.ry + 'deg) translateZ(' + hs + 'px)'; });
      let x = g.bx, y = g.cy, sc = 1;
      if (cube.offerTo >= 0) { x = cube.offerTo === 0 ? g.cxR : g.cxL; sc = 1.35; }
      else if (cube.owner === 0) y = g.bot - hs - 3;
      else if (cube.owner === 1) y = g.top + hs + 3;
      const shown = cube.offerTo >= 0 ? cube.v * 2 : cube.v;
      const rot = CUBE_SHOW[Math.min(shown, 64)] || [0, 0];
      if (view) view.setCube({ x, y, scale: sc, value: shown === 1 ? 64 : Math.min(shown, 64), hidden: cube.hidden, dead: cube.dead, field: cube.offerTo >= 0 }, noAnim);
      if (noAnim) { cubeEl.style.transition = 'none'; cubeEl.lastChild.style.transition = 'none'; }
      cubeEl.style.transform = T(x - hs, y - hs) + ' scale(' + sc + ')';
      cubeEl.lastChild.style.transform = 'translateZ(' + (-hs) + 'px) rotateX(' + (rot[0] + cube.spin * 360) + 'deg) rotateY(' + rot[1] + 'deg)';
      cubeEl.classList.toggle('offer', cube.offerTo >= 0);
      cubeEl.classList.toggle('gone', cube.hidden);
      cubeEl.classList.toggle('dead', cube.dead);
      cubeTag.hidden = !cube.dead || cube.hidden;
      cubeTag.textContent = cube.tag || '';
      cubeTag.style.transform = 'translate(' + g.bx + 'px,' + (g.cy + g.qs * 0.5 + 9) + 'px) translate(-50%,-50%)';
      if (noAnim) { void cubeEl.offsetWidth; cubeEl.style.transition = ''; cubeEl.lastChild.style.transition = ''; }
    }
    function setCube(v, owner, o) {
      o = o || {};
      const changed = v !== cube.v || cube.offerTo >= 0;
      if (changed && !o.snap) { cube.spin += 1; snd('cube'); }
      cube.v = v; cube.owner = owner; cube.offerTo = -1;
      cube.hidden = !!o.hidden; cube.dead = !!o.dead; cube.tag = o.tag || '';
      layoutCube(o.snap || noMotion());
    }
    function offerCube(to) { clearDice(); cube.offerTo = to; cube.spin += 1; snd('cube'); layoutCube(noMotion()); }

    // ---------- overlays ----------
    function callout(text, cls) {
      const e = h('div', 'callout ' + (cls || ''), esc(text));
      root.appendChild(e); setTimeout(() => e.remove(), 2200);
    }
    function note(text) {
      $$('.bnote', root).forEach(e => e.remove());
      const e = h('div', 'bnote', text);
      root.appendChild(e); setTimeout(() => e.remove(), 2600);
    }
    function toast(text, ms) {
      $$('.toast', root).forEach(e => e.remove());
      const e = h('div', 'toast', text); e.style.setProperty('--tms', (ms || 1700) + 'ms');
      root.appendChild(e); setTimeout(() => e.remove(), (ms || 1700) + 60);
    }

    /** x of the bar's centre line for a board W wide (mirrors computeGeo) — used to sit the bar on a foldable's hinge */
    function barXFor(W) { const fx = clamp(W * 0.02, 7, 20), div = fx * 0.75; return fx + 6.5 * ((W - 2 * fx - div) / (12 + 1.0 + 1.08)); }
    // ---------- sizing ----------
    function resize() {
      const wrap = $('#boardWrap');
      const aw = wrap.clientWidth, ah = wrap.clientHeight;
      if (aw < 50 || ah < 50) return;
      const ratio = clamp(aw / ah, 0.8, 1.42);   // (hinge layout sizes #boardWrap itself, so this still holds)
      let W = Math.min(aw, ah * ratio), H = W / ratio;
      if (H > ah) { H = ah; W = H * ratio; }
      W = Math.floor(W); H = Math.floor(H);
      if (g && g.W === W && g.H === H) return;
      root.style.width = W + 'px'; root.style.height = H + 'px';
      computeGeo(W, H);
      drawArt();
      for (const k in stacks) restack(k, null, true);
      dice.forEach(settleDie); place4();
      layoutCube(true);
      if (lastTargets) showTargets(lastTargets);
      if (lastArrows) showArrows(lastArrows);
    }
    /** switch between the 3D and the plain board; the position, dice and cube carry over */
    let lost3 = false;            // graphics memory can run out for a moment: try 3D once more, then stay with the plain board
    function set3D(on) {
      if (!!view === !!on) return !!view;
      if (on) {
        try {
          view = window.BG3D.create(root, cks, { speed: () => ANIM || 1, place: placeEl, sound: snd,
            impact: (k, v) => { if (window.BGSound) window.BGSound.play('die', v, k); }, onLost: () => { set3D(false); if (!lost3) { lost3 = true; setTimeout(() => idle().then(() => { if (S.settings.board3d && !view) set3D(true); }), 4000); } } });
        } catch (e) { console.warn('[bg] 3D board unavailable, staying with the plain one:', e && e.message); view = null; $$('canvas.gl', root).forEach(x => x.remove()); return false; }
      } else { const v = view; view = null; v.destroy(); }
      root.classList.toggle('is3d', !!view);
      dice.forEach(o => { o.d3 = null; });
      computeGeo(g.W, g.H); drawArt();
      for (const k in stacks) restack(k, null, true);
      dice.forEach(settleDie); place4(); layoutCube(true);
      if (lastTargets) showTargets(lastTargets);
      if (lastArrows) showArrows(lastArrows);
      return !!view;
    }
    stacks = emptyStacks();
    resize();
    if (!g) { computeGeo(360, 380); drawArt(); }
    if (window.ResizeObserver) new ResizeObserver(() => resize()).observe($('#boardWrap'));
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));

    return {
      root, setPosition, move, unmove, topOf, idle, fly, place, restack, slot, keyOf,
      clearMarks, markSources, select, showTargets, showArrows, locAt, localXY,
      rollDice, rollOpening, gatherDice, markDice, dimDice, clearDice, diceHit,
      setCube, offerCube, callout, toast, resize, barXFor,
      setNumbers(on) { showNumbers = !!on; if (g) drawArt(); },
      setTheme, note, set3D, wake,
      get view() { return view; },
      get theme() { return theme; },
      get geo() { return g; },
      get stacks() { return stacks; },
    };
  })();

  // =====================================================================================
  // STATE, SETTINGS, AI / COACH ACCESS
  // =====================================================================================
  const DEFAULTS = { level: 'intermediate', mode: 'single', jacoby: true, tutor: true, pips: true, meter: true, autoRoll: false,
    speed: 'normal', autoForced: false, autoBearoff: false, numbers: true, pipTrainer: false, verdicts: true, boardDesign: 'rotate', board3d: true };
  const S = {
    settings: Object.assign({}, DEFAULTS, LS.get('settings', {})),
    game: null, rec: null, sess: null, phase: 'home', startPos: null, prefix: [], meta: {},
    epoch: 0, auto: false, autoLoop: false, drill: null, drillQ: [], drillI: 0, streak: 0, sel: null, dests: [],
    log: [], next: null, speedOverride: null, humanTurns: 0,
  };
  const coach = () => window.BGCoach || null;
  const store = () => (window.BGCoach && window.BGCoach.store) || null;
  const FALLBACK_LEVELS = [
    { id: 'beginner', name: 'Beginner', blurb: 'Makes frequent, human-looking errors.' },
    { id: 'casual', name: 'Casual', blurb: 'Plays sensibly but misses a lot.' },
    { id: 'intermediate', name: 'Intermediate', blurb: 'Solid club player.' },
    { id: 'advanced', name: 'Advanced', blurb: 'Strong, few mistakes.' },
    { id: 'expert', name: 'Expert', blurb: 'The strongest setting.' }];
  const LEVELS = () => (window.BGAI && Array.isArray(window.BGAI.LEVELS) && window.BGAI.LEVELS.length ? window.BGAI.LEVELS : FALLBACK_LEVELS);
  const levelName = id => { const l = LEVELS().find(x => x.id === id); return l ? l.name : id; };

  /** Minimal built-in opponent so the board still works when ai.js is missing or throws. */
  function fallbackAI() {
    const score = (pos, p) => {
      let s = BG.pip(pos, 1 - p) - BG.pip(pos, p);
      for (let i = 0; i < 24; i++) { const c = BG.count(pos, p, i); if (c === 1) s -= 5; else if (c >= 2) s += 2.5; }
      return s + pos.off[p] * 3 + pos.bar[1 - p] * 6;
    };
    const rank = (pos, p, dice) => BG.legalTurns(pos, p, dice).map(t => ({ moves: t.moves, pos: t.pos, key: t.key, equity: score(t.pos, p) / 60, plies: 0 })).sort((a, b) => b.equity - a.equity);
    const wp = pos => clamp(0.5 + (BG.pip(pos, 1) - BG.pip(pos, 0)) / 160, 0.03, 0.97);
    const P = v => Promise.resolve(v);
    return {
      chooseTurn: (pos, p, dice) => P(rank(pos, p, dice)[0] || null),
      rankTurns: (pos, p, dice) => P(rank(pos, p, dice)),
      shouldDouble: () => P(false), shouldTake: () => P(true), analyzeCube: () => P(null),
      evaluate: (pos, onRoll) => { const w = onRoll === 0 ? wp(pos) : 1 - wp(pos); return P({ pWin: w, pGammonWin: 0, pGammonLoss: 0, equity: 2 * w - 1 }); },
      winProb: pos => P(wp(pos)), terminate() {},
    };
  }
  const FB = fallbackAI();
  let aiMain = null, aiBack = null;
  function mkClient() { try { if (window.BGAI && window.BGAI.client) return window.BGAI.client(); } catch (e) { console.warn('[bg] BGAI.client failed', e); } return FB; }
  const ai = () => aiMain || (aiMain = mkClient());
  const aiBG = () => aiBack || (aiBack = mkClient());
  const withTimeout = (p, ms, fb) => Promise.race([Promise.resolve(p).catch(e => { console.warn('[bg] async call failed', e); return fb; }), new Promise(r => setTimeout(() => r(fb), ms))]);
  /** call the AI client; on failure fall back to the built-in heuristic so the game never stalls */
  function aiCall(name, args, ms) {
    let p;
    try { p = ai()[name].apply(ai(), args); } catch (e) { console.warn('[bg] ai.' + name + ' threw', e); p = FB[name].apply(FB, args); }
    let settled = false;
    return Promise.race([
      Promise.resolve(p).then(v => { settled = true; return v; }, e => { settled = true; console.warn('[bg] ai.' + name + ' rejected', e); return FB[name].apply(FB, args); }),
      new Promise(r => setTimeout(() => { if (!settled) console.warn('[bg] ai.' + name + ' timed out; using the built-in fallback'); r(FB[name].apply(FB, args)); }, ms || 12000)),
    ]);
  }
  const cloneGame = () => { const g = S.game; return { pos: BG.clone(g.pos), turn: g.turn, dice: g.dice ? g.dice.slice() : null, cube: g.cube, cubeOwner: g.cubeOwner,
    matchLen: g.matchLen, score: g.score.slice(), crawford: g.crawford, crawfordDone: g.crawfordDone, jacoby: g.jacoby }; };
  const alive = tok => tok === S.epoch;
  const moving = () => S.phase === 'h-move' || S.phase === 'drill';
  const livePos = () => (S.game && S.game.dice && S.startPos && S.game.turn >= 0 ? BG.applyMoves(S.startPos, S.game.turn, S.prefix) : (S.game ? S.game.pos : BG.newPosition()));
  const fmtEq = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3);
  function fmtMoves(p, moves) {
    if (!moves || !moves.length) return '(no play)';
    const out = [];
    moves.map(m => BG.formatMove(p, m)).forEach(t => { const l = out[out.length - 1]; if (l && l.t === t) l.n++; else out.push({ t, n: 1 }); });
    return out.map(o => o.t + (o.n > 1 ? '(' + o.n + ')' : '')).join(' ');
  }

  /** the 3D board is a separate file: the plain board shows at once and is swapped when it is ready */
  let load3 = null;
  function load3D(on) {
    if (!on) { if (Board.view) Board.set3D(false); return; }
    if (Board.view) return;
    if (window.BG3D) { Board.set3D(true); return; }
    if (load3) return;
    const self = document.querySelector('script[src*="ui.js"]'), v = self ? (self.getAttribute('src').split('?')[1] || '') : '';
    load3 = document.createElement('script'); load3.src = 'board3d.js' + (v ? '?' + v : ''); load3.async = true;
    load3.onload = () => Board.idle().then(() => { if (S.settings.board3d && !Board.view && window.BG3D) Board.set3D(true); });
    load3.onerror = () => { load3.remove(); load3 = null; };
    document.head.appendChild(load3);
  }
  function applySettings() {
    const st = S.settings;
    document.body.classList.toggle('no-pips', !st.pips);
    document.body.classList.toggle('no-meter', !st.meter);
    const sp = S.speedOverride || st.speed;
    ANIM = sp === 'instant' ? 0 : sp === 'fast' ? 0.5 : sp === 'turbo' ? 0 : 1;
    PACE = sp === 'instant' ? 0.3 : sp === 'fast' ? 0.55 : sp === 'turbo' ? 0.02 : 1;
    Board.setNumbers(st.numbers);
    load3D(st.board3d);
    LS.set('settings', st);
    paintSound();
  }
  function paintSound() {
    const m = window.BGSound ? window.BGSound.muted : true;
    $('#btnSound').innerHTML = m
      ? '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  }

  // =====================================================================================
  // SHEETS + MODALS
  // =====================================================================================
  let sheetCur = null;
  function closeSheet(val) {
    if (!sheetCur) return;
    const s = sheetCur; sheetCur = null;
    document.body.classList.remove('sheet-open');
    s.el.classList.add('out'); setTimeout(() => s.el.remove(), 210);
    s.resolve(val === undefined ? null : val);
  }
  /** Non-blocking bottom sheet — the board stays visible. o: {kicker, sev, title, html, buttons:[{label,value,cls}], auto} */
  function sheet(o) {
    closeSheet(null);
    return new Promise(resolve => {
      const el = h('div', 'sheet');
      el.innerHTML = (o.kicker ? '<div class="kicker">' + esc(o.kicker) + (o.sev ? '<span class="sev ' + esc(o.sev) + '">' + esc(o.sev) + '</span>' : '') + '</div>' : '') +
        (o.title ? '<h4>' + esc(o.title) + '</h4>' : '') + '<div class="body">' + (o.html || '') + '</div><div class="btns"></div>';
      (o.buttons || [{ label: 'OK', value: true, cls: 'primary' }]).forEach(b => {
        const bt = h('button', 'btn ' + (b.cls || ''), esc(b.label)); bt.type = 'button';
        bt.onclick = () => { if (sheetCur && sheetCur.el === el) closeSheet(b.value); };
        el.lastChild.appendChild(bt);
      });
      const side = $('#side'), inSide = window.getComputedStyle(side).display !== 'none';
      (inSide ? $('#sideSheet') : $('#sheetRoot')).appendChild(el);
      document.body.classList.add('sheet-open');
      sheetCur = { el, resolve };
      if (o.onMount) o.onMount(el);
      if (S.auto) setTimeout(() => { if (sheetCur && sheetCur.el === el) closeSheet(o.auto !== undefined ? o.auto : (o.buttons ? o.buttons[0].value : true)); }, 40);
    });
  }
  const modals = [];
  /** o: {title, titleCls, sub, html, buttons, row, wide, clear, dismiss, onMount(m, close)} */
  function modal(o) {
    return new Promise(resolve => {
      const bg = h('div', 'modal-bg' + (o.clear ? ' clear' : ''));
      const m = h('div', 'modal' + (o.wide ? ' wide' : ''));
      m.setAttribute('role', 'dialog');
      m.innerHTML = (o.dismiss !== false ? '<button class="x" type="button" aria-label="Close">&times;</button>' : '') +
        (o.title ? '<h3 class="' + (o.titleCls || '') + '">' + esc(o.title) + '</h3>' : '') + (o.sub ? '<p class="sub">' + o.sub + '</p>' : '') +
        '<div class="body">' + (o.html || '') + '</div><div class="btns' + (o.row ? ' row' : '') + '"></div>';
      let closed = false;
      const entry = { dismiss: o.dismiss !== false, close: null };
      const close = v => { if (closed) return; closed = true; bg.remove(); const i = modals.indexOf(entry); if (i >= 0) modals.splice(i, 1); resolve(v === undefined ? null : v); };
      entry.close = close;
      (o.buttons || []).forEach(b => {
        const bt = h('button', 'btn ' + (b.cls || ''), esc(b.label)); bt.type = 'button';
        if (b.id) bt.dataset.id = b.id;
        bt.onclick = () => { if (b.onClick) { if (b.onClick(bt, close) === false) return; } if (!b.keep) close(b.value); };
        m.lastChild.appendChild(bt);
      });
      const x = $('.x', m); if (x) x.onclick = () => close(null);
      if (o.dismiss !== false) bg.addEventListener('pointerdown', e => { if (e.target === bg) close(null); });
      bg.appendChild(m); $('#modalRoot').appendChild(bg);
      modals.push(entry);
      if (o.onMount) o.onMount(m, close);
    });
  }
  const closeAllModals = () => modals.slice().forEach(e => e.close(null));

  // =====================================================================================
  // HUD
  // =====================================================================================
  const plaqueYou = $('#plaqueYou');
  const verdictEl = h('span', 'verdict'), streakEl = h('span', 'streak');
  plaqueYou.insertBefore(streakEl, $('.pips', plaqueYou)); plaqueYou.insertBefore(verdictEl, streakEl);
  function status(html) { $('#status').innerHTML = html || ''; }
  function setPhase(p) { S.phase = p; refreshUI(); if (S.auto) setTimeout(autoStep, 30); }
  function turnComplete() { return moving() && BG.nextMoves(S.startPos, 0, S.game.dice, S.prefix).length === 0; }
  function refreshUI() {
    const g = S.game, ph = S.phase;
    const bU = $('#btnUndo'), bD = $('#btnDouble'), bM = $('#btnMain'), bH = $('#btnHint');
    if (!g) { [bU, bD, bM, bH].forEach(b => { b.disabled = true; }); return; }
    const pos = livePos();
    $('#youPips').textContent = BG.pip(pos, 0); $('#oppPips').textContent = BG.pip(pos, 1);
    const match = g.matchLen > 0, drill = !!S.drill;
    $('#youScoreLbl').textContent = $('#oppScoreLbl').textContent = drill ? '' : match ? 'of ' + g.matchLen : 'Score';
    $('#youScore').textContent = drill ? '' : g.score[0]; $('#oppScore').textContent = drill ? '' : g.score[1];
    $('#oppName').textContent = 'Computer';
    $('#oppSub').textContent = drill ? 'Drill position' : levelName(S.sess ? S.sess.level : S.settings.level);
    const myTurn = ph === 'h-pre' || ph === 'h-move' || ph === 'h-wait' || ph === 'drill';
    $('#youSub').textContent = drill ? 'Drill ' + (S.drillI + 1) + ' of ' + S.drillQ.length : g.crawford ? 'Crawford game — no doubling' : match ? 'Match to ' + g.matchLen : (S.sess && S.sess.mode === 'money' ? 'Money session' + (g.jacoby ? ' · Jacoby' : '') : 'Single game');
    plaqueYou.classList.toggle('active', myTurn);
    $('#plaqueOpp').classList.toggle('active', ph === 'c-turn' || ph === 'cube-offer');
    const done = turnComplete();
    bU.disabled = !(moving() && S.prefix.length > 0);
    bD.disabled = !(ph === 'h-pre' && BG.canDouble(g, 0));
    bD.textContent = g.cube > 1 && g.cubeOwner === 0 ? 'Redouble' : 'Double';
    bH.disabled = !coachOrAI() || !(ph === 'h-move' || (ph === 'h-pre' && BG.canDouble(g, 0)));
    bM.classList.remove('busy');
    if (ph === 'h-pre') { bM.textContent = 'Roll'; bM.disabled = false; }
    else if (moving()) { bM.textContent = done ? (drill ? 'Check' : 'Confirm') : 'Confirm'; bM.disabled = !done; }
    else if (ph === 'h-wait') { bM.disabled = true; bM.classList.add('busy'); }
    else if (ph === 'drill-done') { bM.textContent = 'Next'; bM.disabled = false; }
    else { bM.textContent = ph === 'c-turn' || ph === 'cube-offer' ? 'Computer…' : ph === 'opening' ? 'Opening roll' : 'Roll'; bM.disabled = true; }
    bM.classList.toggle('pulse', !bM.disabled && (ph === 'h-pre' || done));
    paintMatchCard();
  }
  const coachOrAI = () => true;
  function paintMatchCard() {
    const g = S.game, c = $('#matchCard');
    if (!g) { c.innerHTML = ''; return; }
    const head = S.drill ? 'Drill' : g.matchLen > 0 ? 'Match to ' + g.matchLen : (S.sess && S.sess.mode === 'money' ? 'Money session' : 'Single game');
    if (S.drill) { c.innerHTML = '<h3>Drill</h3><div class="big">' + (S.drillI + 1) + ' of ' + S.drillQ.length + '</div><div class="row"><span>Solved this session</span><b>' + (S.drillRight || 0) + '</b></div>' + (S.drill.headline ? '<div class="row"><span>' + esc(S.drill.source === 'opening' ? 'Opening roll' : 'From your games') + '</span></div>' : ''); return; }
    c.innerHTML = '<h3>' + esc(head) + '</h3><div class="big">You ' + g.score[0] + ' – ' + g.score[1] + ' Computer</div>' +
      '<div class="row"><span>Cube</span><b>' + (g.crawford ? 'Crawford (no doubling)' : g.cube + (g.cubeOwner === 0 ? ' · yours' : g.cubeOwner === 1 ? ' · computer’s' : ' · centred')) + '</b></div>' +
      '<div class="row"><span>Opponent</span><b>' + esc(levelName(S.sess ? S.sess.level : S.settings.level)) + '</b></div>' +
      '<div class="row"><span>Board</span><b>' + esc(Board.theme.name) + '</b></div>' +
      (S.streak > 1 ? '<div class="row"><span>Good plays in a row</span><b>' + S.streak + '</b></div>' : '');
  }
  let meterTok = 0;
  function refreshMeter() {
    if (!S.settings.meter || !S.game || S.drill) return;
    const t = ++meterTok, g = S.game;
    const onRoll = g.turn >= 0 ? g.turn : 0;
    withTimeout(aiCall('winProb', [BG.clone(g.pos), onRoll], 4000), 4000, null).then(p => {
      if (t !== meterTok || typeof p !== 'number' || !isFinite(p)) return;
      const pc = clamp(p, 0, 1) * 100;
      $('#meterFill').style.width = pc.toFixed(1) + '%';
      $('#meterLbl').textContent = 'Win chance ' + Math.round(pc) + '%';
    });
  }
  function showVerdict(grade, n) {
    if (!grade || grade.forced) return;
    const sev = grade.severity || 'ok';
    const best = sev === 'ok' && (grade.rank === 1 || (grade.loss || 0) < 0.004);
    const label = best ? 'Best move' : sev === 'ok' ? 'Good move' : (sev.charAt(0).toUpperCase() + sev.slice(1)) + ' −' + Math.abs(grade.loss || 0).toFixed(3);
    if (sev === 'ok') S.streak++; else S.streak = 0;
    verdictEl.className = 'verdict show ' + sev; verdictEl.textContent = label;
    streakEl.textContent = S.streak > 1 ? 'Streak ' + S.streak : '';
    const li = $('#log li[data-n="' + n + '"] .v'); if (li) { li.className = 'v ' + sev; li.textContent = best ? '✓' : sev === 'ok' ? '·' : '−' + Math.abs(grade.loss || 0).toFixed(2); }
    const e = S.log.find(x => x.n === n); if (e) { e.sev = sev; e.vt = best ? '✓' : sev === 'ok' ? '·' : '−' + Math.abs(grade.loss || 0).toFixed(2); }
    paintMatchCard();
  }
  let bgChain = Promise.resolve(), bgPending = 0;
  /** grade a committed human play in the background (second AI client) — never blocks the game */
  function gradeInBackground(t, known) {
    if (known) { showVerdict(known, t.n); return; }
    const c = coach();
    if (!c || !c.gradeMove || !S.settings.verdicts || bgPending > 2) return;
    if (BG.legalTurns(t.posBefore, 0, t.dice).length < 2) return;
    const tok = S.epoch, game = Object.assign(cloneGame(), { cube: t.cube, cubeOwner: t.cubeOwner }); bgPending++;
    bgChain = bgChain.then(() => withTimeout(c.gradeMove(t.posBefore, t.dice, t.moves, aiBG(), { game }), 15000, null)).then(gr => { bgPending--; if (gr && alive(tok)) showVerdict(gr, t.n); }, () => { bgPending--; });
  }
  function addLog(e) {
    S.log.push(e);
    const li = h('li', e.cube ? 'cube' : '');
    li.dataset.n = e.n;
    li.innerHTML = '<span class="n">' + e.n + '</span><span class="dot p' + e.p + '"></span>' + (e.dice ? '<span class="d">' + e.dice[0] + '-' + e.dice[1] + '</span>' : '') +
      '<span class="m">' + esc(e.text) + '</span><span class="v ' + (e.sev || '') + '">' + (e.vt || '') + '</span>';
    const log = $('#log'); log.appendChild(li); log.scrollTop = log.scrollHeight;
  }
  function rebuildLog() {
    $('#log').innerHTML = ''; S.log = [];
    if (!S.rec) return;
    S.rec.turns.forEach(t => addLog(t.type === 'double'
      ? { n: t.n, p: t.player, cube: true, text: 'Doubles to ' + t.cube * 2 + ' — ' + (t.response === 'take' ? 'take' : 'pass') }
      : { n: t.n, p: t.player, dice: t.dice, text: fmtMoves(t.player, t.moves) }));
  }

  // ---------- dice tallies (trust panel) ----------
  const emptyTally = () => ({ rolls: 0, doubles: 0, pips: 0, faces: [0, 0, 0, 0, 0, 0] });
  function tally(t, dice) { t.rolls++; if (dice[0] === dice[1]) { t.doubles++; t.pips += dice[0] * 4; } else t.pips += dice[0] + dice[1]; t.faces[dice[0] - 1]++; t.faces[dice[1] - 1]++; }
  function tallyRoll(p, dice) {
    const all = LS.get('dice', null) || { p0: emptyTally(), p1: emptyTally() };
    if (!all.p0 || !all.p1 || !all.p0.faces || !all.p1.faces) { all.p0 = emptyTally(); all.p1 = emptyTally(); }
    tally(all['p' + p], dice); LS.set('dice', all);
  }
  function gameTallies(rec) {
    const out = [emptyTally(), emptyTally()];
    let first = true;
    ((rec && rec.turns) || []).forEach(t => { if (t.type !== 'move') return; if (first) { first = false; return; } tally(out[t.player], t.dice); });
    return out;
  }

  // =====================================================================================
  // AUTOSAVE
  // =====================================================================================
  function save(extra) {
    if (S.drill || !S.game || !S.rec || S.phase === 'over' || S.phase === 'home' && !S.game) return;
    LS.set('current', Object.assign({ v: 1, game: cloneGame(), sess: S.sess, rec: S.rec, meta: S.meta, streak: S.streak, theme: Board.theme.id, at: Date.now() }, extra || {}));
  }
  const savedGame = () => { const s = LS.get('current', null); return s && s.v === 1 && s.game && s.rec && s.game.pos && Array.isArray(s.game.pos.pts) ? s : null; };

  // =====================================================================================
  // GAME FLOW
  // =====================================================================================
  // ---------- board design rotation ----------
  const storedThemeId = () => { const s = LS.get('theme', null); const id = s && (typeof s === 'string' ? s : s.id); return themeById(id) ? id : null; };
  /** apply a design (pure restyle: CSS variables + static art; board state is untouched) */
  function useTheme(id, announce) {
    const t = themeById(id) || THEMES[0];
    if (Board.theme !== t || !$('#app').dataset.theme) Board.setTheme(t);
    if (announce) Board.note('Board · ' + esc(t.name));
    paintMatchCard();
    return t.id;
  }
  /** every new game: the next design in order, unless a fixed one is chosen in settings */
  function advanceTheme() {
    const fixed = S.settings.boardDesign;
    let id;
    if (fixed && fixed !== 'rotate' && themeById(fixed)) id = fixed;
    else { const cur = storedThemeId(); id = cur ? THEMES[(THEMES.findIndex(t => t.id === cur) + 1) % THEMES.length].id : THEMES[0].id; }
    LS.set('theme', { id });
    useTheme(id, true);
  }
  function cubeView(snap) {
    const g = S.game;
    if (S.drill) return Board.setCube(1, -1, { hidden: true, snap: true });
    const dead = g.crawford || (g.matchLen > 0 && g.matchLen === 1);
    Board.setCube(g.cube, g.cubeOwner, { snap, dead, tag: g.crawford ? 'Crawford' : dead ? 'No cube' : '' });
  }
  function enterTable() {
    $('#home').hidden = true; closeSheet(null); closeAllModals(); FX.clear();
    Board.showArrows(null); Board.clearMarks();
    verdictEl.className = 'verdict'; streakEl.textContent = S.streak > 1 ? 'Streak ' + S.streak : '';
    requestAnimationFrame(() => { layoutHinge(); Board.resize(); });
  }
  /** Foldable inner screen held like a book: size the two side rails so the board's centre bar sits exactly on the
   *  hinge (the middle of the viewport) — each half of the board gets its own panel, like a real folding set.
   *  Safari gives pages no fold/posture signal, so this is keyed on the screen's size and serves flat-open too. */
  const HINGE_Q = '(min-width:800px) and (max-width:1079px) and (min-height:440px) and (max-height:720px) and (min-aspect-ratio:13/10)';
  const HINGE_VQ = '(min-width:600px) and (max-width:700px) and (min-height:700px) and (max-height:980px)';
  function layoutHinge() {
    const table = $('#table'), wrap = $('#boardWrap'), on = window.matchMedia(HINGE_Q).matches, onV = !on && window.matchMedia(HINGE_VQ).matches;
    document.body.classList.toggle('hinge', on);
    let litLong = 0;
    try { litLong = +localStorage.getItem('bg1.lit') || 0; } catch (e) { litLong = 0; }
    if (on && window.innerWidth > litLong) { try { localStorage.setItem('bg1.lit', String(window.innerWidth)); } catch (e) { /* private mode */ } }
    // laptop-style (hinge across the middle): the whole board stands on the upright panel; the flat panel on the
    // table becomes the desk — status, win chance, match card, move list with the coach's verdicts, coach sheets, buttons
    let upperH = 0;
    if (onV) {
      const ih = window.innerHeight, standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
      const lit = standalone ? ih : (litLong > ih && litLong - ih < 220 ? litLong : ih + 132);   // browser bars sit above the page
      const hy = ih - lit / 2, app = $('#app'), top = app.getBoundingClientRect().top + (parseFloat(window.getComputedStyle(app).paddingTop) || 0);
      const u = Math.floor(hy - top - 5);
      if (u >= 240 && ih - hy >= 300) upperH = u;
    }
    document.body.classList.toggle('hinge-v', upperH > 0);
    if (upperH > 0) $('#stage').style.setProperty('--upperH', upperH + 'px'); else $('#stage').style.removeProperty('--upperH');
    wrap.style.removeProperty('--boardH');
    if (!on) { table.style.removeProperty('--railL'); table.style.removeProperty('--railR'); return; }
    const r = table.getBoundingClientRect(), hx = window.innerWidth / 2, gap = 10, minL = 132, minR = 100;
    if (r.height < 50) return;
    let W = Math.floor(r.height * 1.42);
    for (; W > 300; W -= 2) { const bx = Board.barXFor(W); if (hx - r.left - gap - bx >= minL && r.right - hx - gap - (W - bx) >= minR) break; }
    const bx = Board.barXFor(W);
    table.style.setProperty('--railL', Math.floor(hx - r.left - gap - bx) + 'px');
    table.style.setProperty('--railR', Math.floor(r.right - hx - gap - (W - bx)) + 'px');
  }
  window.addEventListener('resize', layoutHinge);
  window.addEventListener('orientationchange', () => setTimeout(layoutHinge, 220));
  function newMatch() {
    const st = S.settings, mode = st.mode;
    const matchLen = mode === 'm3' ? 3 : mode === 'm5' ? 5 : mode === 'm7' ? 7 : 0;
    S.sess = { mode: matchLen ? 'match' : mode === 'money' ? 'money' : 'single', level: st.level, games: 0 };
    S.game = BG.newGame({ matchLen, jacoby: mode === 'money' && st.jacoby });
    S.streak = 0;
    startGame();
  }
  function startGame() {
    const tok = ++S.epoch, g = S.game;
    S.drill = null; S.next = null; S.humanTurns = 0;
    S.rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), startedAt: Date.now(), endedAt: null, level: S.sess.level,
      matchLen: g.matchLen, scoreBefore: g.score.slice(), scoreAfter: null, crawford: !!g.crawford, firstPlayer: -1, turns: [], result: null,
      matchOver: false, matchWinner: -1, jacoby: !!g.jacoby, mode: S.sess.mode };
    S.startPos = null; S.prefix = []; S.meta = {};
    enterTable(); rebuildLog();
    advanceTheme();   // each new game gets the next board design (or the fixed one from settings)
    Board.clearDice(); Board.setPosition(g.pos, false); cubeView(true);
    S.phase = 'opening'; refreshUI(); refreshMeter(); save();
    openingRoll(tok);
  }
  async function openingRoll(tok) {
    setPhase('opening');
    status('Opening roll — the higher die starts');
    await sleep(450); if (!alive(tok)) return;
    let a, b;
    for (;;) {
      a = BG.rollDie(); b = BG.rollDie();
      await Board.rollOpening(a, b); if (!alive(tok)) return;
      if (a !== b) break;
      status('Both rolled ' + a + ' — roll again'); await sleep(900); if (!alive(tok)) return;
    }
    const g = S.game, first = a > b ? 0 : 1;
    S.rec.firstPlayer = first; g.turn = first; g.dice = [a, b];
    S.meta = { hintUsed: false, tutorWarned: false, couldDouble: false };
    status(first === 0 ? '<b>You</b> rolled higher — you start with ' + a + '-' + b : '<b>Computer</b> starts with ' + a + '-' + b);
    await sleep(500); if (!alive(tok)) return;
    await Board.gatherDice(first); if (!alive(tok)) return;
    save();
    afterRoll(tok);
  }
  function beginTurn(p) {
    const g = S.game;
    g.turn = p; g.dice = null; S.prefix = []; S.startPos = null;
    S.meta = { hintUsed: false, tutorWarned: false, couldDouble: BG.canDouble(g, p) };
    Board.showArrows(null);
    save(); refreshMeter();
    if (p === 0) humanPreRoll(S.epoch); else computerTurn(S.epoch);
  }
  async function humanPreRoll(tok) {
    const g = S.game, c = coach();
    Board.dimDice();
    S.cubeGrade = null;
    const can = BG.canDouble(g, 0);
    if (can && S.settings.tutor && c && c.gradeCube) { try { S.cubeGrade = Promise.resolve(c.gradeCube(cloneGame(), 'no-double', ai())).catch(() => null); } catch (e) { S.cubeGrade = null; } }
    setPhase('h-pre');
    status(can ? 'Your turn — <b>roll</b> or <b>double</b>' : 'Your turn — <b>roll</b>');
    S.humanTurns++;
    if (S.settings.pipTrainer && !S.auto && S.humanTurns > 2 && Math.random() < 0.2) { await pipQuiz(); if (!alive(tok) || S.phase !== 'h-pre') return; }
    if (S.settings.autoRoll && !can && !S.auto) { await sleep(380); if (alive(tok) && S.phase === 'h-pre') humanRoll(); }
  }
  async function humanRoll() {
    if (S.phase !== 'h-pre') return;
    const tok = S.epoch, g = S.game;
    setPhase('h-wait');
    if (S.cubeGrade && !S.meta.cubeWarned) {
      const gr = await withTimeout(S.cubeGrade, 3000, null); if (!alive(tok)) return;
      if (gr && (gr.severity === 'mistake' || gr.severity === 'blunder')) {
        S.meta.cubeWarned = true; S.meta.tutorWarned = true;
        const ch = await sheet({ kicker: 'Coach · cube', sev: gr.severity, title: gr.headline || 'You may be missing a double here',
          html: '<p>' + esc(gr.explanation || 'Rolling without doubling gives up equity in this position.') + '</p>' + (gr.tip ? '<p class="tip">' + esc(gr.tip) + '</p>' : ''),
          buttons: [{ label: 'Double', value: 'double', cls: 'primary' }, { label: 'Roll anyway', value: 'roll' }], auto: 'roll' });
        if (!alive(tok)) return;
        if (ch === 'double') { S.phase = 'h-pre'; return humanDouble(true); }
      }
    }
    const dice = BG.rollDice();
    g.dice = dice; tallyRoll(0, dice); save();
    status('You rolled <b>' + dice[0] + '-' + dice[1] + '</b>');
    await Board.rollDice(0, dice, true); if (!alive(tok)) return;
    afterRoll(tok);
  }
  async function afterRoll(tok) {
    const g = S.game, p = g.turn, dice = g.dice;
    S.startPos = BG.clone(g.pos); S.prefix = [];
    const n = BG.turnLength(S.startPos, p, dice);
    if (p === 1) return computerMove(tok);
    if (n === 0) {
      setPhase('h-wait'); Board.dimDice();
      status('No legal move with ' + dice[0] + '-' + dice[1] + ' — you pass');
      Board.toast('No legal move — you pass', 1500); snd('bad');
      await sleep(1500); if (!alive(tok)) return;
      return commitTurn([]);
    }
    const turns = BG.legalTurns(S.startPos, 0, dice);
    if (S.settings.autoForced && turns.length === 1 && !S.auto) {
      setPhase('h-wait'); status('Forced move — played for you');
      await playAuto(turns[0].moves, tok); if (!alive(tok)) return;
      return commitTurn(turns[0].moves);
    }
    if (S.settings.autoBearoff && !S.auto && BG.isRace(S.startPos) && BG.allHome(S.startPos, 0)) {
      const offs = turns.map(t => t.pos.off[0] - S.startPos.off[0]);
      if (offs.every(o => o === offs[0]) && offs[0] === n) {
        setPhase('h-wait'); status('Bearing off…');
        const ranked = await aiCall('rankTurns', [BG.clone(S.startPos), 0, dice.slice(), { deep: false }], 5000); if (!alive(tok)) return;
        const best = (ranked && ranked[0] && turns.find(t => t.key === ranked[0].key)) || turns[0];
        await playAuto(best.moves, tok); if (!alive(tok)) return;
        return commitTurn(best.moves);
      }
    }
    setPhase('h-move');
    refreshMarks();
    const rolled = dice[0] === dice[1] ? 4 : 2;
    if (n < rolled && !S.auto) { Board.toast(shortNote(n, dice), 2600); snd('tick'); }
  }
  /** plain-words reason a roll cannot be played in full (the rules require as many dice as possible, no more) */
  function shortNote(n, dice) {
    const dbl = dice[0] === dice[1];
    return dbl ? 'Only ' + n + ' of your four ' + dice[0] + 's can be played — the ' + (n === 3 ? 'last one is' : 'rest are') + ' blocked' : 'Only one of these dice can be played';
  }
  function moveStatus() {
    const dice = S.game.dice, n = BG.turnLength(S.startPos, 0, dice), dbl = dice[0] === dice[1], rolled = dbl ? 4 : 2;
    let s = 'Your move — <b>' + dice[0] + '-' + dice[1] + '</b>';
    if (dbl) s += ' · <b>' + S.prefix.length + '</b> of ' + n + ' played';
    if (n < rolled) s += ' <span class="gold">(' + (rolled - n) + ' blocked)</span>';
    return s;
  }
  /** why a tapped checker of yours cannot move right now */
  function whyStuck(loc) {
    const dice = S.game.dice, cur = BG.applyMoves(S.startPos, 0, S.prefix), left = BG.remainingDice(dice, S.prefix);
    if (!left.length) return 'All your dice are played — confirm or undo';
    if (cur.bar[0] > 0 && loc !== BG.BAR) return 'Your checker on the bar has to come in first';
    const raw = left.some(d => BG.singleMoves(cur, 0, d).some(m => m.from === loc));
    if (!raw) return 'That checker is blocked for ' + (left[0] === left[left.length - 1] ? left[0] + 's' : left.join(' and '));
    if (BG.turnLength(S.startPos, 0, dice) === 1 && dice[0] !== dice[1]) return 'Only one die can be played, and it must be the ' + Math.max(dice[0], dice[1]) + ' if possible';
    return 'Moving that one first would strand a die — you must play as many dice as you can';
  }
  async function playAuto(moves, tok) {
    for (const m of moves) { S.prefix.push(m); await Board.move(0, m); if (!alive(tok)) return; Board.markDice(S.game.dice, S.prefix); await sleep(90); }
    await sleep(350);
  }
  async function computerTurn(tok, pendingDouble) {
    const g = S.game;
    setPhase('c-turn'); Board.dimDice();
    status('Computer is thinking…');
    if (BG.canDouble(g, 1)) {
      const dbl = pendingDouble || await aiCall('shouldDouble', [cloneGame(), 1, S.sess.level], 8000);
      if (!alive(tok)) return;
      if (dbl) { const go = await computerDoubles(tok); if (!go || !alive(tok)) return; }
    }
    await sleep(420); if (!alive(tok)) return;
    const dice = BG.rollDice();
    g.dice = dice; tallyRoll(1, dice); save();
    status('Computer rolled <b>' + dice[0] + '-' + dice[1] + '</b>');
    await Board.rollDice(1, dice, true); if (!alive(tok)) return;
    afterRoll(tok);
  }
  async function computerMove(tok) {
    const g = S.game, dice = g.dice;
    setPhase('c-turn');
    const legal = BG.legalTurns(S.startPos, 1, dice);
    if (!legal.length) {
      status('Computer has no legal move — it passes'); Board.toast('Computer cannot move', 1300);
      await sleep(1300); if (!alive(tok)) return;
      return commitTurn([]);
    }
    const t0 = Date.now();
    let turn = await aiCall('chooseTurn', [BG.clone(S.startPos), 1, dice.slice(), S.sess.level, cloneGame()], 10000);
    if (!alive(tok)) return;
    let ok = turn && Array.isArray(turn.moves) && legal.find(t => t.key === BG.key(BG.applyMoves(S.startPos, 1, turn.moves)));
    if (ok) { // keep the AI's move order when it is itself a legal sequence, else use the engine's ordering for that position
      let cur = S.startPos, pre = [], fine = true;
      for (const m of turn.moves) { const nm = BG.nextMoves(S.startPos, 1, dice, pre).find(x => x.from === m.from && x.to === m.to && x.die === m.die); if (!nm) { fine = false; break; } pre.push(nm); cur = BG.applyMove(cur, 1, nm); }
      turn = fine ? { moves: pre } : ok;
    } else { console.warn('[bg] AI returned an illegal or empty turn; using a legal fallback', turn); turn = legal[0]; }
    await sleep(Math.max(0, 520 - (Date.now() - t0))); if (!alive(tok)) return;
    status('Computer plays <b>' + esc(fmtMoves(1, turn.moves)) + '</b>');
    for (const m of turn.moves) {
      S.prefix.push(m);
      await Board.move(1, m); if (!alive(tok)) return;
      Board.markDice(dice, S.prefix); refreshUI();
      await sleep(130); if (!alive(tok)) return;
    }
    await sleep(320); if (!alive(tok)) return;
    commitTurn(turn.moves);
  }
  function commitTurn(moves, grade) {
    const g = S.game, p = g.turn;
    const posAfter = BG.applyMoves(S.startPos, p, moves);
    const t = { n: S.rec.turns.length + 1, type: 'move', player: p, posBefore: S.startPos, dice: g.dice.slice(), moves: moves.map(m => ({ from: m.from, to: m.to, die: m.die, hit: !!m.hit })),
      posAfter, cube: g.cube, cubeOwner: g.cubeOwner, couldDouble: !!S.meta.couldDouble, hintUsed: !!S.meta.hintUsed, cubeHint: !!S.meta.cubeHint, tutorWarned: !!S.meta.tutorWarned };
    S.rec.turns.push(t);
    addLog({ n: t.n, p, dice: t.dice, text: fmtMoves(p, moves) });
    g.pos = posAfter;
    Board.clearMarks(); Board.showArrows(null); Board.markDice(g.dice, moves, true);
    if (p === 0 && moves.length && !S.meta.hintUsed) gradeInBackground(t, grade);
    const res = BG.result(posAfter);
    if (res) return endGame(res.winner, res.mult, false);
    beginTurn(1 - p);
  }

  // ---------- human move input helpers ----------
  function refreshMarks() {
    S.sel = null; S.dests = [];
    Board.select(null); Board.showTargets([]);
    if (moving()) {
      const nm = BG.nextMoves(S.startPos, 0, S.game.dice, S.prefix);
      Board.markSources(Array.from(new Set(nm.map(m => m.from))));
      const need = BG.turnLength(S.startPos, 0, S.game.dice);
      Board.markDice(S.game.dice, S.prefix, nm.length === 0, need);
      if (nm.length === 0 && S.phase === 'h-move') { const rolled = S.game.dice[0] === S.game.dice[1] ? 4 : 2; status('<span class="gold">Confirm</span> your move, or undo' + (need < rolled ? ' · ' + (rolled - need) + ' blocked' : '')); }
      else if (S.phase === 'h-move') status(moveStatus());
    } else Board.markSources([]);
    refreshUI();
  }
  function pick(loc) {
    S.sel = loc; S.dests = BG.destinations(S.startPos, 0, S.game.dice, S.prefix, loc);
    Board.select(loc); Board.showTargets(S.dests);
  }
  function playPath(path) {
    for (const m of path) { S.prefix.push(m); Board.move(0, m); }
    refreshMarks();
  }
  function undo() {
    if (!moving() || !S.prefix.length) return;
    const m = S.prefix.pop();
    Board.unmove(0, m); refreshMarks();
  }
  function undoAll() { while (S.prefix.length) Board.unmove(0, S.prefix.pop()); refreshMarks(); }

  async function humanConfirm() {
    if (S.phase === 'drill') return drillCheck();
    if (S.phase !== 'h-move' || !turnComplete()) return;
    const tok = S.epoch, c = coach(), moves = S.prefix.slice();
    let grade = null;
    if (S.settings.tutor && c && c.gradeMove && BG.legalTurns(S.startPos, 0, S.game.dice).length > 1) {
      setPhase('h-wait'); status('Coach is checking your move…');
      grade = await withTimeout(c.gradeMove(S.startPos, S.game.dice, moves, ai(), { game: cloneGame() }), 9000, null);
      if (!alive(tok)) return;
      if (grade && (grade.severity === 'mistake' || grade.severity === 'blunder') && !S.meta.tutorWarned) {
        S.meta.tutorWarned = true; snd('bad');
        const ch = await sheet({ kicker: 'Coach', sev: grade.severity, title: grade.headline || 'There is a clearly better play',
          html: '<p>This play gives up about <b class="mono">' + Math.abs(grade.loss || 0).toFixed(3) + '</b> equity' + (grade.rank && grade.nLegal ? ' — it ranks #' + grade.rank + ' of ' + grade.nLegal + ' legal plays' : '') + '. Want another look before you commit?</p>',
          buttons: [{ label: 'Reconsider', value: 're', cls: 'primary' }, { label: 'Show me', value: 'show' }, { label: 'Keep it', value: 'keep' }], auto: 'keep' });
        if (!alive(tok)) return;
        if (ch === 're' || ch === 'show' || ch == null) {
          undoAll(); S.phase = 'h-move'; refreshMarks();
          if (ch === 'show') { S.meta.hintUsed = true; showBest(grade.best && grade.best.moves, grade, moves); }
          else status('Take another look — <b>' + S.game.dice[0] + '-' + S.game.dice[1] + '</b>');
          return;
        }
      }
    }
    commitTurn(moves, grade);
  }
  /** arrows for the best play (+ optionally the rejected one) and the coach's explanation in a sheet */
  async function showBest(bestMoves, grade, played) {
    const list = [];
    if (played && played.length) list.push({ moves: played, color: Board.theme.arrowBad, opacity: 0.6 });
    if (bestMoves && bestMoves.length) list.push({ moves: bestMoves, color: Board.theme.arrow });
    Board.showArrows(list);
    const tok = S.epoch;
    const ch = await sheet({ kicker: 'Coach', sev: grade && grade.severity, title: 'Best: ' + fmtMoves(0, bestMoves),
      html: (grade && grade.explanation ? '<p>' + esc(grade.explanation) + '</p>' : '') + (grade && grade.tip ? '<p class="tip">' + esc(grade.tip) + '</p>' : '') + candHTML(grade && grade.candidates),
      buttons: [{ label: 'Play it for me', value: 'play', cls: 'primary' }, { label: 'I’ll play it', value: 'self' }], auto: 'play' });
    if (!alive(tok) || !moving()) return;
    if (ch === 'play' && bestMoves) { undoAll(); const ms = legalEquivalent(0, bestMoves); if (ms) playPath(ms); }
  }
  function candHTML(cands) {
    if (!cands || cands.length < 2) return '';
    const top = cands[0].equity;
    return '<ul class="cands">' + cands.slice(0, 4).map((c, i) => '<li><span>' + (i + 1) + '. ' + esc(fmtMoves(0, c.moves)) + '</span><span>' + (i === 0 ? 'best' : '−' + Math.abs(top - c.equity).toFixed(3)) + '</span></li>').join('') + '</ul>';
  }
  let hintBusy = false;
  async function hint() {
    if (hintBusy || !S.game) return;
    const tok = S.epoch, g = S.game, c = coach();
    if (S.phase === 'h-move') {
      hintBusy = true; $('#btnHint').classList.add('busy');
      try {
        undoAll(); S.meta.hintUsed = true;
        let bestMoves = null, gg = null;
        if (c && c.hint) {
          const hh = await withTimeout(c.hint(S.startPos, g.dice, ai(), { game: cloneGame() }), 30000, null);
          if (!alive(tok) || S.phase !== 'h-move') return;
          if (hh && hh.best) { bestMoves = hh.best.moves; gg = { severity: null, explanation: hh.text, candidates: hh.candidates }; }
        }
        if (!bestMoves) {
          const ranked = (c && c.hint) ? null : await withTimeout(ai().rankTurns(BG.clone(S.startPos), 0, g.dice.slice(), { game: cloneGame() }), 30000, null);
          if (!alive(tok) || S.phase !== 'h-move') return;
          if (!ranked || !ranked.length) { Board.toast('The coach is not responding — try again in a moment', 2000); S.meta.hintUsed = false; return; }
          bestMoves = ranked[0].moves; gg = { severity: null, candidates: ranked.slice(0, 4) };
        }
        $('#btnHint').classList.remove('busy'); hintBusy = false;
        await showBest(bestMoves, gg, null);
      } finally { hintBusy = false; $('#btnHint').classList.remove('busy'); }
    } else if (S.phase === 'h-pre' && BG.canDouble(g, 0)) {
      hintBusy = true; $('#btnHint').classList.add('busy');
      try {
        const a = await aiCall('analyzeCube', [cloneGame(), 0], 8000);
        if (!alive(tok) || S.phase !== 'h-pre') return;
        if (a) { S.meta.cubeHint = true; S.meta.cubeWarned = true; }   // the roll that follows is still the player's own
        if (!a) { await sheet({ kicker: 'Coach · cube', title: 'No cube analysis available', html: '<p>The analysis engine is not loaded.</p>' }); return; }
        const title = a.best === 'no-double' ? (a.tooGood ? 'Too good to double — play on for the gammon' : 'Not yet — keep rolling') : a.best === 'double-take' ? 'Double — the computer should take' : 'Double — the computer should pass';
        const cell = (k, lbl, v) => '<div class="' + (a.best === k ? 'best' : '') + '"><small>' + lbl + '</small><b>' + (typeof v === 'number' ? fmtEq(v) : '–') + '</b></div>';
        await sheet({ kicker: 'Coach · cube', title,
          html: '<p>You win about <b>' + Math.round((a.pWin || 0) * 100) + '%</b> from here' + (a.pGammonWin > 0.01 ? ', with <b>' + Math.round(a.pGammonWin * 100) + '%</b> gammons' : '') + '. Equity for each cube action:</p><div class="nums">' +
            cell('no-double', 'No double', a.noDouble) + cell('double-take', 'Double / take', a.doubleTake) + cell('double-pass', 'Double / pass', a.doublePass) + '</div>',
          buttons: [{ label: 'Got it', value: true, cls: 'primary' }] });
      } finally { hintBusy = false; $('#btnHint').classList.remove('busy'); }
    }
  }

  // ---------- cube ----------
  async function humanDouble(skipTutor) {
    const g = S.game, c = coach();
    if (S.phase !== 'h-pre' || !BG.canDouble(g, 0)) return;
    const tok = S.epoch;
    setPhase('h-wait');
    if (S.settings.tutor && !skipTutor && c && c.gradeCube) {
      const gr = await withTimeout(c.gradeCube(cloneGame(), 'double', ai()), 6000, null); if (!alive(tok)) return;
      if (gr && (gr.severity === 'mistake' || gr.severity === 'blunder')) {
        S.meta.tutorWarned = true;
        const ch = await sheet({ kicker: 'Coach · cube', sev: gr.severity, title: gr.headline || 'Doubling here looks wrong',
          html: '<p>' + esc(gr.explanation || '') + '</p>' + (gr.tip ? '<p class="tip">' + esc(gr.tip) + '</p>' : ''),
          buttons: [{ label: 'Don’t double', value: 'no', cls: 'primary' }, { label: 'Double anyway', value: 'yes' }], auto: 'yes' });
        if (!alive(tok)) return;
        if (ch !== 'yes') { S.meta.cubeWarned = true; setPhase('h-pre'); status('Your turn — <b>roll</b> or <b>double</b>'); return; }
      }
    }
    Board.offerCube(1);
    status('You double to <b>' + g.cube * 2 + '</b> — computer is deciding…');
    save({ pendingDouble: 0 });
    const t0 = Date.now();
    const take = await aiCall('shouldTake', [cloneGame(), 1, S.sess.level], 8000); if (!alive(tok)) return;
    await sleep(Math.max(0, 1000 - (Date.now() - t0))); if (!alive(tok)) return;
    const t = { n: S.rec.turns.length + 1, type: 'double', player: 0, posBefore: BG.clone(g.pos), cube: g.cube, cubeOwner: g.cubeOwner, response: take ? 'take' : 'pass', cubeHint: !!S.meta.cubeHint };
    S.rec.turns.push(t);
    addLog({ n: t.n, p: 0, cube: true, text: 'Doubles to ' + g.cube * 2 + ' — ' + (take ? 'take' : 'pass') });
    if (!take) { Board.toast('Computer passes — you win ' + g.cube + (g.cube === 1 ? ' point' : ' points'), 1500); await sleep(900); if (!alive(tok)) return; return endGame(0, 1, true); }
    BG.acceptDouble(g, 0); cubeView();
    Board.toast('Computer takes — cube at ' + g.cube, 1400);
    S.meta.couldDouble = false; S.cubeGrade = null;
    save(); setPhase('h-pre'); status('Computer takes. <b>Roll</b>');
    if (S.settings.autoRoll && !S.auto) { await sleep(700); if (alive(tok) && S.phase === 'h-pre') humanRoll(); }
  }
  /** computer offers the cube; resolves true when play continues (take), false when the game ended (pass) */
  async function computerDoubles(tok) {
    const g = S.game, c = coach();
    setPhase('cube-offer');
    save({ pendingDouble: 1 });
    Board.offerCube(0);
    status('Computer <b>doubles</b> to ' + g.cube * 2);
    let choice = null, warned = false;
    for (;;) {
      choice = await sheet({ kicker: 'Doubling cube', title: 'Computer doubles to ' + g.cube * 2,
        html: '<p><b>Take</b> and play on for ' + g.cube * 2 + ' points (you then own the cube), or <b>pass</b> and concede ' + g.cube + (g.cube === 1 ? ' point' : ' points') + ' now.</p>' +
          (S.settings.pips ? '<p class="fine">Pip count — you <b>' + BG.pip(g.pos, 0) + '</b>, computer <b>' + BG.pip(g.pos, 1) + '</b></p>' : ''),
        buttons: [{ label: 'Take', value: 'take', cls: 'primary' }, { label: 'Pass', value: 'pass' }], auto: 'take' });
      if (!alive(tok)) return false;
      if (choice !== 'take' && choice !== 'pass') continue;   // sheet was dismissed some other way: ask again
      if (S.settings.tutor && !warned && c && c.gradeCube) {
        const gr = await withTimeout(c.gradeCube(cloneGame(), choice, ai()), 6000, null); if (!alive(tok)) return false;
        if (gr && (gr.severity === 'mistake' || gr.severity === 'blunder')) {
          warned = true; S.meta.tutorWarned = true;
          const other = choice === 'take' ? 'pass' : 'take';
          const ch = await sheet({ kicker: 'Coach · cube', sev: gr.severity, title: gr.headline || 'The coach would ' + other + ' here',
            html: '<p>' + esc(gr.explanation || '') + '</p>' + (gr.tip ? '<p class="tip">' + esc(gr.tip) + '</p>' : ''),
            buttons: [{ label: 'Switch to ' + other, value: 'sw', cls: 'primary' }, { label: 'Keep my ' + choice, value: 'keep' }], auto: 'keep' });
          if (!alive(tok)) return false;
          if (ch === 'sw') choice = other;
        }
      }
      break;
    }
    const t = { n: S.rec.turns.length + 1, type: 'double', player: 1, posBefore: BG.clone(g.pos), cube: g.cube, cubeOwner: g.cubeOwner, response: choice, tutorWarned: warned };
    S.rec.turns.push(t);
    addLog({ n: t.n, p: 1, cube: true, text: 'Doubles to ' + g.cube * 2 + ' — ' + choice });
    if (choice === 'pass') { endGame(1, 1, true); return false; }
    BG.acceptDouble(g, 1); cubeView();
    S.meta.couldDouble = false;
    save(); setPhase('c-turn');
    return true;
  }

  // ---------- resign ----------
  async function resign() {
    const g = S.game;
    if (!g || S.drill || !(S.phase === 'h-pre' || S.phase === 'h-move')) { Board.toast('You can resign on your own turn', 1400); return; }
    const tok = S.epoch, unit = g.cube;
    const v = await modal({ title: 'Resign this game?', sub: 'Offer the computer a single game, a gammon or a backgammon. It accepts only if its own evaluation agrees the offer is fair — otherwise play continues.',
      buttons: [{ label: 'Resign single — ' + unit + (unit === 1 ? ' point' : ' points'), value: 1, cls: 'danger' }, { label: 'Resign gammon — ' + unit * 2 + ' points', value: 2, cls: 'danger' },
        { label: 'Resign backgammon — ' + unit * 3 + ' points', value: 3, cls: 'danger' }, { label: 'Keep playing', value: 0, cls: 'primary' }] });
    if (!v || !alive(tok) || !(S.phase === 'h-pre' || S.phase === 'h-move')) return;
    const pos = g.pos;
    let need = 1;
    if (pos.off[0] === 0) {
      const ev = await aiCall('evaluate', [BG.clone(pos), 0], 5000); if (!alive(tok)) return;
      const compEq = ev && typeof ev.equity === 'number' ? -ev.equity : 1.5;
      let bgPossible = pos.bar[0] > 0; for (let i = 18; i < 24; i++) if (pos.pts[i] > 0) bgPossible = true;
      need = compEq > 2.05 && bgPossible ? 3 : compEq > 1.05 ? 2 : 1;
    }
    if (v < need) { Board.toast('Computer declines — it is playing for a ' + (need === 3 ? 'backgammon' : 'gammon'), 2200); return; }
    if (S.prefix.length) undoAll();
    endGame(1, v, false, true);
  }

  // ---------- end of game ----------
  async function endGame(winner, mult, dropped, resigned) {
    const tok = S.epoch, g = S.game, rec = S.rec;
    setPhase('over'); closeSheet(null);
    Board.clearMarks(); Board.showArrows(null);
    const points = BG.pointsFor(g, mult, dropped);
    const sc = BG.scoreGame(g, winner, points);
    rec.endedAt = Date.now(); rec.scoreAfter = sc.score.slice();
    rec.result = { winner, mult: dropped ? 1 : mult, points, dropped: !!dropped, resigned: !!resigned };
    rec.matchOver = !!sc.matchOver; rec.matchWinner = sc.matchWinner;
    S.next = sc; g.score = sc.score.slice();
    LS.del('current'); LS.set('pending', rec);
    persistFinished(rec, null);   // counts in the record right away; the analysis is attached when it finishes (saveGame is idempotent per id)
    refreshUI();
    const youWin = winner === 0;
    const kind = dropped ? '' : mult === 3 ? 'Backgammon!' : mult === 2 ? 'Gammon!' : '';
    status(youWin ? '<span class="gold">You win</span>' : 'Computer wins');
    if (youWin) { snd('win'); FX.confetti(mult > 1 || sc.matchOver); } else snd('lose');
    if (kind && !(g.jacoby && g.cubeOwner === -1)) Board.callout(kind, youWin ? '' : 'lose');
    else if (sc.matchOver) Board.callout(youWin ? 'Match won!' : 'Match lost', youWin ? '' : 'lose');
    await new Promise(r => setTimeout(r, (kind || sc.matchOver ? 1900 : 900) * (S.speedOverride === 'turbo' ? 0.02 : Math.max(PACE, 0.7)))); if (!alive(tok)) return;
    resultModal(tok, rec, sc);
  }
  function persistFinished(rec, report) {
    const st = store();
    try { if (st && st.saveGame) st.saveGame(rec, report || null); } catch (e) { console.warn('[bg] saveGame failed', e); }
    LS.del('pending');
  }
  function resultModal(tok, rec, sc) {
    const r = rec.result, youWin = r.winner === 0, g = S.game, c = coach();
    const how = r.resigned ? (youWin ? 'Computer resigned' : 'You resigned') + (r.mult === 3 ? ' a backgammon' : r.mult === 2 ? ' a gammon' : '') : r.dropped ? (youWin ? 'Computer passed your double' : 'You passed the double') : r.mult === 3 ? 'Backgammon' : r.mult === 2 ? 'Gammon' : 'Single game';
    const pts = r.points + (r.points === 1 ? ' point' : ' points');
    const matchLine = g.matchLen > 0 ? (sc.matchOver ? (sc.matchWinner === 0 ? 'You win the match' : 'Computer wins the match') : 'Match to ' + g.matchLen + (sc.next.crawford ? ' · next game is the Crawford game' : '')) : (S.sess.mode === 'money' ? 'Money session' : 'Single game');
    const nextLabel = g.matchLen > 0 ? (sc.matchOver ? 'New match' : 'Next game') : (S.sess.mode === 'money' ? 'Next game' : 'Play again');
    let report = null, analysing = false;
    const html = '<div class="scoreline"><div class="s' + (youWin ? ' w' : '') + '"><small>You</small><b>' + sc.score[0] + '</b></div><div class="dash">' + esc(matchLine) + '</div><div class="s' + (!youWin ? ' w' : '') + '"><small>Computer</small><b>' + sc.score[1] + '</b></div></div>' +
      '<div class="analysis" id="anBox"></div>';
    const review = () => { try { c.ui.openReview(rec, report || undefined, { ai: ai(), onDrill: d => startDrill(d) }); } catch (e) { console.warn('[bg] openReview failed', e); Board.toast('Review is not available', 1500); } };
    modal({ title: youWin ? 'You win!' : 'Computer wins', titleCls: youWin ? 'win' : '', sub: esc(how) + ' · ' + pts + (g.cube > 1 ? ' (cube ' + g.cube + ')' : ''), dismiss: false, html, clear: true,
      buttons: [].concat(c && c.ui && c.ui.openReview ? [{ label: 'Review my mistakes', cls: 'primary', keep: true, onClick: review }] : [],
        [{ label: nextLabel, value: 'next', cls: c ? '' : 'primary' }, { label: 'Dice stats', keep: true, cls: 'ghost small', onClick: () => dicePanel(rec) }, { label: 'Home', value: 'home', cls: 'ghost small' }]),
      onMount(m) {
        const box = $('#anBox', m);
        if (!c || !c.analyzeGame) { box.innerHTML = '<span class="fine">Coach module not loaded — the game was not analysed.</span>'; persistFinished(rec, null); return; }
        analysing = true;
        box.innerHTML = 'Coach is analysing your game…<div class="bar"><i></i></div>';
        const bar = $('.bar i', box);
        const onProg = (a, b) => { let f = typeof b === 'number' && b > 0 ? a / b : (a && typeof a === 'object' ? (a.done / a.total) : a); if (isFinite(f)) bar.style.width = Math.round(clamp(f, 0, 1) * 100) + '%'; };
        Promise.resolve().then(() => c.analyzeGame(rec, aiBG(), onProg)).then(rep => {
          report = rep; analysing = false;
          persistFinished(rec, rep);
          const ms = (rep && rep.mistakes) || [], cn = (rep && rep.counts) || null;
          const bl = cn ? cn.blunders : ms.filter(x => x.severity === 'blunder').length, mi = cn ? cn.mistakes : ms.length - bl;
          box.innerHTML = '<div class="kp"><div><b>' + (rep && typeof rep.errorRate === 'number' ? rep.errorRate.toFixed(1) : '–') + '</b><small>Error rate</small></div><div><b>' + mi + '</b><small>Mistakes</small></div><div><b>' + bl + '</b><small>Blunders</small></div></div>' +
            (rep && rep.rating && rep.errorRate != null ? '<div><b style="color:var(--gold)">' + esc(typeof rep.rating === 'string' ? rep.rating : (rep.rating.label || '')) + '</b></div>' : '') + (rep && rep.summaryText ? '<div class="fine">' + esc(rep.summaryText) + '</div>' : '');
        }).catch(e => { console.warn('[bg] analyzeGame failed', e); analysing = false; persistFinished(rec, null); box.innerHTML = '<span class="fine">Analysis failed — the result was still recorded.</span>'; });
        void analysing;
        if (S.auto && S.autoLoop) setTimeout(() => { const b = $$('.btns .btn', m).find(x => x.textContent === nextLabel); if (b) b.click(); }, 400);
      },
    }).then(v => {
      if (!alive(tok)) return;
      if (v === 'next') {
        if (g.matchLen > 0 && sc.matchOver) return newMatch();
        if (S.sess.mode === 'single') return newMatch();
        S.game = BG.newGame(sc.next); S.sess.games++; startGame();
      } else showHome();
    });
  }

  /** Re-resolve a move list against the engine (so flags such as `hit` are the engine's). null if not a legal sequence. */
  function resolveMoves(p, moves) {
    const pre = [];
    for (const m of moves || []) {
      const nm = BG.nextMoves(S.startPos, p, S.game.dice, pre).find(x => x.from === m.from && x.to === m.to && x.die === m.die);
      if (!nm) return null;
      pre.push(nm);
    }
    return pre;
  }
  function legalEquivalent(p, moves) {
    const r = resolveMoves(p, moves);
    if (r && BG.nextMoves(S.startPos, p, S.game.dice, r).length === 0) return r;
    let key = null; try { key = BG.key(BG.applyMoves(S.startPos, p, moves || [])); } catch (e) { /* ignore */ }
    const t = BG.legalTurns(S.startPos, p, S.game.dice).find(x => x.key === key);
    return t ? t.moves : null;
  }

  // =====================================================================================
  // POINTER INPUT — tap-tap and drag
  // =====================================================================================
  let drag = null;
  /** Where a finger landed. Points are only ~25px wide on a phone, so a touch just beside a legal
   *  point counts as that point, provided the one on its other side is not legal too. */
  function touchLoc(e, dy, legal) {
    const loc = Board.locAt(e.clientX, e.clientY - dy);
    if (e.pointerType !== 'touch' || loc == null || legal.indexOf(loc) >= 0) return loc;
    const near = [-0.6, 0.6].map(k => Board.locAt(e.clientX + k * Board.geo.u, e.clientY - dy)).filter(l => l != null && l !== loc && legal.indexOf(l) >= 0);
    return near.length === 1 ? near[0] : loc;
  }
  Board.root.addEventListener('pointerdown', e => {
    if (e.button || drag) return;
    if (S.phase === 'h-pre') { const g = Board.geo, xy = Board.localXY(e.clientX, e.clientY); if (Math.abs(xy[0] - g.cxR) < g.u * 2.2 && Math.abs(xy[1] - g.cy) < g.d * 1.2) humanRoll(); return; }
    if (!moving()) return;
    if (turnComplete() && Board.diceHit(e.clientX, e.clientY)) { humanConfirm(); return; }
    const from = BG.nextMoves(S.startPos, 0, S.game.dice, S.prefix).map(m => m.from);
    const loc = touchLoc(e, 0, S.sel != null ? S.dests.map(d => d.to).concat(from) : from);
    if (loc == null) return;
    if (S.sel != null && loc !== S.sel) {
      const dst = S.dests.find(d => d.to === loc);
      if (dst) { e.preventDefault(); playPath(dst.path); return; }
    }
    if (from.indexOf(loc) < 0) {
      if (S.sel != null) refreshMarks(); else if (loc !== BG.OFF && Board.topOf(0, loc)) { snd('bad'); if (S.phase === 'h-move') Board.toast(whyStuck(loc), 2200); }
      return;
    }
    const was = S.sel === loc;
    pick(loc);
    const c = Board.topOf(0, loc);
    if (!c) return;
    drag = { c, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, was, loc };
    try { Board.root.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  Board.root.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 7) return;
      drag.moved = true; drag.c.el.classList.add('drag'); drag.c.el.style.zIndex = 700;
    }
    const xy = Board.localXY(e.clientX, e.clientY);
    drag.c.x = xy[0]; drag.c.y = xy[1] - (e.pointerType === 'touch' ? Board.geo.d * 0.55 : 0);
    Board.place(drag.c);
  });
  function endDrag(e, cancel) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag; drag = null;
    try { Board.root.releasePointerCapture(d.id); } catch (err) { /* ignore */ }
    d.c.el.classList.remove('drag');
    if (!d.moved) { if (d.was) refreshMarks(); return; }
    const loc = cancel || !e ? null : touchLoc(e, e.pointerType === 'touch' ? Board.geo.d * 0.55 : 0, S.dests.map(x => x.to));
    const dst = loc != null && moving() ? S.dests.find(x => x.to === loc) : null;
    if (dst && S.sel === d.loc) { playPath(dst.path); return; }
    const c = d.c;
    c.q = c.q.then(() => Board.fly(c, c.tx, c.ty, { flat: true, dur: 190 }));
  }
  Board.root.addEventListener('pointerup', e => endDrag(e, false));
  Board.root.addEventListener('pointercancel', e => endDrag(e, true));
  Board.root.addEventListener('contextmenu', e => e.preventDefault());

  function mainAction() {
    if (S.phase === 'h-pre') humanRoll();
    else if (moving()) humanConfirm();
    else if (S.phase === 'drill-done') nextDrill();
  }
  $('#btnMain').onclick = mainAction;
  $('#btnUndo').onclick = undo;
  $('#btnDouble').onclick = () => humanDouble(false);
  $('#btnHint').onclick = hint;
  $('#btnMenu').onclick = openMenu;
  $('#btnSound').onclick = () => { if (window.BGSound) { window.BGSound.toggle(); paintSound(); snd('tick'); const cb = $('#home input[data-k="sound"]'); if (cb) cb.checked = !window.BGSound.muted; } };
  window.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { const top = modals[modals.length - 1]; if (top) { if (top.dismiss) top.close(null); } else if (S.sel != null) refreshMarks(); return; }
    if (modals.length || !$('#home').hidden || document.documentElement.classList.contains('bgc-open') || (coach() && coach().ui && coach().ui.isOpen && coach().ui.isOpen())) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter') { if (tag === 'BUTTON') return; e.preventDefault(); if (!sheetCur) mainAction(); }
    else if (k === 'z') undo();
    else if (k === 'd') { if (!sheetCur) humanDouble(false); }
    else if (k === 'h') { if (!sheetCur) hint(); }
  });

  // =====================================================================================
  // HOME / MENU / SETTINGS / PANELS
  // =====================================================================================
  const MODES = [['single', 'Single game'], ['m3', '3 points'], ['m5', '5 points'], ['m7', '7 points'], ['money', 'Money']];
  const TOGGLES = {
    tutor: ['Tutor mode', 'Coach warns before you commit a mistake'],
    pips: ['Pip counts', 'Show both race counts'],
    meter: ['Win-chance meter', 'Live estimate above the board'],
    autoRoll: ['Auto-roll', 'When there is no cube decision'],
    sound: ['Sound', 'Quiet dice and checker clicks'],
    jacoby: ['Jacoby rule', 'Money play: gammons count only after a double'],
    board3d: ['Realistic 3D board', 'Lifelike materials, light and dice physics; turn off for the simple board'],
    numbers: ['Point numbers', '1–24 along the board edge'],
    verdicts: ['Move verdicts', 'Grade each play after you confirm'],
    autoForced: ['Auto-play forced moves', 'When only one play is legal'],
    autoBearoff: ['Auto bear-off', 'In a pure race when every play takes the same number off'],
    pipTrainer: ['Pip-count trainer', 'Occasionally asks you to count both sides'],
  };
  function togHTML(k) {
    const on = k === 'sound' ? !(window.BGSound && window.BGSound.muted) : !!S.settings[k];
    return '<label class="tog" data-tog="' + k + '"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + '><span class="sw"></span><span>' + TOGGLES[k][0] + '<small>' + TOGGLES[k][1] + '</small></span></label>';
  }
  const speedHTML = () => '<div class="setrow"><span>Animation speed</span><div class="seg" data-seg="speed">' + [['normal', 'Normal'], ['fast', 'Fast'], ['instant', 'Instant']].map(s => '<button type="button" data-v="' + s[0] + '" class="' + (S.settings.speed === s[0] ? 'on' : '') + '">' + s[1] + '</button>').join('') + '</div></div>';
  const designHTML = () => {
    const cur = S.settings.boardDesign && S.settings.boardDesign !== 'rotate' && themeById(S.settings.boardDesign) ? S.settings.boardDesign : 'rotate';
    return '<div class="lbl">Board design</div><div class="designs">' +
      '<button type="button" class="design' + (cur === 'rotate' ? ' on' : '') + '" data-design="rotate"><span class="sw rot"><svg viewBox="0 0 56 38" aria-hidden="true"><rect width="56" height="38" rx="6" fill="#16273c"/><path d="M19 19a9 9 0 0115.4-6.4M37 19a9 9 0 01-15.4 6.4" fill="none" stroke="#e3b866" stroke-width="2.4" stroke-linecap="round"/><path d="M35.5 7.5v6h-6M20.500 30.500v-6h6" fill="none" stroke="#e3b866" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span><b>Rotate each game</b></button>' +
      THEMES.map(t => '<button type="button" class="design' + (cur === t.id ? ' on' : '') + '" data-design="' + t.id + '"><span class="sw">' + swatchSVG(t) + '</span><b>' + esc(t.name) + '</b></button>').join('') + '</div>';
  };
  function bindSettings(rootEl) {
    $$('[data-design]', rootEl).forEach(b => { b.onclick = () => {
      const v = b.dataset.design;
      S.settings.boardDesign = v;
      $$('[data-design]').forEach(x => x.classList.toggle('on', x.dataset.design === v));
      if (v !== 'rotate') { LS.set('theme', { id: v }); useTheme(v, S.phase !== 'home'); if (S.game && !S.drill && S.rec && !S.rec.result && S.phase !== 'home' && S.phase !== 'over') save(S.phase === 'cube-offer' ? { pendingDouble: 1 } : undefined); }
      applySettings(); snd('tick');
    }; });
    $$('input[data-k]', rootEl).forEach(cb => { cb.onchange = () => {
      const k = cb.dataset.k;
      if (k === 'sound') { if (window.BGSound) window.BGSound.setMuted(!cb.checked); snd('tick'); }
      else S.settings[k] = cb.checked;
      applySettings(); refreshUI(); if (k === 'meter') refreshMeter();
    }; });
    $$('[data-seg="speed"] button', rootEl).forEach(b => { b.onclick = () => { S.settings.speed = b.dataset.v; $$('[data-seg="speed"] button', rootEl).forEach(x => x.classList.toggle('on', x === b)); applySettings(); }; });
  }
  function drillCounts() {
    let all = []; const st = store();
    try { all = (st && st.getDrills && st.getDrills()) || []; } catch (e) { all = []; }
    all = all.filter(d => d && d.pos && Array.isArray(d.pos.pts) && (Array.isArray(d.dice) || d.kind === 'cube'));
    const now = Date.now();
    const due = all.filter(d => { if (d.due == null) return true; const t = typeof d.due === 'number' ? d.due : Date.parse(d.due); return !isFinite(t) || t <= now; });
    return { all, due };
  }
  function dueN(dc) { try { const st = store(); if (st && st.dueCount) return st.dueCount(); } catch (e) { /* ignore */ } return dc.due.length; }
  function showHome() {
    S.epoch++; S.drill = null; S.phase = 'home'; S.auto = false;
    closeSheet(null); closeAllModals(); Board.showArrows(null); Board.clearMarks();
    buildHome(); $('#home').hidden = false; refreshUI();
  }
  function buildHome() {
    const st = S.settings, hm = $('#home'), saved = savedGame(), c = coach(), lv = LEVELS();
    if (!lv.find(l => l.id === st.level)) st.level = lv[Math.min(2, lv.length - 1)].id;
    let pills = '';
    try {
      const r = store() && store().getRecord && store().getRecord();
      if (r) {
        let w = 0, l = 0; Object.keys(r.byLevel || {}).forEach(k => { w += r.byLevel[k].w || 0; l += r.byLevel[k].l || 0; });
        if (w + l > 0) {
          pills += '<span class="pill">Record <b>' + w + '–' + l + '</b></span>';
          const cur = (r.byLevel || {})[st.level]; if (cur && (cur.w || cur.l)) pills += '<span class="pill">vs ' + esc(levelName(st.level)) + ' <b>' + (cur.w || 0) + '–' + (cur.l || 0) + '</b></span>';
          if (r.streak) pills += '<span class="pill">Streak <b>' + r.streak + '</b></span>';
          if (r.bestStreak) pills += '<span class="pill">Best <b>' + r.bestStreak + '</b></span>';
          if (r.matchesW || r.matchesL) pills += '<span class="pill">Matches <b>' + (r.matchesW || 0) + '–' + (r.matchesL || 0) + '</b></span>';
        } else pills = '<span class="pill">No games on record yet</span>';
      }
    } catch (e) { pills = ''; }
    const dc = drillCounts();
    const savedLbl = saved ? 'Resume game · ' + esc(levelName((saved.sess && saved.sess.level) || saved.rec.level)) + (saved.game.matchLen ? ' · ' + saved.game.score[0] + '–' + saved.game.score[1] + ' to ' + saved.game.matchLen : '') : '';
    hm.innerHTML = '<div class="home-card"><h2>Backgammon <em>Trainer</em></h2><p class="tag">Play the computer, then let the coach show you where the equity went.</p>' +
      (pills ? '<div class="recline">' + pills + '</div>' : '') +
      '<div class="lbl">Opponent</div><div class="levels">' + lv.map((l, i) => '<button type="button" class="level' + (l.id === st.level ? ' on' : '') + '" data-lv="' + esc(l.id) + '"><b>' + esc(l.name) + '</b><span class="dots">' + lv.map((_, j) => '<i class="' + (j <= i ? 'on' : '') + '"></i>').join('') + '</span></button>').join('') + '</div><div class="blurb" id="lvBlurb"></div>' +
      '<div class="lbl">Game</div><div class="seg" id="modeSeg">' + MODES.map(m => '<button type="button" data-v="' + m[0] + '" class="' + (st.mode === m[0] ? 'on' : '') + '">' + m[1] + '</button>').join('') + '</div>' +
      '<div class="lbl">Options</div><div class="toggles">' + ['tutor', 'pips', 'meter', 'autoRoll', 'sound', 'jacoby'].map(togHTML).join('') + '</div>' +
      '<details class="more"><summary>More settings</summary><div class="toggles" style="margin-top:6px">' + ['board3d', 'verdicts', 'numbers', 'autoForced', 'autoBearoff', 'pipTrainer'].map(togHTML).join('') + '</div>' + speedHTML() + '</details>' + designHTML() +
      '<div class="home-go">' + (saved ? '<button type="button" class="btn primary wide" id="hResume">' + savedLbl + '</button>' : '<button type="button" class="btn wide primary" id="hPlay">Play</button>') + '</div>' +
      '<div class="home-actions">' +
      (saved ? '<button type="button" class="btn wide" id="hPlay">Start a new game</button>' : '') +
      '<button type="button" class="btn" id="hStats"' + (c && c.ui && c.ui.openStats ? '' : ' disabled') + '>Stats &amp; review</button>' +
      '<button type="button" class="btn" id="hDrills"' + (c ? '' : ' disabled') + '>Drills' + (dc.all.length ? ' (' + dueN(dc) + ' due)' : '') + '</button>' +
      '<button type="button" class="btn ghost small" id="hRules">Rules &amp; about</button><button type="button" class="btn ghost small" id="hDice">Dice stats</button>' +
      '</div></div>';
    const blurb = () => { const l = lv.find(x => x.id === st.level); $('#lvBlurb', hm).textContent = l ? (l.blurb || '') : ''; };
    blurb();
    const jac = () => { const t = $('[data-tog="jacoby"]', hm); if (t) t.style.display = st.mode === 'money' ? '' : 'none'; };
    jac();
    $$('.level', hm).forEach(b => { b.onclick = () => { st.level = b.dataset.lv; $$('.level', hm).forEach(x => x.classList.toggle('on', x === b)); blurb(); applySettings(); snd('tick'); }; });
    $$('#modeSeg button', hm).forEach(b => { b.onclick = () => { st.mode = b.dataset.v; $$('#modeSeg button', hm).forEach(x => x.classList.toggle('on', x === b)); jac(); applySettings(); snd('tick'); }; });
    bindSettings(hm);
    $('#hPlay', hm).onclick = async () => {
      if (saved) { const ok = await modal({ title: 'Start a new game?', sub: 'Your unfinished game will be abandoned (it is not counted in your record).', row: true, buttons: [{ label: 'Start new', value: true, cls: 'danger' }, { label: 'Cancel', value: false, cls: 'primary' }] }); if (!ok) return; LS.del('current'); }
      newMatch();
    };
    if (saved) $('#hResume', hm).onclick = resumeGame;
    $('#hStats', hm).onclick = openStats;
    $('#hDrills', hm).onclick = () => startDrill();
    $('#hRules', hm).onclick = rulesPanel;
    $('#hDice', hm).onclick = () => dicePanel(null);
  }
  function openStats() { try { coach().ui.openStats({ onDrill: d => startDrill(d), ai: ai() }); } catch (e) { console.warn('[bg] openStats failed', e); Board.toast('Stats are not available', 1400); } }
  function resumeGame() {
    const s = savedGame(); if (!s) return showHome();
    const tok = ++S.epoch, g = s.game;
    S.drill = null; S.game = g; S.rec = s.rec; S.meta = s.meta || {}; S.streak = s.streak || 0;
    S.sess = s.sess || { mode: g.matchLen ? 'match' : 'single', level: s.rec.level || S.settings.level, games: 0 };
    S.prefix = []; S.startPos = null; S.next = null; S.humanTurns = 3;
    enterTable(); rebuildLog();
    if (s.theme && themeById(s.theme)) useTheme(s.theme, true);   // a resumed game keeps the design it started with; old saves keep the current one
    Board.clearDice(); Board.setPosition(g.pos, false); cubeView(true); S.phase = 'h-wait'; refreshUI(); refreshMeter();
    if (BG.result(g.pos)) { LS.del('current'); return showHome(); }
    if (g.turn < 0) return openingRoll(tok);
    if (g.dice) { Board.rollDice(g.turn, g.dice, false); return afterRoll(tok); }
    if (s.pendingDouble === 1 && g.turn === 1) return computerTurn(tok, true);
    const meta = S.meta; beginTurn(g.turn); if (meta && meta.cubeWarned) S.meta.cubeWarned = true; if (meta && meta.cubeHint) S.meta.cubeHint = true;
  }
  function openMenu() {
    const inGame = S.game && !S.drill && S.phase !== 'home' && S.phase !== 'over';
    const c = coach();
    modal({ title: 'Menu', html: '<div class="menu-list" id="mList"></div><h4>Settings</h4><div class="toggles">' + ['tutor', 'pips', 'meter', 'autoRoll', 'sound', 'board3d', 'verdicts', 'numbers', 'autoForced', 'autoBearoff', 'pipTrainer'].map(togHTML).join('') + '</div>' + speedHTML() + designHTML(), wide: true,
      onMount(m, close) {
        const add = (label, fn, cls, dis) => { const b = h('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.disabled = !!dis; b.onclick = () => { close(null); fn(); }; $('#mList', m).appendChild(b); };
        add('Resign…', resign, 'danger', !inGame);
        add(S.drill ? 'Exit drills' : 'Home', () => showHome());
        add('Stats &amp; review', openStats, '', !(c && c.ui && c.ui.openStats));
        add('Drills', () => startDrill(), '', !c);
        add('Dice stats', () => dicePanel(S.rec));
        add('Move log', logPanel, '', !S.rec);
        add('Rules &amp; about', rulesPanel);
        bindSettings(m);
      } });
  }
  function logPanel() {
    modal({ title: 'Move log', sub: 'Standard notation from each player’s own side: <b>24/18</b>, <b>*</b> = hit, <b>bar/</b>, <b>/off</b>.', html: '<ol class="log" style="max-height:52vh">' + $('#log').innerHTML + '</ol>' });
  }
  function dicePanel(rec) {
    const gt = gameTallies(rec || S.rec), all = LS.get('dice', null) || { p0: emptyTally(), p1: emptyTally() };
    const row = (name, t) => '<tr><td>' + name + '</td><td>' + t.rolls + '</td><td>' + t.doubles + ' <small>(' + (t.rolls ? (100 * t.doubles / t.rolls).toFixed(1) : '–') + '%)</small></td><td>' + (t.rolls / 6).toFixed(1) + '</td><td>' + (t.rolls ? (t.pips / t.rolls).toFixed(2) : '–') + '</td></tr>';
    const head = '<tr><th></th><th>Rolls</th><th>Doubles</th><th>Expected</th><th>Avg pips</th></tr>';
    const f0 = all.p0.faces || [], f1 = all.p1.faces || [];
    const n0 = f0.reduce((a, b) => a + b, 0) || 1, n1 = f1.reduce((a, b) => a + b, 0) || 1;
    const mx = Math.max(0.25, ...f0.map(v => v / n0), ...f1.map(v => v / n1));
    let hist = '<div class="hist"><div class="exp" style="bottom:' + ((1 / 6) / mx * 100).toFixed(1) + '%"></div>';
    for (let i = 0; i < 6; i++) hist += '<div class="col"><i class="a" style="height:' + ((f0[i] || 0) / n0 / mx * 100).toFixed(1) + '%" title="You: ' + (f0[i] || 0) + '"></i><i class="b" style="height:' + ((f1[i] || 0) / n1 / mx * 100).toFixed(1) + '%" title="Computer: ' + (f1[i] || 0) + '"></i></div>';
    hist += '</div><div class="hist-x"><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span></div>';
    modal({ title: 'Dice', wide: true, sub: 'Both sides’ dice come from the same cryptographic random generator (<b>BG.rollDice</b>). The computer never sees a roll before it is thrown and cannot influence it.',
      html: '<h4>This game</h4><table class="dice-tbl">' + head + row('You', gt[0]) + row('Computer', gt[1]) + '</table>' +
        '<h4>All time</h4><table class="dice-tbl">' + head + row('You', all.p0) + row('Computer', all.p1) + '</table>' +
        '<h4>Faces rolled, all time (light = you, dark = computer, dashed = 1 in 6)</h4>' + hist +
        '<p class="fine">Expected: doubles on 1 roll in 6, average 8.17 pips per roll. Opening rolls are left out (they can never be doubles). Small samples swing a lot — over a few hundred rolls both sides converge.</p>' });
  }
  function rulesPanel() {
    modal({ title: 'Rules & about', wide: true, html:
      '<h4>The goal</h4><p>Move all fifteen of your checkers into your home board (bottom right, points 1–6) and bear them off before the computer does. You always play the light checkers and move from the 24-point down to the 1-point; the computer plays the dark set in the opposite direction. The board design changes with each new game (or pick one under Board design) — the rules and the layout never do.</p>' +
      '<h4>Moving</h4><ul><li>Each die is a separate move; doubles are played four times.</li><li>You may land on an empty point, your own point, or a single opposing checker (a <b>blot</b>) — hitting it sends it to the bar.</li><li>Two or more opposing checkers block a point.</li><li>A checker on the bar must re-enter in the opponent’s home board before anything else moves.</li><li>You must play both dice if any legal sequence allows it; if only one can be played it must be the larger one when possible.</li><li>Once all your checkers are home you bear off. A die larger than your highest point takes a checker from the highest occupied point.</li></ul>' +
      '<h4>Scoring and the cube</h4><ul><li>Single game = 1 × cube. <b>Gammon</b> (loser has borne off nothing) = 2 ×. <b>Backgammon</b> (loser also has a checker on the bar or in the winner’s home) = 3 ×.</li><li>Before rolling, the player with access to the cube may double. The opponent either <b>takes</b> (stakes double, they now own the cube) or <b>passes</b> (loses the current stake).</li><li><b>Crawford rule</b>: in match play, the first game after a player gets to one point from winning is played without the cube.</li><li><b>Jacoby rule</b> (money sessions, optional): gammons and backgammons count only once the cube has been turned.</li></ul>' +
      '<h4>Controls</h4><p>Tap a checker, then tap a glowing destination — or drag it. Multi-die hops with one checker are offered directly. <b>Undo</b> works until you confirm. Keys: Space roll/confirm, Z undo, D double, H hint.</p>' +
      '<h4>Training</h4><p><b>Hint</b> shows the best play with the coach’s reasoning. <b>Tutor mode</b> checks each play and each cube decision before you commit. After every game, <b>Review my mistakes</b> walks through what cost you equity, and your errors become <b>drills</b> that come back until you get them right.</p>' +
      '<h4>The engine</h4><p>Advanced and Expert, and all of the coach’s analysis, use the open-source <b>wildbg</b> neural nets by Carsten Wenderdel (public domain, CC0), looking two plies ahead, with an exact table for bear-offs. It is a strong engine but weaker than GNU Backgammon or eXtreme Gammon, so trust its “mistake” and “blunder” calls and treat small differences as a matter of taste.</p>' +
      '<h4>Fair dice</h4><p>Every roll for both players comes from <b>BG.rollDice</b>, which uses the browser’s cryptographic random number generator. The computer chooses its move only after the dice are shown, exactly as you do. The Dice panel keeps running totals so you can check for yourself.</p>' +
      '<p class="fine">Everything is stored only in this browser (localStorage). No network calls.</p>' });
  }
  async function pipQuiz() {
    const pos = S.game.pos, t0 = Date.now();
    document.body.classList.add('pips-hidden');
    let inputs = [];
    const v = await sheet({ kicker: 'Pip-count trainer', title: 'Count both sides before you roll',
      html: '<div class="pipform"><div><label>Your pips</label><input inputmode="numeric" pattern="[0-9]*" maxlength="3"></div><div><label>Computer’s pips</label><input inputmode="numeric" pattern="[0-9]*" maxlength="3"></div></div>',
      buttons: [{ label: 'Check', value: 'go', cls: 'primary' }, { label: 'Skip', value: 'skip' }], auto: 'skip',
      onMount(el) { inputs = $$('input', el); inputs.forEach(i => i.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); closeSheet('go'); } })); } });
    const vals = inputs.map(i => parseInt(i.value, 10));
    document.body.classList.remove('pips-hidden');
    if (v !== 'go' || vals.some(x => !isFinite(x))) return;
    const act = [BG.pip(pos, 0), BG.pip(pos, 1)], err = [Math.abs(vals[0] - act[0]), Math.abs(vals[1] - act[1])], secs = Math.round((Date.now() - t0) / 1000);
    const st = LS.get('piptrain', { n: 0, err: 0, secs: 0, exact: 0 });
    st.n++; st.err += err[0] + err[1]; st.secs += secs; if (err[0] + err[1] === 0) st.exact++; LS.set('piptrain', st);
    snd(err[0] + err[1] === 0 ? 'good' : 'tick');
    await sheet({ kicker: 'Pip-count trainer', title: err[0] + err[1] === 0 ? 'Spot on' : 'Off by ' + err[0] + ' and ' + err[1],
      html: '<p>You: guessed <b>' + vals[0] + '</b>, actual <b>' + act[0] + '</b>. Computer: guessed <b>' + vals[1] + '</b>, actual <b>' + act[1] + '</b>. Time ' + secs + 's.</p><p class="fine">' + st.n + ' counts so far · average error ' + (st.err / (2 * st.n)).toFixed(1) + ' pips per side · ' + st.exact + ' exact · average ' + Math.round(st.secs / st.n) + 's</p>',
      buttons: [{ label: 'Continue', value: true, cls: 'primary' }] });
  }

  // =====================================================================================
  // DRILLS
  // =====================================================================================
  function startDrill(d, extra) {
    const c = coach();
    try { if (c && c.ui && c.ui.close) c.ui.close(); } catch (e) { /* ignore */ }
    let q;
    const ok = x => x && x.pos && (x.dice || x.kind === 'cube');
    if (ok(d)) { q = [d]; if (extra && Array.isArray(extra.queue)) extra.queue.forEach(x => { if (ok(x) && x.id !== d.id && q.length < 12) q.push(x); }); }
    else { const dc = drillCounts(); q = (dc.due.length ? dc.due : dc.all).slice(0, 12); }
    if (!q.length) { modal({ title: 'No drills yet', sub: 'Finish a game and review it — every mistake the coach finds becomes a drill that returns until you solve it.', buttons: [{ label: 'OK', value: true, cls: 'primary' }] }); return; }
    S.auto = false;
    S.drillQ = q; S.drillI = 0; S.drillRight = 0;
    runDrill();
  }
  function runDrill() {
    const tok = ++S.epoch, d = S.drillQ[S.drillI];
    S.drill = d; S.rec = null;
    if (d.kind === 'cube') return runCubeDrill(tok, d);
    S.game = BG.newGame(); S.game.pos = BG.clone(d.pos); S.game.turn = 0; S.game.dice = d.dice.slice();
    S.startPos = BG.clone(d.pos); S.prefix = []; S.meta = {};
    if (!S.sess) S.sess = { mode: 'single', level: S.settings.level, games: 0 };
    enterTable(); $('#log').innerHTML = ''; S.log = [];
    Board.clearDice(); Board.setPosition(d.pos, false); cubeView(true);
    S.phase = 'h-wait'; refreshUI();
    status('Drill — find the best play');
    Board.rollDice(0, d.dice, true).then(() => {
      if (!alive(tok)) return;
      if (BG.turnLength(S.startPos, 0, d.dice) === 0) return nextDrill();
      S.phase = 'drill'; refreshMarks();
      status('Drill ' + (S.drillI + 1) + '/' + S.drillQ.length + ' — best play for <b>' + d.dice[0] + '-' + d.dice[1] + '</b>' + (d.at && d.at.matchLen > 0 ? ' · you ' + d.at.score[0] + '–' + d.at.score[1] + ' to ' + d.at.matchLen + (d.at.cube > 1 ? ', cube ' + d.at.cube : '') : ''));
    });
  }
  /** A cube drill: the position as it stood, then double / roll on, or take / pass. */
  async function runCubeDrill(tok, d) {
    const c = coach(), take = d.side === 'take';
    S.game = BG.newGame(); S.game.pos = BG.clone(d.pos); S.game.turn = take ? 1 : 0; S.game.dice = null;
    S.game.cube = d.cube || 1; S.game.cubeOwner = d.cubeOwner == null ? -1 : d.cubeOwner;
    S.startPos = BG.clone(d.pos); S.prefix = []; S.meta = {};
    if (!S.sess) S.sess = { mode: 'single', level: S.settings.level, games: 0 };
    enterTable(); $('#log').innerHTML = ''; S.log = [];
    Board.clearDice(); Board.setPosition(d.pos, false); cubeView(true); Board.clearMarks();
    S.phase = 'h-wait'; refreshUI();
    status('Drill ' + (S.drillI + 1) + '/' + S.drillQ.length + ' — ' + (take ? 'take or pass?' : 'double or roll on?'));
    const kicker = 'Cube drill ' + (S.drillI + 1) + ' of ' + S.drillQ.length;
    const ans = await sheet({ kicker, title: take ? 'Take or pass?' : 'Double or roll on?',
      html: '<p>' + esc(c.cubeQuestion(d).replace(/ (Take or pass|Double or roll on)\?$/, '')) + '</p><p class="fine">Pip count — you <b>' + BG.pip(d.pos, 0) + '</b>, opponent <b>' + BG.pip(d.pos, 1) + '</b></p>',
      buttons: c.cubeChoices(d).map(x => ({ label: x.label, value: x.value })).concat([{ label: 'Exit', value: 'exit' }]) });
    if (!alive(tok)) return;
    if (ans === 'exit' || ans == null) return showHome();
    const correct = ans === d.best, last = S.drillI >= S.drillQ.length - 1;
    try { const st = store(); if (st && st.gradeDrill) st.gradeDrill(d.id, correct); } catch (e) { console.warn('[bg] gradeDrill failed', e); }
    if (correct) S.drillRight++;
    snd(correct ? 'good' : 'bad'); S.phase = 'drill-done';
    const ch = await sheet({ kicker, sev: correct ? 'ok' : d.severity, title: correct ? 'Correct — ' + c.CUBE_WORD[d.best].toLowerCase() : 'Not quite — the right call is ' + c.CUBE_WORD[d.best].toLowerCase(),
      html: '<p class="fine">What the coach said about your choice in the game (' + esc(c.CUBE_WORD[d.played].toLowerCase()) + '):</p><p>' + esc(d.explanation || '') + '</p>' + (d.tip ? '<p class="tip">' + esc(d.tip) + '</p>' : ''),
      buttons: [{ label: last ? 'Finish' : 'Next drill', value: 'next', cls: 'primary' }, { label: 'Exit', value: 'exit' }] });
    if (!alive(tok)) return;
    if (ch === 'exit') showHome(); else nextDrill();
  }
  async function drillCheck() {
    if (S.phase !== 'drill' || !turnComplete()) return;
    const tok = S.epoch, d = S.drill, c = coach(), moves = S.prefix.slice();
    setPhase('h-wait'); status('Coach is checking…');
    let grade = null;
    if (c && c.gradeMove) grade = await withTimeout(c.gradeMove(S.startPos, d.dice, moves, ai(), { game: d.at }), 12000, null);
    if (!alive(tok)) return;
    const playedKey = BG.key(BG.applyMoves(S.startPos, 0, moves));
    let bestMoves = (grade && grade.best && grade.best.moves) || d.bestMoves || null;
    // right = the coach grades it fine, or it is one of the drill's accepted plays, or the best play itself
    const same = ms => { try { return !!ms && BG.key(BG.applyMoves(S.startPos, 0, ms)) === playedKey; } catch (e) { return false; } };
    const correct = (grade ? grade.severity === 'ok' : false) || (d.accept || []).some(same) || same(bestMoves);
    try { const st = store(); if (st && st.gradeDrill) st.gradeDrill(d.id, correct); } catch (e) { console.warn('[bg] gradeDrill failed', e); }
    if (correct) S.drillRight++;
    snd(correct ? 'good' : 'bad');
    undoAll(); S.phase = 'drill-done'; Board.clearMarks(); refreshUI();
    status(correct ? '<span class="gold">Correct</span>' : 'Not quite — compare the arrows');
    const arrows = [];
    if (!correct) arrows.push({ moves, color: Board.theme.arrowBad, opacity: 0.65 });
    if (bestMoves) arrows.push({ moves: bestMoves, color: Board.theme.arrow });
    else if (correct) arrows.push({ moves, color: Board.theme.arrow });
    Board.showArrows(arrows);
    const last = S.drillI >= S.drillQ.length - 1;
    const ch = await sheet({ kicker: 'Drill ' + (S.drillI + 1) + ' of ' + S.drillQ.length, sev: grade ? grade.severity : (correct ? 'ok' : 'mistake'),
      title: correct ? (grade && (grade.loss || 0) < 0.004 ? 'Correct — that’s the best play' : 'Good — close enough to best') : 'Not quite' + (grade ? ' — gives up ' + Math.abs(grade.loss || 0).toFixed(3) : ''),
      html: '<p>You played <b>' + esc(fmtMoves(0, moves)) + '</b>' + (bestMoves && !correct ? '; best is <b style="color:var(--gold)">' + esc(fmtMoves(0, bestMoves)) + '</b>' : '') + '.</p>' +
        ((grade && grade.explanation) || d.explanation ? '<p>' + esc((grade && grade.explanation) || d.explanation) + '</p>' : '') + (grade && grade.tip ? '<p class="tip">' + esc(grade.tip) + '</p>' : ''),
      buttons: [{ label: last ? 'Finish' : 'Next drill', value: 'next', cls: 'primary' }].concat(correct ? [] : [{ label: 'Try again', value: 'retry' }], [{ label: 'Exit', value: 'exit' }]) });
    if (!alive(tok)) return;
    if (ch === 'retry') { Board.showArrows(null); S.phase = 'drill'; refreshMarks(); status('Try again — <b>' + d.dice[0] + '-' + d.dice[1] + '</b>'); }
    else if (ch === 'exit') showHome();
    else if (ch === 'next') nextDrill();
  }
  function nextDrill() {
    closeSheet(null);
    if (S.drillI >= S.drillQ.length - 1) {
      const n = S.drillQ.length, r = S.drillRight || 0;
      S.epoch++;
      modal({ title: 'Drills done', sub: 'You solved <b>' + r + '</b> of <b>' + n + '</b>. Missed positions come back sooner; solved ones are spaced further apart.', dismiss: false, buttons: [{ label: 'Back to home', value: true, cls: 'primary' }] }).then(showHome);
      return;
    }
    S.drillI++; runDrill();
  }

  // =====================================================================================
  // DEBUG / TEST HOOKS (not shown in the UI)
  // =====================================================================================
  let autoBusy = false;
  async function autoStep() {
    if (!S.auto || autoBusy) return;
    const tok = S.epoch;
    try {
      autoBusy = true;
      if (S.phase === 'h-pre') {
        let dbl = false;
        if (S.autoCube && BG.canDouble(S.game, 0)) dbl = await aiCall('shouldDouble', [cloneGame(), 0, 'advanced'], 6000);
        autoBusy = false;
        if (!alive(tok) || S.phase !== 'h-pre' || !S.auto) return;
        if (dbl) humanDouble(true); else humanRoll();
      } else if (S.phase === 'h-move' && !S.prefix.length) {
        const t = await aiCall('chooseTurn', [BG.clone(S.startPos), 0, S.game.dice.slice(), S.autoLevel || 'intermediate', cloneGame()], 10000);
        if (!alive(tok) || S.phase !== 'h-move' || !S.auto) return;
        const ms = (t && legalEquivalent(0, t.moves)) || BG.legalTurns(S.startPos, 0, S.game.dice)[0].moves;
        for (const m of ms) { S.prefix.push(m); await Board.move(0, m); if (!alive(tok)) return; }
        refreshMarks(); autoBusy = false;
        await sleep(120); if (!alive(tok)) return;
        humanConfirm();
      }
    } finally { autoBusy = false; }
  }
  const PRESETS = {
    bearoff: () => ({ pos: mk({ 0: 2, 1: 2, 2: 1 }, { 23: 2, 22: 2, 21: 1 }, [0, 0], [10, 10]), turn: 0 }),
    gammon: () => ({ pos: mk({ 0: 2 }, { 12: 5, 16: 5, 18: 5 }, [0, 0], [13, 0]), turn: 0 }),
    backgammon: () => ({ pos: mk({ 0: 1, 1: 1 }, { 4: 2, 18: 13 }, [0, 0], [13, 0]), turn: 0 }),
    losegammon: () => ({ pos: mk({ 12: 5, 7: 5, 5: 5 }, { 23: 2 }, [0, 0], [0, 13]), turn: 1 }),
    bar: () => ({ pos: mk({ 5: 5, 7: 3, 12: 5 }, { 18: 2, 19: 2, 21: 2, 23: 2, 12: 0, 11: 7 }, [2, 0], [0, 0]), turn: 0 }),
    pass: () => ({ pos: mk({ 5: 5, 4: 5, 3: 4 }, { 18: 2, 19: 2, 20: 2, 21: 2, 22: 2, 23: 2, 11: 3 }, [1, 0], [0, 0]), turn: 0 }),
    cube: () => ({ pos: mk({ 4: 5, 5: 5, 7: 5 }, { 17: 3, 18: 6, 19: 6 }, [0, 0], [0, 0]), turn: 1 }),
    mycube: () => ({ pos: mk({ 3: 5, 4: 5, 5: 5 }, { 15: 5, 16: 5, 17: 5 }, [0, 0], [0, 0]), turn: 0 }),
    showcase: () => ({ pos: mk({ 5: 7, 7: 3, 12: 2 }, { 18: 6, 16: 2, 20: 1, 11: 2 }, [1, 1], [2, 3]), turn: 0 }),
    stack: () => ({ pos: mk({ 5: 9, 12: 6 }, { 18: 8, 11: 7 }, [0, 0], [0, 0]), turn: 0 }),
    hit: () => ({ pos: mk({ 5: 4, 7: 3, 12: 5, 23: 2, 9: 1 }, { 0: 2, 11: 4, 16: 3, 18: 4, 6: 1, 4: 1 }, [0, 0], [0, 0]), turn: 0 }),
  };
  function mk(a, b, bar, off) {
    const pts = new Array(24).fill(0);
    Object.keys(a).forEach(k => { pts[+k] = a[k]; }); Object.keys(b).forEach(k => { if (b[k]) pts[+k] = -b[k]; });
    return { pts, bar, off };
  }
  function debugSet(pos, o) {
    o = o || {};
    if (typeof pos === 'string') { const p = PRESETS[pos](); o = Object.assign({ turn: p.turn }, o); pos = p.pos; }
    const keepAuto = S.auto;
    if (!S.game || S.drill || o.fresh || S.phase === 'home' || S.phase === 'over') {
      S.sess = { mode: o.matchLen ? 'match' : (o.mode || 'single'), level: o.level || S.settings.level, games: 0 };
      S.game = BG.newGame({ matchLen: o.matchLen || 0, score: o.score, crawford: o.crawford, jacoby: o.jacoby });
      S.drill = null;
      S.rec = { id: 'dbg' + Date.now().toString(36), startedAt: Date.now(), endedAt: null, level: S.sess.level, matchLen: S.game.matchLen, scoreBefore: S.game.score.slice(), scoreAfter: null,
        crawford: !!S.game.crawford, firstPlayer: o.turn || 0, turns: [], result: null, matchOver: false, matchWinner: -1, jacoby: !!S.game.jacoby, mode: S.sess.mode, debug: true };
      rebuildLog();
    }
    const tok = ++S.epoch, g = S.game;
    S.auto = keepAuto;
    g.pos = BG.clone(pos); if (o.cube) g.cube = o.cube; if (o.cubeOwner != null) g.cubeOwner = o.cubeOwner;
    if (o.score) g.score = o.score.slice();
    enterTable(); Board.clearDice(); Board.setPosition(g.pos, false); cubeView(true);
    S.prefix = []; S.startPos = null; S.meta = {};
    const turn = o.turn == null ? 0 : o.turn;
    if (o.dice) { g.turn = turn; g.dice = o.dice.slice(); S.meta = { couldDouble: false }; Board.rollDice(turn, g.dice, false); afterRoll(tok); }
    else beginTurn(turn);
    return true;
  }

  // =====================================================================================
  // INIT
  // =====================================================================================
  applySettings();
  (function init() {
    const pend = LS.get('pending', null);
    if (pend && pend.result && pend.id) {   // a finished game whose analysis never completed: make sure it counts
      let known = false;
      try { const st = store(); known = !!(st && st.getGame && st.getGame(pend.id)); } catch (e) { known = false; }
      if (!known) persistFinished(pend, null); else LS.del('pending');
    }
    useTheme((S.settings.boardDesign !== 'rotate' && themeById(S.settings.boardDesign) && S.settings.boardDesign) || storedThemeId() || THEMES[0].id, false);
    Board.setPosition(BG.newPosition(), false); Board.setCube(1, -1, { snap: true });
    setTimeout(() => { ai(); setTimeout(aiBG, 1200); }, 60);   // spin the AI workers up while the home screen is showing
    S.game = null;
    showHome();
  })();
  window.addEventListener('pagehide', () => { if (S.game && !S.drill && S.rec && !S.rec.result && S.phase !== 'home' && S.phase !== 'over') save(S.phase === 'cube-offer' ? { pendingDouble: 1 } : undefined); });

  window.BGUI = {
    startDrill, showHome, newMatch, resumeGame, hint, undo, openMenu,
    debug: {
      state: () => ({ phase: S.phase, game: S.game ? cloneGame() : null, prefix: S.prefix.slice(), sess: S.sess, turns: S.rec ? S.rec.turns.length : 0, record: S.rec, auto: S.auto, epoch: S.epoch, streak: S.streak, sheet: !!sheetCur, modals: modals.length }),
      /** setPosition(pos | presetName, { turn, dice, cube, cubeOwner, score, matchLen, crawford, fresh }) */
      setPosition: debugSet, presets: Object.keys(PRESETS),
      /** autoplay(true|false, { speed:'turbo'|'fast'|'normal'|'instant', level, cube:true, loop:true }) — the human side plays itself */
      autoplay(on, o) {
        o = o || {};
        S.auto = on !== false; S.autoLoop = !!o.loop; S.autoCube = o.cube !== false; S.autoLevel = o.level || 'intermediate';
        S.speedOverride = S.auto ? (o.speed || 'turbo') : null; applySettings();
        if (S.auto) { if (sheetCur) closeSheet(sheetCur.el.querySelector('.btn') ? undefined : null); autoStep(); }
        return S.auto;
      },
      speed(s) { S.speedOverride = s || null; applySettings(); },
      design(id) { useTheme(id, false); },
      /** theme() → current design id; theme(id | index) → switch design now (no rotation bookkeeping) */
      theme(name) { if (name != null) { const t = typeof name === 'number' ? THEMES[name] : themeById(name); if (!t) return null; useTheme(t.id, false); } return Board.theme.id; },
      themes: THEMES.map(t => t.id),
      board: Board, S, ai, aiBG,
    },
  };
})();
