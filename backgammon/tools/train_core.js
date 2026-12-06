/* Shared core for the BGNet trainer: fast typed-array move generator, input encoding, net math.
 *
 * Mover-relative representation: a side is an Int8Array(26):
 *   [0] = borne off, [1..24] = checkers on own point number 1..24 (moving 24 -> 1), [25] = bar.
 * My point i is the opponent's point 25-i.
 * Net outputs (side on roll): [win, win gammon+, win bg, lose gammon+, lose bg].
 */
'use strict';

const NIN = 199, NOUT = 5, MAXC = 8192;

function netSize(H) { return NIN * H + H + NOUT * H + NOUT; }
function makeNet(w, base, H) {
  return { H, w, o1: base, ob1: base + NIN * H, oW2: base + NIN * H + H, oB2: base + NIN * H + H + NOUT * H };
}

function encode(on, ot, x) {
  x.fill(0);
  let pa = 0, pb = 0;
  for (let i = 1; i <= 24; i++) {
    let n = on[i];
    if (n) {
      const k = (i - 1) * 4; x[k] = 1;
      if (n > 1) { x[k + 1] = 1; if (n > 2) { x[k + 2] = 1; if (n > 3) x[k + 3] = (n - 3) * 0.5; } }
      pa += n * i;
    }
    n = ot[i];
    if (n) {
      const k = 96 + (i - 1) * 4; x[k] = 1;
      if (n > 1) { x[k + 1] = 1; if (n > 2) { x[k + 2] = 1; if (n > 3) x[k + 3] = (n - 3) * 0.5; } }
      pb += n * i;
    }
  }
  x[192] = on[25] * 0.5; x[193] = ot[25] * 0.5;
  x[194] = on[0] / 15; x[195] = ot[0] / 15;
  pa += on[25] * 25; pb += ot[25] * 25;
  x[196] = pa / 167; x[197] = pb / 167;
  let d = (pb - pa) / 30; if (d > 1.5) d = 1.5; else if (d < -1.5) d = -1.5;
  x[198] = d;
}

function isRace(a, b) {
  if (a[25] || b[25]) return false;
  let am = 0, bm = 0;
  for (let i = 24; i >= 1; i--) if (a[i]) { am = i; break; }
  for (let i = 24; i >= 1; i--) if (b[i]) { bm = i; break; }
  return am + bm < 25;
}

function fullHidden(net, x, sums) {
  const H = net.H, w = net.w, o1 = net.o1, ob1 = net.ob1;
  for (let j = 0; j < H; j++) sums[j] = w[ob1 + j];
  for (let i = 0; i < NIN; i++) {
    const v = x[i];
    if (v !== 0) {
      const o = o1 + i * H;
      if (v === 1) for (let j = 0; j < H; j++) sums[j] += w[o + j];
      else for (let j = 0; j < H; j++) sums[j] += v * w[o + j];
    }
  }
}
function diffHidden(net, xb, sb, xc, sums) {
  const H = net.H, w = net.w, o1 = net.o1;
  for (let j = 0; j < H; j++) sums[j] = sb[j];
  for (let i = 0; i < NIN; i++) {
    const v = xc[i] - xb[i];
    if (v !== 0) {
      const o = o1 + i * H;
      for (let j = 0; j < H; j++) sums[j] += v * w[o + j];
    }
  }
}
function outputs(net, sums, h, y) {
  const H = net.H, w = net.w, oW2 = net.oW2, oB2 = net.oB2;
  for (let j = 0; j < H; j++) h[j] = 1 / (1 + Math.exp(-sums[j]));
  for (let k = 0; k < NOUT; k++) {
    let s = w[oB2 + k];
    const o = oW2 + k * H;
    for (let j = 0; j < H; j++) s += w[o + j] * h[j];
    y[k] = 1 / (1 + Math.exp(-s));
  }
}
const equityOf = y => 2 * y[0] - 1 + y[1] + y[2] - y[3] - y[4];

/** one SGD step toward target t for input x. ce: cross-entropy output gradient instead of MSE. */
function trainStep(net, x, t, alpha, ce, S) {
  const H = net.H, w = net.w, o1 = net.o1, ob1 = net.ob1, oW2 = net.oW2, oB2 = net.oB2;
  const sums = S.sums, h = S.h, y = S.y, dh = S.dh, dk = S.dk;
  fullHidden(net, x, sums);
  outputs(net, sums, h, y);
  for (let k = 0; k < NOUT; k++) dk[k] = ce ? (t[k] - y[k]) : (t[k] - y[k]) * y[k] * (1 - y[k]);
  for (let j = 0; j < H; j++) {
    let s = 0;
    for (let k = 0; k < NOUT; k++) s += dk[k] * w[oW2 + k * H + j];
    dh[j] = alpha * s * h[j] * (1 - h[j]);
  }
  for (let k = 0; k < NOUT; k++) {
    const a = alpha * dk[k], o = oW2 + k * H;
    for (let j = 0; j < H; j++) w[o + j] += a * h[j];
    w[oB2 + k] += a;
  }
  for (let j = 0; j < H; j++) w[ob1 + j] += dh[j];
  for (let i = 0; i < NIN; i++) {
    const v = x[i];
    if (v !== 0) {
      const o = o1 + i * H;
      if (v === 1) for (let j = 0; j < H; j++) w[o + j] += dh[j];
      else for (let j = 0; j < H; j++) w[o + j] += v * dh[j];
    }
  }
}
function makeScratch(H) {
  return { sums: new Float64Array(H), h: new Float64Array(H), y: new Float64Array(NOUT), dh: new Float64Array(H), dk: new Float64Array(NOUT) };
}

/** Move generator. gen(m, o, d1, d2) fills pool with distinct resulting positions
 *  (26 bytes mover + 26 bytes opponent each) and returns the count (0 = forced pass). */
function createMoveGen() {
  const pool = new Int8Array(MAXC * 52);
  const wm = new Int8Array(26), wo = new Int8Array(26);
  const TAB = 16384, tab = new Int32Array(TAB), stamp = new Int32Array(TAB);
  let gen = 0, nC = 0, best = 0, bestDie = 0, outside = 0;

  function reset() { nC = 0; gen++; }
  function record(n, die) {
    if (n < best) return;
    if (n > best) { best = n; bestDie = die; reset(); }
    else if (n === 1) {
      if (die < bestDie) return;
      if (die > bestDie) { bestDie = die; reset(); }
    }
    let hsh = 0;
    for (let i = 0; i < 26; i++) hsh = (Math.imul(hsh, 31) + wm[i]) | 0;
    hsh = (Math.imul(hsh, 31) + wo[25]) | 0;
    hsh = (hsh ^ (hsh >>> 15)) & (TAB - 1);
    for (;;) {
      if (stamp[hsh] !== gen) break;
      const c = tab[hsh] * 52;
      let same = true;
      for (let i = 0; i < 26; i++) if (pool[c + i] !== wm[i]) { same = false; break; }
      if (same && pool[c + 51] !== wo[25]) same = false; // same mover side but a different number of hits
      if (same) for (let i = 1; i < 25; i++) if (pool[c + 26 + i] !== wo[i]) { same = false; break; }
      if (same) return;
      hsh = (hsh + 1) & (TAB - 1);
    }
    if (nC >= MAXC) return;
    stamp[hsh] = gen; tab[hsh] = nC;
    const c = nC * 52;
    for (let i = 0; i < 26; i++) { pool[c + i] = wm[i]; pool[c + 26 + i] = wo[i]; }
    nC++;
  }
  // returns -1 illegal, 0 moved, 1 moved with hit
  function tryMove(s, d) {
    const t = s - d;
    if (t > 0) {
      const oc = wo[25 - t];
      if (oc >= 2) return -1;
      wm[s]--; wm[t]++;
      if (s > 6 && t <= 6) outside--;
      if (oc === 1) { wo[25 - t] = 0; wo[25]++; return 1; }
      return 0;
    }
    if (outside > 0) return -1;
    if (t < 0) { for (let j = s + 1; j <= 6; j++) if (wm[j] > 0) return -1; }
    wm[s]--; wm[0]++;
    return 0;
  }
  function undo(s, d, code) {
    const t = s - d;
    if (t > 0) {
      wm[s]++; wm[t]--;
      if (s > 6 && t <= 6) outside++;
      if (code === 1) { wo[25 - t] = 1; wo[25]--; }
    } else { wm[s]++; wm[0]--; }
  }
  function seq(dA, dB) {
    const hi = wm[25] > 0 ? 25 : 24, lo = wm[25] > 0 ? 25 : 1;
    for (let s = hi; s >= lo; s--) {
      if (wm[s] <= 0) continue;
      const c = tryMove(s, dA);
      if (c < 0) continue;
      let any = false;
      const hi2 = wm[25] > 0 ? 25 : 24, lo2 = wm[25] > 0 ? 25 : 1;
      for (let s2 = hi2; s2 >= lo2; s2--) {
        if (wm[s2] <= 0) continue;
        const c2 = tryMove(s2, dB);
        if (c2 < 0) continue;
        any = true;
        record(2, 0);
        undo(s2, dB, c2);
      }
      if (!any) record(1, dA);
      undo(s, dA, c);
    }
  }
  function dbl(d, depth, maxS) {
    let any = false;
    if (depth < 4) {
      const hi = wm[25] > 0 ? 25 : maxS, lo = wm[25] > 0 ? 25 : 1;
      for (let s = hi; s >= lo; s--) {
        if (wm[s] <= 0) continue;
        const c = tryMove(s, d);
        if (c < 0) continue;
        any = true;
        dbl(d, depth + 1, s);
        undo(s, d, c);
      }
    }
    if (!any && depth > 0) record(depth, d);
  }
  function generate(m, o, d1, d2) {
    outside = 0;
    for (let i = 0; i < 26; i++) { wm[i] = m[i]; wo[i] = o[i]; if (i > 6) outside += m[i]; }
    best = 0; bestDie = 0; reset();
    if (d1 === d2) dbl(d1, 0, 25);
    else { seq(d1, d2); seq(d2, d1); }
    return nC;
  }
  return { pool, generate };
}

function rng(seed) {
  let s = (seed | 0) || 0x9e3779b9;
  return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

function startSide(a) { a.fill(0); a[24] = 2; a[13] = 5; a[8] = 3; a[6] = 5; }

/** engine POS -> (on, ot) arrays for player p on roll */
function fromPos(pos, p, on, ot) {
  on.fill(0); ot.fill(0);
  for (let i = 0; i < 24; i++) {
    const v = pos.pts[i];
    if (v === 0) continue;
    if (p === 0) { if (v > 0) on[i + 1] = v; else ot[24 - i] = -v; }
    else { if (v < 0) on[24 - i] = -v; else ot[i + 1] = v; }
  }
  on[25] = pos.bar[p]; ot[25] = pos.bar[1 - p];
  on[0] = pos.off[p]; ot[0] = pos.off[1 - p];
}
function toPos(on, ot, p) {
  const pts = new Array(24).fill(0);
  for (let i = 1; i <= 24; i++) {
    if (p === 0) { if (on[i]) pts[i - 1] = on[i]; if (ot[i]) pts[24 - i] = -ot[i]; }
    else { if (on[i]) pts[24 - i] = -on[i]; if (ot[i]) pts[i - 1] = ot[i]; }
  }
  const bar = [0, 0], off = [0, 0];
  bar[p] = on[25]; bar[1 - p] = ot[25]; off[p] = on[0]; off[1 - p] = ot[0];
  return { pts, bar, off };
}

/** result multiplier when winner has 15 off, loser = side array l (in own numbering) */
function lossMult(l) {
  if (l[0] > 0) return 1;
  if (l[25] > 0) return 3;
  for (let i = 19; i <= 24; i++) if (l[i] > 0) return 3;
  return 2;
}

/** A player = { nets: {c, r} | null (random) }. Evaluator bundle with scratch for 1-ply choice. */
function createPlayer(w, Hc, Hr) {
  const netC = makeNet(w, 0, Hc), netR = makeNet(w, netSize(Hc), Hr);
  const Hm = Math.max(Hc, Hr);
  const xb = new Float64Array(NIN), xc = new Float64Array(NIN);
  const sbC = new Float64Array(Hc), sbR = new Float64Array(Hr);
  const sums = new Float64Array(Hm), h = new Float64Array(Hm), y = new Float64Array(NOUT);
  const yBest = new Float64Array(NOUT);
  /** choose among n candidates in pool (mover-perspective layout); base = (o, m) i.e. opp on roll, unchanged.
   *  Returns index; fills yBest (opp-on-roll outputs of chosen) and this.raceBest. */
  const P = { netC, netR, yBest, xBest: new Float64Array(NIN), raceBest: false, homeBest: false, bo: null, w, Hc, Hr };
  const hiPt = a => { if (a[25]) return 25; for (let i = 24; i >= 1; i--) if (a[i]) return i; return 0; };
  P.choose = function (pool, n, m, o) {
    encode(o, m, xb);
    fullHidden(netC, xb, sbC);
    let rBase = false;
    let bi = -1, be = Infinity;
    for (let c = 0; c < n; c++) {
      const off = c * 52;
      const cm = pool.subarray(off, off + 26), co = pool.subarray(off + 26, off + 52);
      const ha = hiPt(co), hb = hiPt(cm);
      const race = ha < 25 && hb < 25 && ha + hb < 25;
      const home = race && P.bo !== null && ha <= 6 && hb <= 6;
      if (home) P.bo(co, cm, y);
      else {
        encode(co, cm, xc);
        let net;
        if (race) { if (!rBase) { fullHidden(netR, xb, sbR); rBase = true; } net = netR; diffHidden(net, xb, sbR, xc, sums); }
        else { net = netC; diffHidden(net, xb, sbC, xc, sums); }
        outputs(net, sums, h, y);
      }
      const e = equityOf(y);
      if (e < be) { be = e; bi = c; for (let k = 0; k < NOUT; k++) yBest[k] = y[k]; P.raceBest = race; P.homeBest = home; if (!home) P.xBest.set(xc); }
    }
    return bi;
  };
  P.evalOnRoll = function (on, ot, yOut) {
    if (P.bo !== null && hiPt(on) <= 6 && hiPt(ot) <= 6) { P.bo(on, ot, yOut); return equityOf(yOut); }
    encode(on, ot, xc);
    const net = isRace(on, ot) ? netR : netC;
    fullHidden(net, xc, sums); outputs(net, sums, h, yOut);
    return equityOf(yOut);
  };
  return P;
}

module.exports = { NIN, NOUT, MAXC, netSize, makeNet, encode, isRace, fullHidden, diffHidden, outputs, equityOf,
  trainStep, makeScratch, createMoveGen, rng, startSide, fromPos, toPos, lossMult, createPlayer };
