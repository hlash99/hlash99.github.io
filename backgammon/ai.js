/* Backgammon AI — evaluator, search, difficulty levels, doubling cube. Global BGAI (UMD, Node-loadable).
 *
 * Evaluator stack ("best evaluator"):
 *   game over            → exact (BG.result, incl. gammon / backgammon)
 *   both sides bearing off, no contact → one-sided bear-off database (built lazily, near exact)
 *   otherwise            → BGNet.evaluate when a net is plugged in, else the heuristic below
 * The heuristic is a feature-based evaluator: pure races use an adjusted pip count (Keith) pushed
 * through Kleinman's formula; contact positions use a logistic model over hand-written features
 * (points, primes/blocks, anchors, blot exposure measured in real shot counts, bar, stacking,
 * men back, pips), blended by game phase and by who leads the race, plus separate gammon and
 * backgammon models that know how many rolls each side needs to finish / to get to safety.
 *
 * Plies: 1-ply = static evaluation of the position after each legal play; 2-ply = additionally
 * average over the opponent's 21 rolls with his best 1-ply reply; 3-ply = one more turn of the
 * mover (his 21 rolls, best play among the heuristic's top few). Expert and rankTurns search the
 * leading candidates 2-ply and, when they are close, the top three 3-ply.
 *
 * Levels: advanced / expert play the best evaluator without deliberate errors; beginner / casual /
 * intermediate see the true value of each play through level-scaled noise and structured blind
 * spots (shots barely registered, hits overlooked), but play technical positions almost cleanly.
 *
 * Cube: money decisions use a cubeful lookahead (cube model 'v2': each cube action = average over
 * the 21 rolls of the Janowski cubeful equity after the best play, exact at finished games),
 * match decisions a match-equity-table model. BGAI.config.cubeModel = 'v1' restores the old
 * root-formula model for benchmarking.
 *
 * rolloutBatch: cubeless truncated rollouts with common random numbers and a stratified first roll.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const BG = require('./engine.js');
    let net = null;
    if (!(typeof process !== 'undefined' && process.env && process.env.BGAI_NO_NET)) {
      // wildbg nets (wnet.js) are the strongest evaluator; the home-trained TD net (net.js) is the fallback.
      // BGAI_NET=td forces the TD net (benchmarks).
      if (process.env.BGAI_NET !== 'td') { try { net = require('./wnet.js'); } catch (e) { net = null; } }
      if (!net) { try { net = require('./net.js'); } catch (e) { net = null; } }
    }
    module.exports = factory(BG, net, null);
  } else {
    let src = null;
    try { if (typeof document !== 'undefined' && document.currentScript) src = document.currentScript.src || null; } catch (e) { src = null; }
    root.BGAI = factory(root.BG, root.BGWild || root.BGNet || null, src);
  }
})(typeof self !== 'undefined' ? self : this, function (BG, initialNet, scriptUrl) {
  'use strict';

  const LEVELS = [
    { id: 'beginner', name: 'Beginner', blurb: 'Plays loosely: leaves blots, overlooks hits, doubles late and takes too much.' },
    { id: 'casual', name: 'Casual', blurb: 'Knows the basics but is careless about shots and slow with the cube.' },
    { id: 'intermediate', name: 'Intermediate', blurb: 'Solid club player with the occasional positional slip.' },
    { id: 'advanced', name: 'Advanced', blurb: 'Plays its best evaluation of every roll, no deliberate errors.' },
    { id: 'expert', name: 'Expert', blurb: 'Looks ahead through all of your replies and handles the cube precisely.' },
  ];
  const LEVEL = {
    beginner:     { best: false, plies: 1, sigma: 0.21, blind: 0.35, missHit: 0.25, cap: 0.42, cubeSigma: 0.09, cubeStyle: 'naive', cubePlies: 0 },
    casual:       { best: false, plies: 1, sigma: 0.125, blind: 0.22, missHit: 0.12, cap: 0.28, cubeSigma: 0.05, cubeStyle: 'loose', cubePlies: 0 },
    intermediate: { best: false, plies: 1, sigma: 0.065, blind: 0.08, missHit: 0.04, cap: 0.14, cubeSigma: 0.025, cubeStyle: 'model', cubePlies: 0 },
    advanced:     { best: true, plies: 1, sigma: 0, cubeSigma: 0, cubeStyle: 'model', cubePlies: 0 },
    expert:       { best: true, plies: 2, sigma: 0, cubeSigma: 0, cubeStyle: 'model', cubePlies: 1 },
  };
  const config = { weakBase: 'best', expert3: { max: 3, window: 0.08, prune: 4, mode: '3' }, cubeModel: 'v2', cubeBlend: 0.5, cubeRaceNudge: true, cubeGamePlies: 1, cubePrune: 4, cubeXContact: 0.68, cubeXRace: [0.55, 0.00125, 0.6, 0.7], bearoffDB: true, expertBudgetMs: 900, expertMaxDeep: 6, expertWindow: 0.16 };

  let rnd = Math.random;
  function gauss() {
    let u = 0, v = 0;
    while (u === 0) u = rnd();
    v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  const now = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const sig = z => 1 / (1 + Math.exp(-z));
  function erf(x) {
    const s = x < 0 ? -1 : 1; x = Math.abs(x);
    const t = 1 / (1 + 0.3275911 * x);
    const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return s * y;
  }
  const phi = x => 0.5 * (1 + erf(x / Math.SQRT2));

  // The 21 distinct rolls with their weight out of 36.
  const ROLLS = [];
  for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ROLLS.push({ dice: [b, a], w: a === b ? 1 : 2 });

  // =====================================================================================
  // Fast after-state generator: every distinct position reachable with a roll, as
  // [{ pos, key }] (no move lists). Same rules as BG.legalTurns (verified against it in
  // tools/test_ai.js) but several times faster — the search's inner nodes only need positions.
  // =====================================================================================
  const gPts = new Array(24).fill(0), gBar = [0, 0], gOff = [0, 0];
  let gP = 0, gS = 1, gBest = 0, gOut = null, gSeen = null, gHiOnly = 0;
  function gLeaf(used, firstDie) {
    if (used < gBest) return;
    const k = gPts.join(',') + '|' + gBar[0] + ',' + gBar[1] + '|' + gOff[0] + ',' + gOff[1];
    if (used > gBest) { gBest = used; gOut.length = 0; gSeen.clear(); }
    if (gSeen.has(k)) { if (used === 1 && firstDie > gSeen.get(k).d) gSeen.get(k).d = firstDie; return; }
    const o = { pos: { pts: gPts.slice(), bar: [gBar[0], gBar[1]], off: [gOff[0], gOff[1]] }, key: k, d: firstDie };
    gSeen.set(k, o); gOut.push(o);
  }
  /** play dice[k..] ; lim = highest source (in travel order) allowed, used for doubles to skip permutations */
  function gRec(dice, k, used, lim, firstDie) {
    if (k === dice.length) { gLeaf(used, firstDie); return; }
    const d = dice[k], p = gP, s = gS;
    let moved = false;
    if (gBar[p] > 0) {
      const t = p === 0 ? 24 - d : d - 1, v = gPts[t] * s;
      if (v >= -1) {
        moved = true;
        gBar[p]--;
        if (v === -1) { gPts[t] = s; gBar[1 - p]++; } else gPts[t] += s;
        gRec(dice, k + 1, used + 1, lim, firstDie || d);
        if (v === -1) { gPts[t] = -s; gBar[1 - p]--; } else gPts[t] -= s;
        gBar[p]++;
      }
    } else {
      // rearmost own checker decides whether bearing off is allowed
      let rear = -1;
      if (p === 0) { for (let i = 23; i >= 0; i--) if (gPts[i] > 0) { rear = i; break; } }
      else { for (let i = 0; i < 24; i++) if (gPts[i] < 0) { rear = i; break; } }
      const home = rear >= 0 && (p === 0 ? rear <= 5 : rear >= 18);
      // iterate sources from the rear forward (travel order), starting at lim
      for (let n = lim; n >= 0; n--) {
        const i = p === 0 ? n : 23 - n;           // n = distance index: 23 = farthest from home for either side
        if (gPts[i] * s <= 0) continue;
        const t = p === 0 ? i - d : i + d;
        if (t >= 0 && t <= 23) {
          const v = gPts[t] * s;
          if (v < -1) continue;
          moved = true;
          gPts[i] -= s;
          if (v === -1) { gPts[t] = s; gBar[1 - p]++; } else gPts[t] += s;
          gRec(dice, k + 1, used + 1, dice.length === 4 ? n : 23, firstDie || d);
          if (v === -1) { gPts[t] = -s; gBar[1 - p]--; } else gPts[t] -= s;
          gPts[i] += s;
        } else if (home) {
          const dist = n + 1;                      // pips needed to bear off
          if (d === dist || (d > dist && i === rear)) {
            moved = true;
            gPts[i] -= s; gOff[p]++;
            gRec(dice, k + 1, used + 1, dice.length === 4 ? n : 23, firstDie || d);
            gOff[p]--; gPts[i] += s;
          }
        }
      }
    }
    if (!moved) gLeaf(used, firstDie);
  }
  function afterStates(pos, p, dice) {
    for (let i = 0; i < 24; i++) gPts[i] = pos.pts[i];
    gBar[0] = pos.bar[0]; gBar[1] = pos.bar[1]; gOff[0] = pos.off[0]; gOff[1] = pos.off[1];
    gP = p; gS = p === 0 ? 1 : -1; gBest = 0; gOut = []; gSeen = new Map(); gHiOnly = 0;
    const a = dice[0], b = dice[1];
    if (a === b) gRec([a, a, a, a], 0, 0, 23, 0);
    else { gRec([a, b], 0, 0, 23, 0); gRec([b, a], 0, 0, 23, 0); }
    if (gBest === 0) return [];
    if (gBest === 1 && a !== b) {                  // only one die playable: the higher one if possible
      const hi = Math.max(a, b);
      if (gOut.some(o => o.d === hi)) return gOut.filter(o => o.d === hi);
    }
    return gOut;
  }

  // =====================================================================================
  // Boards: A = side on roll, B = the other side; each in its OWN point numbering
  // (index 1..24 = point number, 25 = bar, 0 = borne off). B's point j is A's point 25-j.
  // =====================================================================================
  const A = new Int8Array(26), B = new Int8Array(26);
  function fillBoards(pos, onRoll) {
    A.fill(0); B.fill(0);
    const pts = pos.pts;
    if (onRoll === 0) {
      for (let i = 0; i < 24; i++) { const v = pts[i]; if (v > 0) A[i + 1] = v; else if (v < 0) B[24 - i] = -v; }
    } else {
      for (let i = 0; i < 24; i++) { const v = pts[i]; if (v < 0) A[24 - i] = -v; else if (v > 0) B[i + 1] = v; }
    }
    A[25] = pos.bar[onRoll]; A[0] = pos.off[onRoll];
    B[25] = pos.bar[1 - onRoll]; B[0] = pos.off[1 - onRoll];
  }
  function rearmost(s) { for (let p = 25; p >= 1; p--) if (s[p]) return p; return 0; }
  function pipOf(s) { let n = 0; for (let p = 1; p <= 25; p++) n += s[p] * p; return n; }

  // =====================================================================================
  // One-sided bear-off database (lazy, memoised). Position = counts on points 1..6 packed
  // 4 bits each. dist[n] = P(all checkers off in exactly n rolls) playing to minimise the
  // expected number of rolls.
  // =====================================================================================
  const BO_N = 24;
  const boIdx = new Map();
  const boDist = [], boMean = [];
  function boSingle(key, d, out) {
    let hi = 0;
    for (let i = 6; i >= 1; i--) if ((key >> (4 * (i - 1))) & 15) { hi = i; break; }
    if (!hi) { out.push(key); return; }
    for (let i = 1; i <= hi; i++) {
      if (!((key >> (4 * (i - 1))) & 15)) continue;
      const base = key - (1 << (4 * (i - 1)));
      if (i > d) out.push(base + (1 << (4 * (i - d - 1))));
      else if (i === d || i === hi) out.push(base);
    }
  }
  function boSuccessors(key, d1, d2) {
    let cur = [key];
    const steps = d1 === d2 ? [d1, d1, d1, d1] : null;
    if (steps) {
      for (let k = 0; k < 4; k++) {
        const nx = [];
        for (let j = 0; j < cur.length; j++) boSingle(cur[j], d1, nx);
        cur = nx.length > 1 ? Array.from(new Set(nx)) : nx;
      }
      return cur;
    }
    const out = [];
    const t1 = []; boSingle(key, d1, t1);
    for (let j = 0; j < t1.length; j++) boSingle(t1[j], d2, out);
    const t2 = []; boSingle(key, d2, t2);
    for (let j = 0; j < t2.length; j++) boSingle(t2[j], d1, out);
    return out;
  }
  function boGet(key) {
    let idx = boIdx.get(key);
    if (idx !== undefined) return idx;
    const acc = new Float64Array(BO_N);
    if (key === 0) acc[0] = 1;
    else {
      for (let d1 = 1; d1 <= 6; d1++) for (let d2 = d1; d2 <= 6; d2++) {
        const succ = boSuccessors(key, d1, d2);
        let best = -1, bm = Infinity;
        for (let j = 0; j < succ.length; j++) {
          const si = boGet(succ[j]);
          if (boMean[si] < bm) { bm = boMean[si]; best = si; }
        }
        const dd = boDist[best], w = (d1 === d2 ? 1 : 2) / 36;
        for (let n = 0; n < dd.length && n + 1 < BO_N; n++) acc[n + 1] += w * dd[n];
      }
    }
    let len = BO_N, mean = 0, tot = 0;
    while (len > 1 && acc[len - 1] < 1e-12) len--;
    const dist = new Float32Array(len);
    for (let n = 0; n < len; n++) tot += acc[n];
    for (let n = 0; n < len; n++) { dist[n] = acc[n] / tot; mean += n * dist[n]; }
    idx = boDist.length;
    boDist.push(dist); boMean.push(mean); boIdx.set(key, idx);
    return idx;
  }
  function boKey(s) { return s[1] | (s[2] << 4) | (s[3] << 8) | (s[4] << 12) | (s[5] << 16) | (s[6] << 20); }
  /** P(side a, on roll, bears off before side b) from the two one-sided distributions. */
  function boWin(da, db) {
    let p = 0, cdfB = 0;
    for (let n = 1; n < da.length; n++) {
      if (n - 1 < db.length && n - 1 >= 0) cdfB += db[n - 1];
      p += da[n] * (1 - cdfB);
    }
    return clamp(p, 0, 1);
  }
  /** chance that a side with every checker home fails to bear off a single checker with one roll */
  function failToBearOne(s) {
    let hi = 0;
    for (let i = 6; i >= 1; i--) if (s[i]) { hi = i; break; }
    let fail = 0;
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      let ok = s[a] > 0 || s[b] > 0 || b >= hi;
      if (!ok) {
        if (a !== b) ok = a + b <= 6 && s[a + b] > 0 || a + b >= hi;
        else for (let k = 2; k <= 4 && !ok; k++) ok = (k * a <= 6 && s[k * a] > 0) || k * a >= hi;
      }
      if (!ok) fail += a === b ? 1 : 2;
    }
    return fail / 36;
  }

  // =====================================================================================
  // Race evaluation
  // =====================================================================================
  /** Keith count: pips plus penalties for wasteful distributions. */
  function keith(s) {
    let n = pipOf(s);
    if (s[1] > 1) n += 2 * (s[1] - 1);
    if (s[2] > 1) n += s[2] - 1;
    if (s[3] > 3) n += s[3] - 3;
    if (!s[4]) n++; if (!s[5]) n++; if (!s[6]) n++;
    return n;
  }
  function kleinman(x, y) { // x = on roll
    const D = y - x + 4, S = Math.max(1, x + y - 4);
    return 0.5 * (1 + erf(D / (2 * Math.sqrt(S))));
  }
  function raceGammon(w, l, wRear, lRear, wOnRoll) {
    if (l[0] > 0) return 0;
    let need = 0;
    for (let j = 7; j <= 25; j++) need += (j - 6) * l[j];
    if (need === 0) {
      if (wRear > 6) return 0;
      const da = boDist[boGet(boKey(w))], pf = failToBearOne(l);
      const a1 = da.length > 1 ? da[1] : 0, a2 = da.length > 2 ? da[2] : 0;
      return wOnRoll ? a1 + a2 * pf : a1 * pf;
    }
    const tw = wRear <= 6 ? boMean[boGet(boKey(w))] : (keith(w) + 7) / 8.167;
    const tl = need / 8.167 + 1.1;
    const sd = 0.55 * Math.sqrt(tw + 0.6 * tl) + 0.05;
    return clamp(phi((tl - tw + (wOnRoll ? 0.5 : -0.5)) / sd), 0, 1);
  }
  /** P(winner w bears everything off while loser l still has a checker in w's home board) in a pure race */
  function raceBackgammon(w, l, wRear, wOnRoll) {
    if (l[0] > 0) return 0;
    let need = 0;
    for (let j = 19; j <= 25; j++) need += (j - 18) * l[j];
    if (!need) return 0;
    const tw = wRear <= 6 ? boMean[boGet(boKey(w))] : (keith(w) + 7) / 8.167;
    const tl = need / 8.167 + 0.5;
    const sd = 0.55 * Math.sqrt(tw + 0.6 * tl) + 0.05;
    return clamp(phi((tl - tw + (wOnRoll ? 0.5 : -0.5)) / sd), 0, 1);
  }
  function raceEval(aRear, bRear) {
    let pWin;
    if (aRear <= 6 && bRear <= 6 && config.bearoffDB) {
      pWin = boWin(boDist[boGet(boKey(A))], boDist[boGet(boKey(B))]);
    } else {
      pWin = clamp(kleinman(keith(A), keith(B)), 0.0005, 0.9995);
    }
    let gw = 0, gl = 0;
    if (B[0] === 0) gw = Math.min(pWin, raceGammon(A, B, aRear, bRear, true));
    if (A[0] === 0) gl = Math.min(1 - pWin, raceGammon(B, A, bRear, aRear, false));
    const bw = gw > 0 && bRear > 18 ? Math.min(gw, raceBackgammon(A, B, aRear, true)) : 0;
    const bl = gl > 0 && aRear > 18 ? Math.min(gl, raceBackgammon(B, A, bRear, false)) : 0;
    return { pWin, pGammonWin: gw, pGammonLoss: gl, pBgWin: bw, pBgLoss: bl, equity: 2 * pWin - 1 + gw - gl + bw - bl };
  }

  // =====================================================================================
  // Contact features. sideFeatures(s, o, F) describes side s (assets positive, liabilities
  // negative once weighted); the win logit is W · (F(me) − F(opp)) + bias + race term.
  // =====================================================================================
  const F_MADE = 0;            // 24: point p made (own numbering) → index p-1
  const F_BLOT_HOME = 24, F_BLOT_OUT = 25, F_BLOT_FAR = 26, F_BLOT_BACK = 27;
  const F_SHOTS = 28, F_SHOTLOSS = 29, F_SHOTS_BOARD = 30;
  const F_BLOCK = 31;          // 6: enemy checkers facing k = 1..6 of my points in the 6 ahead of them
  const F_BARBLOCK = 37;       // 7: enemy checkers on the bar against k = 0..6 home points
  const F_STACK = 44, F_DEEP = 45, F_BACK = 46, F_REAR = 47, F_BUILD = 48, F_OFF = 49, F_PIP = 50, F_HOME2 = 51, F_PRIME = 52;
  const F_BACK3 = 53, F_BACK5 = 54, F_BAR2 = 55;   // too many men back / on the bar (non-linear)
  const NS = 56;
  // weight layout per phase: NS symmetric weights on (mine − his), NS "race-lead" weights on
  // lead·(mine + his) (lets a feature count differently for the race leader and the trailer), bias, race term
  const W_BIAS = 2 * NS, W_RACE = 2 * NS + 1, NW = 2 * NS + 2;
  const NG = 18;
  // every weight exists twice: an early/middle-game copy and a late-contact copy, blended by phase
  // gammon / backgammon models: NG race-urgency features + both sides' full feature vectors
  const NGF = NG + 2 * NS, NWT = 2 * NW, NGT = 2 * NGF;
  const FA = new Float64Array(NS), FB = new Float64Array(NS), GA = new Float64Array(NG), GB = new Float64Array(NG);
  const X = new Float64Array(NWT), GXA = new Float64Array(NGT), GXB = new Float64Array(NGT);
  const blotList = new Int8Array(16), cum = new Int8Array(32);
  let shotCnt = 0, shotLoss = 0;

  /** Can the opponent (checkers o, moving up through s's point numbers) hit s's blot on r with roll a-b? */
  function hits(s, o, nb, r, a, b) {
    let q, k;
    if (nb === 0) {
      if (a !== b) {
        q = r - a; if (q >= 1 && o[25 - q]) return true;
        q = r - b; if (q >= 1 && o[25 - q]) return true;
        q = r - a - b; if (q >= 1 && o[25 - q] && (s[r - a] < 2 || s[r - b] < 2)) return true;
        return false;
      }
      for (k = 1, q = r - a; k <= 4 && q >= 1; k++, q -= a) { if (o[25 - q]) return true; if (s[q] >= 2) return false; }
      return false;
    }
    if (a !== b) {
      if (r === a || r === b) return true;
      if (nb >= 2) return false;
      if (s[a] < 2) { q = r - b; if (q >= 1 && (o[25 - q] || q === a)) return true; }
      if (s[b] < 2) { q = r - a; if (q >= 1 && (o[25 - q] || q === b)) return true; }
      return false;
    }
    if (s[a] >= 2) return false;
    if (r === a) return true;
    const m = 4 - nb;
    for (k = 1, q = r - a; k <= m && q >= 1; k++, q -= a) { if (o[25 - q] || q === a) return true; if (s[q] >= 2) return false; }
    return false;
  }
  /** Sets shotCnt (rolls of 36 that hit at least one blot of s) and shotLoss (those rolls weighted
   *  by the pips the most valuable hit blot loses, /24). */
  function shots(s, o) {
    let nBl = 0, lowO = 25;
    shotCnt = 0; shotLoss = 0;
    for (let r = 1; r <= 24; r++) if (s[r] === 1) blotList[nBl++] = r;
    if (!nBl) return;
    for (let q = 25; q >= 1; q--) if (o[q]) { lowO = 25 - q; break; }   // rearmost enemy checker, in s numbering (0 = bar)
    if (lowO >= blotList[nBl - 1]) return;
    const nb = o[25];
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      for (let i = 0; i < nBl; i++) {
        const r = blotList[i];
        if (r <= lowO) continue;
        if (hits(s, o, nb, r, a, b)) { const w = a === b ? 1 : 2; shotCnt += w; shotLoss += w * (25 - r) / 24; break; }
      }
    }
  }
  let lastPip = 0, lastHome = 0, lastNeedB = 0, lastRaceG = 0, lastRaceB = 0;
  const bgFlags = new Int8Array(2);
  function sideFeatures(s, o, F) {
    F.fill(0);
    let pip = 25 * s[25], home = 0, stack = 0, c;
    cum[0] = 0;
    for (let p = 1; p <= 24; p++) {
      c = s[p];
      cum[p] = cum[p - 1];
      if (!c) continue;
      pip += c * p;
      if (c >= 2) {
        F[F_MADE + p - 1] = 1; cum[p]++;
        if (p <= 6) home++;
        if (c > 3) stack += c - 3;
      } else F[p <= 6 ? F_BLOT_HOME : p <= 12 ? F_BLOT_OUT : p <= 18 ? F_BLOT_FAR : F_BLOT_BACK]++;
    }
    for (let p = 25; p < 32; p++) cum[p] = cum[24];
    let oHome = 0;
    for (let j = 1; j <= 6; j++) if (o[j] >= 2) oHome++;
    shots(s, o);
    F[F_SHOTS] = shotCnt / 36; F[F_SHOTLOSS] = shotLoss / 36; F[F_SHOTS_BOARD] = shotCnt / 36 * oHome / 6;
    for (let q = 1; q <= 18; q++) {
      const n = o[25 - q];
      if (!n) continue;
      const k = cum[q + 6] - cum[q];
      if (k) F[F_BLOCK + k - 1] += n;
    }
    if (o[25]) F[F_BARBLOCK + home] += o[25];
    F[F_STACK] = stack;
    F[F_DEEP] = s[1] + s[2];
    F[F_BACK] = s[19] + s[20] + s[21] + s[22] + s[23] + s[24] + s[25];
    if (F[F_BACK] > 2) F[F_BACK3] = F[F_BACK] - 2;
    if (F[F_BACK] > 4) F[F_BACK5] = F[F_BACK] - 4;
    if (s[25] > 1) F[F_BAR2] = s[25] - 1;
    F[F_REAR] = rearmost(s) / 25;
    F[F_BUILD] = (Math.min(s[7], 3) + Math.min(s[8], 3) + Math.min(s[9], 2) + Math.min(s[10], 2) + Math.min(s[11], 2)) / 5;
    F[F_OFF] = s[0] / 15;
    F[F_PIP] = pip / 100;
    F[F_HOME2] = home * home / 36;
    // longest prime among points 1..12 and the enemy checkers still behind it
    let bestLen = 0, bestStart = 0, run = 0;
    for (let p = 1; p <= 12; p++) {
      if (s[p] >= 2) { run++; if (run >= bestLen) { bestLen = run; bestStart = p - run + 1; } } else run = 0;
    }
    if (bestLen >= 4) {
      let trapped = 0;
      for (let q = 0; q < bestStart; q++) trapped += o[25 - q];
      F[F_PRIME] = (bestLen - 3) * Math.min(trapped, 3);
    }
    lastPip = pip; lastHome = home;
  }
  /** Features for P(s wins a gammon). */
  function gammonFeatures(s, o, Fs, Fo, pipS, pipO, homeS, roll, G) {
    let trap = 0;
    for (let k = 1; k <= 6; k++) trap += k / 6 * (Fs[F_BLOCK + k - 1] + Fs[F_BARBLOCK + k]);
    let need = 0, oHomeCk = 0;
    for (let j = 7; j <= 25; j++) need += (j - 6) * o[j];
    for (let j = 1; j <= 6; j++) oHomeCk += o[j];
    G[0] = 1; G[1] = trap; G[2] = o[25]; G[3] = need / 50; G[4] = homeS / 6; G[5] = pipS / 100;
    G[6] = Fo[F_BACK] / 5; G[7] = Fs[F_BACK] / 5; G[8] = (pipO - pipS) / 100; G[9] = Fs[F_SHOTS];
    G[10] = oHomeCk / 15; G[11] = s[0] / 15; G[12] = roll; G[13] = Fo[F_SHOTS];
    // race-style urgency: turns the winner needs to finish vs turns the loser needs to save the
    // gammon (all home + one off) / the backgammon (everything out of the winner's home board)
    let needB = 0;
    for (let j = 19; j <= 25; j++) needB += (j - 18) * o[j];
    // Estimated chance that the winner is done before the loser has saved the gammon / backgammon
    // by simply running: exact bear-off distribution when the winner is all home, normal approximation otherwise.
    let pg, pb = 0;
    let sHome = true;
    for (let j = 7; j <= 25; j++) if (s[j]) { sHome = false; break; }
    if (sHome) {
      const d = boDist[boGet(boKey(s))];
      const cdf = n => { let c = 0; for (let k = 0; k <= n && k < d.length; k++) c += d[k]; return n < 0 ? 0 : Math.min(1, c); };
      const nG = need ? Math.ceil((need + 3) / 8.167) : 1;
      pg = cdf(nG - (roll ? 0 : 1));
      if (needB) pb = cdf(Math.max(Math.ceil(needB / 8.167), Math.ceil((o[19] + o[20] + o[21] + o[22] + o[23] + o[24] + o[25]) / 2)) - (roll ? 0 : 1));
    } else {
      const tw = (pipS + 6) / 8.167, sh = roll ? 0.5 : -0.5;
      let tl = need / 8.167 + 1;
      pg = phi((tl - tw + sh) / (0.55 * Math.sqrt(tw + 0.6 * tl) + 0.05));
      tl = needB / 8.167 + 0.5;
      if (needB) pb = phi((tl - tw + sh) / (0.55 * Math.sqrt(tw + 0.6 * tl) + 0.05));
    }
    G[14] = pg; G[15] = pb;
    G[16] = clamp(Math.log((pg + 0.02) / (1.02 - pg)), -4, 4); G[17] = clamp(Math.log((pb + 0.02) / (1.02 - pb)), -4, 4);
    lastRaceG = pg; lastRaceB = pb;
    lastNeedB = needB;
  }

  // ---- weights: hand-set priors (initWeights), then fitted by logistic regression to reference
  //      evaluations of ~500k positions from self-play (the block between the TRAINED_WEIGHTS markers) ----
  const W = new Float64Array(NWT), GW = new Float64Array(NGT), BW = new Float64Array(NGT);
  (function initWeights() {
    const made = [0.03, 0.08, 0.15, 0.25, 0.30, 0.25, 0.22, 0.12, 0.08, 0.08, 0.08, 0.05,
      0.08, 0.03, 0.03, 0.03, 0.03, 0.12, 0.06, 0.22, 0.20, 0.14, 0.08, 0.05];
    for (let i = 0; i < 24; i++) W[F_MADE + i] = made[i];
    W[F_BLOT_HOME] = -0.05; W[F_BLOT_OUT] = -0.02; W[F_BLOT_FAR] = -0.01; W[F_BLOT_BACK] = -0.01;
    W[F_SHOTS] = -0.9; W[F_SHOTLOSS] = -0.6; W[F_SHOTS_BOARD] = -0.8;
    [0.02, 0.05, 0.10, 0.18, 0.30, 0.50].forEach((v, i) => { W[F_BLOCK + i] = v; });
    [0.10, 0.15, 0.22, 0.30, 0.42, 0.60, 1.00].forEach((v, i) => { W[F_BARBLOCK + i] = v; });
    W[F_STACK] = -0.03; W[F_DEEP] = -0.04; W[F_BACK] = -0.05; W[F_REAR] = 0; W[F_BUILD] = 0.15;
    W[F_OFF] = 0.5; W[F_PIP] = -0.6; W[F_HOME2] = 0.3; W[F_PRIME] = 0.08; W[F_BACK3] = -0.1; W[F_BACK5] = -0.1; W[F_BAR2] = -0.1;
    W[W_BIAS] = 0.12; W[W_RACE] = 1.0;
    [-3.0, 0.4, 0.7, 1.2, 0.8, -1.0, 0.8, -0.8, 1.0, -1.0, -1.5, 0.5, 0.1, 0.5, 1.0, 0, 0.5, 0].forEach((v, i) => { GW[i] = v; });
    BW[0] = -5; BW[6] = 1.5; BW[15] = 2; BW[17] = 0.5;
    for (let i = 0; i < NW; i++) W[NW + i] = W[i];
    for (let i = 0; i < NG; i++) { GW[NGF + i] = GW[i]; BW[NGF + i] = BW[i]; }
  })();
  /*TRAINED_WEIGHTS_BEGIN*/
  W.set([
    0.1428, 0.2569, 0.0677, 0.1671, 0.2554, 0.3872, 0.0959, 0.1266, 0.0927, 0.0596, 0.029, 0.0182, 0.0642, -0.0493, -0.0172, 0.0126, -0.0308, -0.076,
    0.3851, 0.2775, 0.2171, 0.1317, 0.024, 0.0314, 0.0321, -0.0007, -0.0692, 0.0897, 0.0335, -0.2398, -0.258, 0.0116, 0.0088, 0.0133, 0.045, 0.1632,
    0.4131, 0.0371, -0.0364, 0.0087, 0.1225, 0.2867, 0.4619, 1.0721, -0.0197, -0.1334, -0.1732, -0.6849, 0.1404, -0.3089, -0.2959, 0.4498, 0.0852, -0.0089,
    -0.043, -0.1343, -0.0088, -0.028, 0.0691, 0.0663, 0.0529, -0.0613, 0.031, -0.0138, 0.0018, 0.0027, 0.0175, 0.1084, 0.037, -0.0093, 0.0328, 0.0033,
    -0.024, -0.0296, 0.0554, -0.0039, -0.057, -0.126, -0.2105, -0.171, 0.0196, 0.021, 0.0413, 0.0114, -0.1421, -0.0475, 0.057, -0.0237, -0.0236, -0.03,
    -0.0638, -0.1575, -0.3626, 0.3999, -0.085, -0.0801, -0.1328, -0.1826, -0.2011, -0.6611, 0.0383, 0.0585, -0.0373, 0.4059, 0.0987, 0.4865, 0.0472, -0.3037,
    -0.049, -0.0124, -0.0775, -0.0182, 0.189, -0.3249, -0.2806, -0.1675, -0.3235, -0.2336, -0.2818, -0.3192, -0.0355, -0.0832, -0.2864, -0.1617, -0.2635, -0.4954,
    -0.5243, -0.6657, -0.685, -0.6363, -0.5009, -0.6241, 0.0076, 0.2355, 0.1813, 0.2604, 0.2293, -0.2826, -0.1233, 0.0075, -0.2275, 0.2578, 0.6102, -1.3848,
    -1.1689, 0.0372, 0.0059, 0.0598, 0.0288, 0.0673, 0.1208, 0.1519, -0.3881, -0.1684, 0.0646, 0.329, 0.5422, 0.5058, -0.0421, -0.0395, -0.5287, -1.0743,
    0.0423, 3.3124, 0.8034, 1.9654, 0.0879, 0.3954, -0.1366, -0.1246, -0.1036, -0.3061, -0.2213, -0.3664, -0.5277, -0.6482, -0.2663, -0.2997, -0.4684, -0.3066,
    -0.6093, -0.9875, -0.6685, -0.6932, -0.7954, -1.1114, -1.0255, -0.9369, -0.2238, 0.0525, -0.0199, -0.0266, -0.3656, -0.94, -0.2596, -0.1853, -0.4482, 0.0038,
    -0.7306, -0.2418, 0.7068, -0.0186, -0.1639, -0.2712, -0.3225, -0.3598, -0.2288, 0.0519, -0.587, -0.3191, -0.3884, -0.4206, -0.4793, -0.5382, 0.0504, 0.0763,
    -0.5322, -1.5946, 0.1697, 1.539, 3.8456, 1.089, -0.0379, 0.2779, 0.1102, 0.1715, 0.2754, 0.4299]);
  GW.set([
    -2.249, 0.1029, 0.1038, 1.6972, 0.8907, -1.3668, 0.7862, -0.7686, 0.1413, -0.4928, 0.6446, -1.3433, 0.402, 0.1728, -0.0474, 1.665, -0.0154, -0.0588,
    0.0467, 0.1199, -0.0808, 0.0533, 0.1311, 0.2743, 0.1371, 0.1599, 0.0975, 0.09, 0.0581, 0.0866, 0.1281, 0.0276, 0.0824, 0.1899, 0.1885, 0.1615,
    0.2453, 0.1572, 0.1269, 0.1357, 0.0976, 0.1495, 0.0464, 0.0608, 0.0149, 0.0389, 0.5072, -0.1529, 0.0142, -0.0208, -0.0618, -0.1035, -0.1466, -0.195,
    -0.2274, -0.4361, -0.3017, -0.2008, -0.1227, -0.012, 0.1448, 0.3322, -0.0249, -0.1255, 0.1573, 0.2138, 0.0069, -1.8433, -0.3668, 0.613, 0.0061, -0.0273,
    0.035, -0.0027, -0.2511, -0.3, -0.3234, -0.3547, -0.3322, -0.3269, -0.0531, -0.1057, -0.1076, -0.1114, -0.1059, -0.0193, -0.051, -0.0059, -0.0956, -0.0815,
    -0.0919, -0.1511, -0.5742, -0.6262, -0.5545, -0.4819, -0.4484, -0.2887, 0.0608, 0.0447, 0.0932, -0.1652, -0.3272, 0.5653, 0.5559, -0.0206, 0.0054, 0.017,
    -0.0141, -0.0829, -0.1419, -0.0979, -0.0579, -0.0402, -0.1002, -0.1787, -0.3076, -0.5675, 0.0252, -0.006, -0.0691, 1.6153, 0.1264, 0, -1.2255, 0.813,
    -0.0411, -0.0558, 0.1043, 0.0639, -3.4417, 0.0076, -0.2262, 2.167, 0.8724, -0.406, 0.7709, -0.6543, 1.2145, -0.9847, -3.9866, 2.0644, 0.4874, -0.4164,
    -0.4671, 0.032, 0.2576, -0.1008, -0.1408, 0.1066, 0.228, 0.1392, 0.1161, -0.015, 0.3576, 0.2459, 0.2591, -0.0325, 0.3111, 0.2009, 0.0457, -0.2599,
    0.525, 0.3032, 0.2825, 0.6864, -0.3056, -0.2038, -0.2214, 0.3048, 0.5807, 0.289, -0.0029, 0.3211, 0.3151, 0.1043, 0.0153, -0.362, 1.0408, -0.0487,
    -0.1936, -0.3015, -0.379, -0.347, -0.2075, -1.267, -0.3355, -0.082, 0.0286, 0.1208, 0.241, 0.3679, -0.0335, 0.0268, 0.7285, -2.7886, -0.5366, 1.5644,
    0.594, -0.5392, 0.0049, -0.3201, -0.1103, -0.772, -0.0418, -0.1439, -0.0164, -0.1059, -0.1106, -0.1477, -0.1065, -0.2258, -0.1315, -0.1978, -0.2537, -0.0556,
    0.0486, -0.2508, -0.4079, 0.0164, -0.3959, 0.0448, -0.0183, -0.2224, -0.2693, -0.1063, -0.2072, -0.2539, 0.044, -0.0874, -0.1029, -0.1858, -0.9164, 2.0744,
    2.2629, -0.194, -0.1144, -0.2056, -0.1994, -0.3364, -0.3933, 0, 0.2797, 0.5039, 0.1772, 0.1097, 0.0693, 0.4067, 0.0008, 0.0688, -0.1453, 2.6261,
    -0.2377, 0, 0.8085, -0.2996, -0.1662, -0.0721, 0.4077, 0.3873]);
  BW.set([
    -5.9009, 0.2065, 0.1896, 0.9972, -0.157, -0.6104, 1.425, -0.0252, 0.135, 0.0396, 1.1662, 1.4166, 0.2936, -0.1501, 0.2867, 1.0963, -0.0907, -0.2034,
    -0.2577, -0.104, -0.1727, -0.1003, -0.1043, -0.203, 0.0339, 0.0179, 0.0357, 0.0774, 0.1238, 0.0787, 0.0116, 0.0223, 0.038, 0.1442, 0.0777, -0.0283,
    0.2447, 0.2722, 0.1862, 0.1911, 0.0928, 0.197, 0.0312, 0.0384, 0.0428, 0.1391, 0.0396, 0.1051, -0.5704, -0.0235, -0.0345, -0.0519, -0.0667, -0.0789,
    -0.0738, -0.4007, -0.0773, 0.1028, 0.1496, 0.1554, 0.1675, 0.0924, -0.0225, -0.0543, -0.1263, 0.0827, -0.251, 1.4166, -0.6104, 1.6589, 0.0067, 0.0071,
    -0.0067, -0.0795, 0.1228, 0.0363, -0.0482, -0.0984, -0.067, -0.0681, -0.131, -0.1246, -0.0824, -0.0937, -0.1273, -0.0202, -0.1095, -0.0042, 0.0102, -0.0177,
    -0.0635, -0.1442, -0.4042, -0.3833, -0.4, -0.4013, -0.2178, 0.2512, 0.0787, 0.1191, 0.1215, 0.0091, -0.1501, 0.2193, 0.6427, -0.017, 0.0017, 0.006,
    -0.064, -0.1003, -0.1072, -0.1715, -0.1207, -0.1975, -0.3472, -0.4211, -0.4368, -0.2455, -0.0352, -0.0589, -0.3753, 0.4525, 0.2472, 0, -0.4754, -0.4336,
    -0.0213, 0.1798, 0.1718, -0.0001, -5.2584, 0.367, 0.1121, 0.6311, -0.4443, -0.4797, 1.5459, 0.0892, 0.4268, -0.5755, -0.0854, 1.606, 0.61, -0.1053,
    -0.8891, 0.1914, 0.1858, 0.2745, -0.2375, -0.1717, -0.6583, -0.5206, -0.57, -0.5077, 0.1902, -0.0543, 0.2534, 0.0288, -0.1717, -0.17, 0.091, -0.0289,
    0.138, -0.0927, 0.1238, 0.519, 0.1344, 0.2243, -0.0164, 0.0056, 0.0997, -0.1491, 0.0195, 0.3334, 0.3963, 0.539, -0.5755, 0.1296, -0.0353, -0.0032,
    -0.1484, -0.1096, -0.0747, -0.0806, -0.0898, -0.5603, -0.0632, -0.0903, 0.0856, 0.0923, 0.199, 0.4491, -0.0474, -0.1101, 0.446, -2.0108, -0.0487, 1.606,
    -0.4797, 1.1639, -0.0079, -0.1388, -0.0367, -0.2748, 0.3363, 0.3158, 0.2255, 0.0313, 0.1762, -0.004, 0.2407, 0.0363, 0.033, -0.1188, -0.0298, 0.0564,
    -0.0478, 0.0705, -0.1217, 0.1622, -0.2967, 0.1239, -0.4622, -0.1705, 0.0468, -0.3818, -0.1983, 0.1801, 0.0798, 0.0015, -0.0039, -0.2327, -0.1053, 0.3315,
    0.881, -0.2618, -0.0257, 0.1235, 0.0571, 0.3095, 0.02, 0, 0.2782, 0.3082, -0.3784, -0.0815, -0.3761, -0.3018, 0.1055, -0.0557, 0.2296, 1.0524,
    -0.0737, 0, -0.053, -0.2343, -0.1159, 0.0517, -0.0398, 0.1666]);
  /*TRAINED_WEIGHTS_END*/
  let WBlind = null;
  function blindWeights() {
    if (!WBlind) {
      WBlind = Float64Array.from(W);
      for (const o of [0, NS, NW, NW + NS]) for (let i = F_SHOTS; i <= F_SHOTS_BOARD; i++) WBlind[o + i] *= 0.35;   // shots barely register
    }
    return WBlind;
  }
  function raceTerm(pipA, pipB) {
    return clamp((pipB - pipA + 4) / (2 * Math.sqrt(Math.max(1, pipA + pipB - 4))), -2, 2);
  }
  function gammonVector(G, Fs, Fo, ph, out) {
    const ph2 = 1 - ph;
    let k = 0, v;
    for (let i = 0; i < NG; i++, k++) { v = G[i]; out[k] = ph * v; out[NGF + k] = ph2 * v; }
    for (let i = 0; i < NS; i++, k++) { v = Fs[i]; out[k] = ph * v; out[NGF + k] = ph2 * v; }
    for (let i = 0; i < NS; i++, k++) { v = Fo[i]; out[k] = ph * v; out[NGF + k] = ph2 * v; }
  }
  function dotG(w, x) { let z = 0; for (let i = 0; i < NGT; i++) z += w[i] * x[i]; return z; }
  function contactEval(Wv) {
    sideFeatures(A, B, FA); const pipA = lastPip, homeA = lastHome;
    sideFeatures(B, A, FB); const pipB = lastPip, homeB = lastHome;
    const ph = clamp((pipA + pipB - 100) / 160, 0, 1), ph2 = 1 - ph;
    let z = 0, d = raceTerm(pipA, pipB), u;
    const lead = clamp(d, -1, 1);
    for (let i = 0; i < NS; i++) {
      d = FA[i] - FB[i]; u = lead * (FA[i] + FB[i]);
      X[i] = ph * d; X[NW + i] = ph2 * d; X[NS + i] = ph * u; X[NW + NS + i] = ph2 * u;
    }
    d = raceTerm(pipA, pipB);
    X[W_BIAS] = ph; X[NW + W_BIAS] = ph2; X[W_RACE] = ph * d; X[NW + W_RACE] = ph2 * d;
    for (let i = 0; i < NWT; i++) z += Wv[i] * X[i];
    const pWin = clamp(sig(z), 0.001, 0.999);
    let gw = 0, gl = 0, bw = 0, bl = 0;
    bgFlags[0] = bgFlags[1] = 0;
    if (B[0] === 0) {
      gammonFeatures(A, B, FA, FB, pipA, pipB, homeA, 1, GA);
      gammonVector(GA, FA, FB, ph, GXA);
      // never below what a plain race to safety would give the loser
      gw = Math.min(pWin, Math.max(sig(dotG(GW, GXA)), 0.9 * pWin * lastRaceG));
      if (lastNeedB) { bgFlags[0] = 1; bw = Math.min(gw, Math.max(sig(dotG(BW, GXA)), 0.9 * pWin * lastRaceB)); }
    }
    if (A[0] === 0) {
      gammonFeatures(B, A, FB, FA, pipB, pipA, homeB, 0, GB);
      gammonVector(GB, FB, FA, ph, GXB);
      gl = Math.min(1 - pWin, Math.max(sig(dotG(GW, GXB)), 0.9 * (1 - pWin) * lastRaceG));
      if (lastNeedB) { bgFlags[1] = 1; bl = Math.min(gl, Math.max(sig(dotG(BW, GXB)), 0.9 * (1 - pWin) * lastRaceB)); }
    }
    return { pWin, pGammonWin: gw, pGammonLoss: gl, pBgWin: bw, pBgLoss: bl, equity: 2 * pWin - 1 + gw - gl + bw - bl };
  }

  // =====================================================================================
  // Evaluators
  // =====================================================================================
  function exactResult(pos, onRoll) {
    if (pos.off[0] < 15 && pos.off[1] < 15) return null;
    const r = BG.result(pos);
    if (!r) return null;
    const won = r.winner === onRoll, g = r.mult >= 2 ? 1 : 0, bgm = r.mult >= 3 ? 1 : 0;
    return {
      pWin: won ? 1 : 0, pGammonWin: won ? g : 0, pGammonLoss: won ? 0 : g,
      pBgWin: won ? bgm : 0, pBgLoss: won ? 0 : bgm, equity: won ? r.mult : -r.mult,
    };
  }
  /** kind: 0 = heuristic only, 1 = heuristic with blot-blind weights */
  function heuristicEval(pos, onRoll, blind) {
    const ex = exactResult(pos, onRoll);
    if (ex) return ex;
    fillBoards(pos, onRoll);
    const ar = rearmost(A), br = rearmost(B);
    if (ar + br < 25) return raceEval(ar, br);
    return contactEval(blind ? blindWeights() : W);
  }
  let net = null;
  function sanitize(e) {
    const pWin = clamp(+e.pWin || 0, 0, 1);
    const gw = clamp(+e.pGammonWin || 0, 0, pWin), gl = clamp(+e.pGammonLoss || 0, 0, 1 - pWin);
    const bw = clamp(+e.pBgWin || 0, 0, gw), bl = clamp(+e.pBgLoss || 0, 0, gl);
    const out = { pWin, pGammonWin: gw, pGammonLoss: gl, equity: 2 * pWin - 1 + gw - gl + bw - bl };
    if (bw || bl) { out.pBgWin = bw; out.pBgLoss = bl; }
    return out;
  }
  function netEvalWith(n, pos, onRoll) {
    const ex = exactResult(pos, onRoll);
    if (ex) return ex;
    if (config.bearoffDB && !pos.bar[0] && !pos.bar[1]) {
      fillBoards(pos, onRoll);
      const ar = rearmost(A), br = rearmost(B);
      if (ar <= 6 && br <= 6) return raceEval(ar, br);
    }
    return sanitize(n.evaluate(pos, onRoll));
  }
  function bestEval(pos, onRoll) { return net ? netEvalWith(net, pos, onRoll) : heuristicEval(pos, onRoll, false); }
  const heurEval = (pos, onRoll) => heuristicEval(pos, onRoll, false);
  const blindEval = (pos, onRoll) => heuristicEval(pos, onRoll, true);

  function validNet(n) {
    if (!n || typeof n.evaluate !== 'function') return false;
    try {
      const e = n.evaluate(BG.newPosition(), 0);
      return !!e && isFinite(e.pWin) && e.pWin >= 0 && e.pWin <= 1;
    } catch (err) { return false; }
  }
  function setNet(n) { net = n && validNet(n) ? n : null; return !!net; }
  setNet(initialNet);

  function publicEval(e) {
    const o = { pWin: e.pWin, pGammonWin: e.pGammonWin, pGammonLoss: e.pGammonLoss, equity: e.equity };
    if (e.pBgWin) o.pBgWin = e.pBgWin;
    if (e.pBgLoss) o.pBgLoss = e.pBgLoss;
    return o;
  }
  function evaluate(pos, onRoll) { return publicEval(bestEval(pos, onRoll)); }
  function winProb(pos, onRoll) { const e = bestEval(pos, onRoll); return onRoll === 0 ? e.pWin : 1 - e.pWin; }

  // =====================================================================================
  // Match equity table (Woolsey–Heinrich; 1-away row/column = Crawford game) + post-Crawford
  // =====================================================================================
  const MET9 = [
    [50, 70, 75, 83, 85, 90, 91, 94, 95], [30, 50, 60, 68, 75, 81, 85, 88, 91], [25, 40, 50, 59, 66, 71, 76, 80, 84],
    [17, 32, 41, 50, 58, 64, 70, 75, 79], [15, 25, 34, 42, 50, 57, 63, 68, 73], [10, 19, 29, 36, 43, 50, 56, 62, 67],
    [9, 15, 24, 30, 37, 44, 50, 56, 61], [6, 12, 20, 25, 32, 38, 44, 50, 55], [5, 9, 16, 21, 27, 33, 39, 45, 50]];
  function metPre(a, b) {
    if (a <= 0) return 1; if (b <= 0) return 0;
    if (a <= 9 && b <= 9) return MET9[a - 1][b - 1] / 100;
    return clamp(0.5 + 0.85 * (b - a) / (Math.max(a, b) + 6), 0.01, 0.99);
  }
  const pcMemo = [1, 0.5];
  function postCrawfordTrailer(n) {      // trailer needs n, leader needs 1, cube available
    if (n <= 0) return 1;
    if (pcMemo[n] === undefined) pcMemo[n] = 0.5 * (0.8 * postCrawfordTrailer(n - 2) + 0.2 * postCrawfordTrailer(n - 4));
    return pcMemo[n];
  }
  /** player's match-winning chance after he scores dMe / the opponent scores dOpp in this game */
  function metAfter(game, player, dMe, dOpp) {
    const L = game.matchLen, a0 = L - game.score[player], b0 = L - game.score[1 - player];
    const a = a0 - dMe, b = b0 - dOpp;
    if (a <= 0) return 1; if (b <= 0) return 0;
    if (a === 1 && b === 1) return 0.5;
    if (a === 1 || b === 1) {
      const post = game.crawford || game.crawfordDone || a0 === 1 || b0 === 1;
      if (post) return a === 1 ? 1 - postCrawfordTrailer(b) : postCrawfordTrailer(a);
    }
    return metPre(a, b);
  }

  // =====================================================================================
  // Outcome weights: how much each result is worth to `player` (single win = +1, single
  // loss = −1). Money: 1/2/3. Match: from the match equity table at the current cube.
  // =====================================================================================
  const MONEY_WTS = null;
  function outcomeWeights(game, player) {
    if (!game) return MONEY_WTS;
    if (!(game.matchLen > 0)) {
      if (game.jacoby && game.cubeOwner === -1) return { w1: 1, w2: 1.5, w3: 1.75, l1: 1, l2: 1.5, l3: 1.75 };
      return MONEY_WTS;
    }
    const c = game.cube || 1;
    const hi = metAfter(game, player, c, 0), lo = metAfter(game, player, 0, c);
    const mid = (hi + lo) / 2, half = (hi - lo) / 2;
    if (!(half > 1e-9)) return MONEY_WTS;
    const n = v => (v - mid) / half;
    return {
      w1: 1, w2: n(metAfter(game, player, 2 * c, 0)), w3: n(metAfter(game, player, 3 * c, 0)),
      l1: 1, l2: -n(metAfter(game, player, 0, 2 * c)), l3: -n(metAfter(game, player, 0, 3 * c)),
    };
  }
  function valueOf(pr, wts) {
    if (!wts) return 2 * pr.pWin - 1 + pr.pGammonWin - pr.pGammonLoss + (pr.pBgWin || 0) - (pr.pBgLoss || 0);
    return pr.pWin * wts.w1 + pr.pGammonWin * (wts.w2 - wts.w1) + (pr.pBgWin || 0) * (wts.w3 - wts.w2)
      - (1 - pr.pWin) * wts.l1 - pr.pGammonLoss * (wts.l2 - wts.l1) - (pr.pBgLoss || 0) * (wts.l3 - wts.l2);
  }

  // =====================================================================================
  // Search
  // =====================================================================================
  function makeCtx(evalFn) { return { evalFn, cache: new Map(), evals: 0 }; }
  function cachedEval(ctx, pos, onRoll, key) {
    const k = (key || BG.key(pos)) + (onRoll ? 'b' : 'a');
    let e = ctx.cache.get(k);
    if (!e) { e = ctx.evalFn(pos, onRoll); ctx.cache.set(k, e); ctx.evals++; }
    return e;
  }
  const flipProbs = e => ({ pWin: 1 - e.pWin, pGammonWin: e.pGammonLoss, pGammonLoss: e.pGammonWin, pBgWin: e.pBgLoss || 0, pBgLoss: e.pBgWin || 0 });
  /** probabilities for `mover` in a position where his opponent is on roll */
  function afterProbs(ctx, pos, mover, key) { return flipProbs(cachedEval(ctx, pos, 1 - mover, key)); }
  function addProbs(acc, pr, w) {
    acc.pWin += w * pr.pWin; acc.pGammonWin += w * pr.pGammonWin; acc.pGammonLoss += w * pr.pGammonLoss;
    acc.pBgWin += w * (pr.pBgWin || 0); acc.pBgLoss += w * (pr.pBgLoss || 0);
  }
  const zeroProbs = () => ({ pWin: 0, pGammonWin: 0, pGammonLoss: 0, pBgWin: 0, pBgLoss: 0 });

  /** 2-ply probabilities for `mover` in posAfter (opponent to roll): opponent's 21 rolls, best reply each. */
  function* deepProbs(ctx, posAfter, mover, wts) {
    if (posAfter.off[0] === 15 || posAfter.off[1] === 15) return afterProbs(ctx, posAfter, mover);
    const opp = 1 - mover, acc = zeroProbs();
    for (let i = 0; i < ROLLS.length; i++) {
      const replies = afterStates(posAfter, opp, ROLLS[i].dice);
      let best = null;
      if (!replies.length) best = cachedEval(ctx, posAfter, mover);
      else {
        let bv = Infinity;
        for (let j = 0; j < replies.length; j++) {
          const pr = cachedEval(ctx, replies[j].pos, mover, replies[j].key);
          const v = valueOf(pr, wts);
          if (v < bv) { bv = v; best = pr; }
        }
      }
      addProbs(acc, best, ROLLS[i].w / 36);
      yield;
    }
    return acc;
  }
  /** 3-ply probabilities for `mover` in posAfter (opponent to roll): opponent's 21 rolls with his best
   *  1-ply reply, then mover's 21 rolls with his best play (candidates pre-ordered by the heuristic
   *  and only the top `prune` evaluated). Returns null when the deadline passes. */
  function* deep3Probs(ctx, posAfter, mover, wts, prune, deadline) {
    if (posAfter.off[0] === 15 || posAfter.off[1] === 15) return afterProbs(ctx, posAfter, mover);
    const opp = 1 - mover, acc = zeroProbs();
    for (let i = 0; i < ROLLS.length; i++) {
      const replies = afterStates(posAfter, opp, ROLLS[i].dice);
      let node = posAfter;
      if (replies.length) {
        let bv = Infinity;
        for (let j = 0; j < replies.length; j++) {
          const v = valueOf(cachedEval(ctx, replies[j].pos, mover, replies[j].key), wts);
          if (v < bv) { bv = v; node = replies[j].pos; }
        }
      }
      const wi = ROLLS[i].w / 36;
      if (node.off[0] === 15 || node.off[1] === 15) addProbs(acc, cachedEval(ctx, node, mover), wi);
      else {
        for (let r = 0; r < ROLLS.length; r++) {
          let mine = afterStates(node, mover, ROLLS[r].dice), best;
          if (!mine.length) best = afterProbs(ctx, node, mover);
          else {
            if (ctx.evalFn !== heurEval) mine = preselect(mine, mover, prune);
            let bv = -Infinity;
            for (let j = 0; j < mine.length; j++) {
              const pr = afterProbs(ctx, mine[j].pos, mover, mine[j].key), v = valueOf(pr, wts);
              if (v > bv) { bv = v; best = pr; }
            }
          }
          addProbs(acc, best, wi * ROLLS[r].w / 36);
        }
      }
      yield;
      if (deadline && now() > deadline) return null;
    }
    return acc;
  }
  function setProbs(t, pr, wts) {
    t.equity = valueOf(pr, wts);
    t.pWin = pr.pWin; t.pGammonWin = pr.pGammonWin; t.pGammonLoss = pr.pGammonLoss;
  }

  function* rankGen(evalFn, pos, player, dice, opts, turnsIn) {
    opts = opts || {};
    const wts = opts.wts !== undefined ? opts.wts : (opts.game ? outcomeWeights(opts.game, player) : MONEY_WTS);
    const turns = turnsIn || BG.legalTurns(pos, player, dice);
    if (!turns.length) return [];
    const ctx = makeCtx(evalFn);
    const list = turns.map(t => {
      const o = { moves: t.moves, pos: t.pos, key: t.key, equity: 0, plies: 1 };
      setProbs(o, afterProbs(ctx, t.pos, player, t.key), wts);
      return o;
    });
    list.sort((a, b) => b.equity - a.equity);
    const deep = opts.deep !== false;
    if (deep && !(opts.skipSingle && list.length === 1)) {
      const maxDeep = opts.maxDeep || 8, win = opts.window !== undefined ? opts.window : 0.25;
      const must = opts.mustInclude ? new Set(opts.mustInclude) : null;
      const t0 = now();
      let nDone = 0, off = 0, floor = Infinity;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const natural = i < maxDeep && list[0].equity - c.equity <= win;
        if (!natural && !(must && must.has(c.key))) continue;
        if (opts.budgetMs && nDone >= 1 && now() - t0 > opts.budgetMs && natural) continue;
        const e1 = c.equity;
        setProbs(c, yield* deepProbs(ctx, c.pos, player, wts), wts);
        c.plies = 2; c.equity1 = e1;
        if (natural) { nDone++; off += c.equity - e1; if (c.equity < floor) floor = c.equity; }
        yield;
      }
      if (nDone) {
        off /= nDone;
        // plays not looked at deeply: shift by the average 2-ply correction and keep them below
        // every play that was searched
        for (const c of list) if (c.plies === 1) { c.equity1 = c.equity; c.equity = Math.min(c.equity + off, floor - 1e-4); }
        list.sort((a, b) => b.equity - a.equity);
      }
    }
    // selective 3-ply on the leading candidates when the decision is close
    // 3-ply is opt-in for analysis (plies3: true): it is several times slower than 2-ply, so callers ask
    // for it only on the decisions that need it. chooseTurn passes its own setting and a deadline.
    const p3 = opts.plies3 === true ? (evalFn === bestEval ? config.expert3 : null) : (opts.plies3 || null);
    if (p3 && deep && list.length > 1 && list[0].plies === 2 && list[1].plies === 2) {
      const win3 = p3.window !== undefined ? p3.window : 0.08, max3 = p3.max || 3;
      const top = list.filter((c, i) => i < max3 && c.plies === 2 && list[0].equity - c.equity <= win3);
      if (top.length >= 2) {
        const done = [];
        for (const c of top) {
          if (opts.deadline && now() > opts.deadline) break;
          const pr = yield* deep3Probs(ctx, c.pos, player, wts, p3.prune === undefined ? 4 : p3.prune, opts.deadline);
          if (!pr) break;
          done.push([c, pr]);
        }
        if (done.length >= 2) {
          let off3 = 0, ceil = -Infinity;
          for (const [c, pr] of done) {
            const e2 = c.equity, pr2 = { pWin: c.pWin, pGammonWin: c.pGammonWin, pGammonLoss: c.pGammonLoss };
            setProbs(c, pr, wts);
            c.equity2 = e2; c.equity3 = c.equity; c.plies = 3;
            if (p3.mode !== '3') {      // average the two parities: the evaluator's errors alternate from ply to ply
              c.equity = (e2 + c.equity3) / 2;
              c.pWin = (c.pWin + pr2.pWin) / 2; c.pGammonWin = (c.pGammonWin + pr2.pGammonWin) / 2; c.pGammonLoss = (c.pGammonLoss + pr2.pGammonLoss) / 2;
            }
            off3 += c.equity - e2; if (c.equity > ceil) ceil = c.equity;
          }
          off3 /= done.length;
          for (const c of list) if (c.plies !== 3) c.equity = Math.min(c.equity + off3, ceil - 1e-4);
          list.sort((a, b) => b.equity - a.equity);
        }
      }
    }
    if (!opts.noBook) applyBook(list, pos, player, dice);
    return list;
  }
  function drain(gen) { for (;;) { const r = gen.next(); if (r.done) return r.value; } }

  function rankTurns(pos, player, dice, opts) { return drain(rankGen(bestEval, pos, player, dice, opts)); }

  // =====================================================================================
  // Opening book (consensus rollout plays from the starting position)
  // =====================================================================================
  const OPENING_BOOK = {
    '21': ['13/11 6/5', '24/23 13/11'], '31': ['8/5 6/5'], '32': ['24/21 13/11', '13/11 13/10'],
    '41': ['24/23 13/9', '13/9 6/5'], '42': ['8/4 6/4'], '43': ['13/10 13/9', '24/21 13/9', '24/20 13/10'],
    '51': ['24/23 13/8', '13/8 6/5'], '52': ['24/22 13/8', '13/11 13/8'], '53': ['8/3 6/3'],
    '54': ['24/20 13/8', '13/9 13/8'], '61': ['13/7 8/7'], '62': ['24/18 13/11'], '63': ['24/18 13/10'],
    '64': ['8/2 6/2', '24/18 13/9', '24/14'], '65': ['24/13'],
  };
  const START_KEY = BG.key(BG.newPosition());
  function bookKeys(player, dice) {
    if (dice[0] === dice[1]) return null;
    const plays = OPENING_BOOK['' + Math.max(dice[0], dice[1]) + Math.min(dice[0], dice[1])];
    if (!plays) return null;
    return plays.map(str => {
      const p = BG.newPosition(), s = BG.sign(player);
      for (const part of str.split(' ')) {
        const ab = part.split('/');
        p.pts[BG.idxOf(player, +ab[0])] -= s; p.pts[BG.idxOf(player, +ab[1])] += s;
      }
      return BG.key(p);
    });
  }
  /** From the starting position: book play first, accepted alternatives within 0.01 of it. */
  function applyBook(list, pos, player, dice) {
    if (list.length < 2 || BG.key(pos) !== START_KEY) return;
    const keys = bookKeys(player, dice);
    if (!keys) return;
    const top = list[0].equity;
    let found = false;
    keys.forEach((k, i) => {
      const t = list.find(x => x.key === k);
      if (!t) return;
      found = true;
      t.book = true; t.bookRank = i;
      t.equity = i === 0 ? top : Math.max(Math.min(t.equity, top - 0.002 * i), top - 0.004 * i - 0.002);
    });
    if (!found) return;
    // nothing outside the book may outrank a book play
    const low = top - 0.004 * (keys.length - 1) - 0.002;
    for (const t of list) if (!t.book && t.equity > low - 0.005) t.equity = low - 0.005;
    list.sort((a, b) => (b.equity - a.equity) || ((a.bookRank || 0) - (b.bookRank || 0)));
  }

  const strip = t => ({ moves: t.moves, pos: t.pos, key: t.key });

  function* chooseGen(pos, player, dice, levelId, game) {
    const L = LEVEL[levelId] || LEVEL.expert;
    const turns = BG.legalTurns(pos, player, dice);
    if (!turns.length) return null;
    if (turns.length === 1) return strip(turns[0]);
    const wts = outcomeWeights(game, player);
    if (L.best) {
      const ranked = yield* rankGen(bestEval, pos, player, dice, {
        deep: L.plies >= 2, maxDeep: config.expertMaxDeep, window: config.expertWindow,
        budgetMs: config.expertBudgetMs * 0.6, wts,
        plies3: L.plies >= 2 ? config.expert3 : false, deadline: now() + config.expertBudgetMs,
      }, turns);
      return strip(ranked[0]);
    }
    // human-like levels: the true (best-evaluator, 1-ply) value of every play seen through
    // level-scaled noise plus structured blind spots: now and then the player barely registers
    // the shots he leaves, or overlooks a hit.
    const ctx = makeCtx(config.weakBase === 'heuristic' ? heurEval : bestEval);
    const vals = turns.map(t => valueOf(afterProbs(ctx, t.pos, player, t.key), wts));
    let best = -Infinity;
    for (const v of vals) if (v > best) best = v;
    // Clear-cut technical positions (pure races, saving a gammon, mopping up a won game) are played
    // almost cleanly at every level: weak players misjudge positions, they do not forget to run home.
    const cur = cachedEval(ctx, pos, player);
    const technical = BG.isRace(pos) || cur.pWin < 0.10 || cur.pWin > 0.90 || (cur.pBgLoss || 0) > 0.02 ||
      BG.allHome(pos, 1 - player) || pos.off[1 - player] > 0;
    // ... and a player in real danger of being gammoned concentrates on getting home.
    let back = pos.bar[player];
    for (let j = 19; j <= 24; j++) back += BG.count(pos, player, BG.idxOf(player, j));
    const danger = !technical && (cur.pGammonLoss > 0.12 || back >= 4);
    const sigma = technical ? L.sigma * 0.15 : danger ? L.sigma * 0.3 : L.sigma;
    const cap = technical ? Math.min(L.cap, 0.05) : danger ? L.cap * 0.5 : L.cap;
    const blind = !technical && !danger && rnd() < L.blind, missHit = !technical && rnd() < L.missHit;
    const bctx = blind ? makeCtx(blindEval) : null, hctx = blind ? makeCtx(heurEval) : null;
    const anyQuiet = missHit && turns.some(t => !t.moves.some(m => m.hit));
    let pick = -1, pv = -Infinity;
    for (let i = 0; i < turns.length; i++) {
      if (best - vals[i] > cap) continue;
      let u = vals[i];
      if (blind) u += valueOf(afterProbs(bctx, turns[i].pos, player, turns[i].key), wts) - valueOf(afterProbs(hctx, turns[i].pos, player, turns[i].key), wts);
      if (anyQuiet && turns[i].moves.some(m => m.hit)) u -= 0.3;
      u += sigma * gauss();
      if (u > pv) { pv = u; pick = i; }
    }
    return strip(turns[pick]);
  }
  function chooseTurn(pos, player, dice, levelId, game) { return drain(chooseGen(pos, player, dice, levelId, game)); }

  /** Roll luck: equity after the best 1-ply play of this roll minus the average over all 21 rolls. */
  function rollLuck(pos, player, dice) {
    if (BG.result(pos)) return 0;
    const ctx = makeCtx(bestEval);
    const bestFor = d => {
      const turns = BG.legalTurns(pos, player, d);
      if (!turns.length) return valueOf(afterProbs(ctx, pos, player), null);
      let b = -Infinity;
      for (const t of turns) { const v = valueOf(afterProbs(ctx, t.pos, player, t.key), null); if (v > b) b = v; }
      return b;
    };
    let avg = 0, mine = null;
    const hi = Math.max(dice[0], dice[1]), lo = Math.min(dice[0], dice[1]);
    for (const r of ROLLS) {
      const v = bestFor(r.dice);
      avg += v * r.w / 36;
      if (r.dice[0] === hi && r.dice[1] === lo) mine = v;
    }
    return mine - avg;
  }

  // =====================================================================================
  // Rollouts (cubeless, truncated, variance-reduced)
  // =====================================================================================
  function seededRng(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  let roCache = new Map();
  function roEval(pos, onRoll, key) {
    const k = (key || BG.key(pos)) + (onRoll ? 'b' : 'a');
    let e = roCache.get(k);
    if (!e) {
      if (roCache.size > 150000) roCache = new Map();
      e = bestEval(pos, onRoll); roCache.set(k, e);
    }
    return e;
  }
  /** Cubeless truncated rollout of several positions (player `onRoll` about to roll in each) over the
   *  SAME dice: trial t starts with ordered roll number (offset+t) mod 36 and continues with a PRNG
   *  keyed by (seed, offset+t). Both sides play their best 1-ply move; after `plies` half-moves
   *  (0 = to the end) the position is scored statically. Returns sums — the caller divides by trials.
   *  opts: { trials: 36, plies: 10, seed: 1, offset: 0, game } — `game` scores results at that match
   *  score and cube (both sides also play to it); without it, money. */
  function rolloutBatch(positions, onRoll, opts) {
    opts = opts || {};
    const trials = opts.trials > 0 ? opts.trials | 0 : 36, plies = opts.plies >= 0 ? opts.plies | 0 : 10;
    const seed = opts.seed | 0, offset = opts.offset | 0, n = positions.length, t0 = now();
    const sum = new Array(n).fill(0), sumSq = new Array(n).fill(0), diffSum = new Array(n).fill(0), diffSumSq = new Array(n).fill(0);
    const W = opts.game ? [outcomeWeights(opts.game, 0), outcomeWeights(opts.game, 1)] : [null, null];
    const worth = (e, who) => W[who] ? valueOf(e, W[who]) : e.equity;
    const probs = positions.map(() => ({ pWin: 0, pGammonWin: 0, pBgWin: 0, pGammonLoss: 0, pBgLoss: 0 }));
    const eq = new Array(n);
    for (let t = 0; t < trials; t++) {
      const idx = offset + t, first = ((idx % 36) + 36) % 36;
      const rng = seededRng(Math.imul(seed ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(idx + 1, 0xC2B2AE35));
      const seq = [[Math.floor(first / 6) + 1, first % 6 + 1]];
      for (let i = 0; i < n; i++) {
        let pos = positions[i], turn = onRoll, ply = 0, e;
        for (;;) {
          e = exactResult(pos, turn);
          if (e) break;
          if (plies && ply >= plies) { e = roEval(pos, turn); break; }
          while (seq.length <= ply) seq.push([1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)]);
          const turns = afterStates(pos, turn, seq[ply]);
          if (turns.length === 1) pos = turns[0].pos;
          else if (turns.length > 1) {
            let best = null, bv = Infinity;       // minimise the opponent's on-roll equity
            for (let j = 0; j < turns.length; j++) {
              const v = worth(roEval(turns[j].pos, 1 - turn, turns[j].key), 1 - turn);
              if (v < bv) { bv = v; best = turns[j]; }
            }
            pos = best.pos;
          }
          turn = 1 - turn; ply++;
          if (ply > 2000) { e = roEval(pos, turn); break; }
        }
        const mine = turn === onRoll;
        const v = mine ? worth(e, turn) : -worth(e, turn), pr = probs[i];
        pr.pWin += mine ? e.pWin : 1 - e.pWin;
        pr.pGammonWin += mine ? e.pGammonWin : e.pGammonLoss; pr.pGammonLoss += mine ? e.pGammonLoss : e.pGammonWin;
        pr.pBgWin += (mine ? e.pBgWin : e.pBgLoss) || 0; pr.pBgLoss += (mine ? e.pBgLoss : e.pBgWin) || 0;
        eq[i] = v; sum[i] += v; sumSq[i] += v * v;
        const d = v - eq[0]; diffSum[i] += d; diffSumSq[i] += d * d;
      }
    }
    return { trials, plies, offset, ms: now() - t0, sum, sumSq, diffSum, diffSumSq, probs };
  }

  /** A fixed-strength player for benchmarks. spec: { evaluator: 'best'|'heuristic'|'net'|fn|netObject, plies: 1|2 } */
  function makePlayer(spec) {
    spec = spec || {};
    let fn = bestEval;
    const ev = spec.evaluator;
    if (ev === 'heuristic') fn = heurEval;
    else if (ev === 'net') { if (!net) throw new Error('no net loaded'); const n = net; fn = (p, r) => netEvalWith(n, p, r); }
    else if (typeof ev === 'function') fn = (p, r) => exactResult(p, r) || sanitize(ev(p, r));
    else if (ev && typeof ev.evaluate === 'function') fn = (p, r) => netEvalWith(ev, p, r);
    const plies = spec.plies || 1;
    return {
      evaluate: fn,
      chooseTurn(pos, player, dice, game) {
        const turns = BG.legalTurns(pos, player, dice);
        if (!turns.length) return null;
        if (turns.length === 1) return strip(turns[0]);
        const r = drain(rankGen(fn, pos, player, dice, {
          deep: plies >= 2, maxDeep: spec.maxDeep || config.expertMaxDeep,
          window: spec.window !== undefined ? spec.window : config.expertWindow,
          wts: outcomeWeights(game, player), noBook: !spec.book,
          plies3: plies >= 3 ? (spec.plies3 || config.expert3 || { max: 3, window: 0.08, prune: 4, mode: '3' }) : false,
        }, turns));
        return strip(r[0]);
      },
    };
  }

  // =====================================================================================
  // Doubling cube
  // =====================================================================================
  /** probabilities for `player`, on roll and about to roll. plies 0 = static, 1 = average over his 21 rolls. */
  function* preRollProbs(evalFn, pos, player, plies, ctxIn) {
    const ctx = ctxIn || makeCtx(evalFn);
    if (!plies || BG.result(pos)) return cachedEval(ctx, pos, player);
    const acc = zeroProbs();
    for (const r of ROLLS) {
      const turns = afterStates(pos, player, r.dice);
      let best = null;
      if (!turns.length) best = afterProbs(ctx, pos, player);
      else {
        let bv = -Infinity;
        for (const t of turns) { const pr = afterProbs(ctx, t.pos, player, t.key); const v = valueOf(pr, null); if (v > bv) { bv = v; best = pr; } }
      }
      addProbs(acc, best, r.w / 36);
      yield;
    }
    return acc;
  }

  /** Janowski live/dead cube interpolation for money play. state: -1 centred, 0 I own, 1 opponent owns. */
  function janowski(p, Wv, Lv, x, state, deadOverride) {
    const dead = deadOverride !== undefined ? deadOverride : p * (Wv + Lv) - Lv;
    const TP = (Lv - 0.5) / (Wv + Lv + 0.5), CP = (Lv + 1) / (Wv + Lv + 0.5);
    let live;
    if (state === -1) live = p <= TP ? -1 : p >= CP ? 1 : -1 + 2 * (p - TP) / (CP - TP);
    else if (state === 0) live = p >= CP ? 1 : -Lv + (1 + Lv) * p / CP;
    else live = p <= TP ? -1 : -1 + (Wv + 1) * (p - TP) / (1 - TP);
    return x * live + (1 - x) * dead;
  }
  function moneyCube(p, gw, gl, x, game, player) {
    const Wv = p > 1e-9 ? (p + gw) / p : 1, Lv = 1 - p > 1e-9 ? (1 - p + gl) / (1 - p) : 1;
    const state = game.cubeOwner === -1 ? -1 : (game.cubeOwner === player ? 0 : 1);
    const jac = game.jacoby && state === -1;
    const nd = janowski(p, Wv, Lv, x, state, jac ? 2 * p - 1 : undefined);
    const dt = 2 * janowski(p, Wv, Lv, x, 1);
    return { nd, dt, dp: 1 };
  }
  /** gwr / glr: share of wins / losses that are gammons or better; bwr / blr: backgammons only. */
  function matchCube(p, gwr, glr, x, game, player, bwr, blr) {
    bwr = bwr || 0; blr = blr || 0;
    const L = game.matchLen, opp = 1 - player;
    const nMe = L - game.score[player], nOpp = L - game.score[opp];
    const M = (dMe, dOpp) => metAfter(game, player, dMe, dOpp);
    const winVal = C => (1 - gwr) * M(C, 0) + (gwr - bwr) * M(2 * C, 0) + bwr * M(3 * C, 0);
    const loseVal = C => (1 - glr) * M(0, C) + (glr - blr) * M(0, 2 * C) + blr * M(0, 3 * C);
    const can = (who, C) => !game.crawford && C < 64 && (who === 0 ? nMe : nOpp) > C;
    function ends(C, owner, noFreeMe) {
      let meAcc = owner !== 1 && can(0, C), oppAcc = owner !== 0 && can(1, C);
      let wv = winVal(C), lv = loseVal(C);
      // a cube holder who loses the match anyway at this cube level redoubles at once ("free" cube)
      if (oppAcc && nMe <= C) { lv = loseVal(2 * C); oppAcc = false; meAcc = false; }
      else if (meAcc && nOpp <= C && !noFreeMe) { wv = winVal(2 * C); meAcc = false; oppAcc = false; }
      return { wv, lv, meAcc, oppAcc };
    }
    const tpMeMemo = {}, tpOppMemo = {};
    function cubeful(q, C, owner, noFreeMe) {
      const e = ends(C, owner, noFreeMe);
      const dead = q * e.wv + (1 - q) * e.lv;
      let lowP = 0, lowV = e.lv, highP = 1, highV = e.wv;
      if (e.oppAcc) { lowP = tpMe(C); lowV = M(0, C); }
      if (e.meAcc) { highP = 1 - tpOpp(C); highV = M(C, 0); }
      let live;
      if (highP <= lowP) live = dead;
      else if (q <= lowP) live = lowV;
      else if (q >= highP) live = highV;
      else live = lowV + (highV - lowV) * (q - lowP) / (highP - lowP);
      return x * live + (1 - x) * dead;
    }
    function tpMe(C) {          // my take point when the opponent doubles C → 2C
      if (tpMeMemo[C] !== undefined) return tpMeMemo[C];
      const pass = M(0, C);
      let lo = 0, hi = 1;
      if (cubeful(0, 2 * C, 0) >= pass) hi = 0;
      else if (cubeful(1, 2 * C, 0) < pass) lo = 1;
      else for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (cubeful(m, 2 * C, 0) >= pass) hi = m; else lo = m; }
      return (tpMeMemo[C] = (lo + hi) / 2);
    }
    function tpOpp(C) {         // opponent's take point (his win chance) when I double C → 2C
      if (tpOppMemo[C] !== undefined) return tpOppMemo[C];
      const pass = M(C, 0);
      let lo = 0, hi = 1;
      if (cubeful(1, 2 * C, 1) <= pass) hi = 0;
      else if (cubeful(0, 2 * C, 1) > pass) lo = 1;
      else for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (cubeful(1 - m, 2 * C, 1) <= pass) hi = m; else lo = m; }
      return (tpOppMemo[C] = (lo + hi) / 2);
    }
    const C = game.cube || 1;
    const state = game.cubeOwner === -1 ? -1 : (game.cubeOwner === player ? 0 : 1);
    const hiV = M(C, 0), loV = M(0, C);
    const norm = v => (hiV - loV > 1e-9 ? 2 * (v - loV) / (hiV - loV) - 1 : 0);
    const dtRaw = cubeful(p, 2 * C, 1);
    let ndRaw = cubeful(p, C, state, true);
    return { nd: norm(ndRaw), dt: norm(dtRaw), dp: 1, takePoint: tpOpp(C) };
  }

  function raceInfo(game, player) {
    const pos = game.pos;
    if (!BG.isRace(pos)) return null;
    const mine = BG.pip(pos, player), his = BG.pip(pos, 1 - player);
    const leadPct = mine > 0 ? 100 * (his - mine) / mine : 0;
    const re = game.cubeOwner === player;
    return {
      pips: [mine, his], leadPct,
      rule: { double: leadPct >= (re ? 9 : 8), take: leadPct <= 12, threshold: re ? 9 : 8 },
      window: { double: re ? 0.71 : 0.68, take: 0.78 },
    };
  }

  /** Long money races: when the model is within a whisker of the line, side with the 8-9-12 rule /
   *  the classic win-probability windows (cross-check). Adjusts out.noDouble / out.doubleTake. */
  function raceNudge(out, isMatch) {
    const race = out.race, p = out.pWin, dp = out.doublePass;
    let nd = out.noDouble, dt = out.doubleTake;
    if (!race || isMatch || race.pips[0] < 30 || race.pips[1] < 30 || out.pGammonWin >= 0.01 || out.pGammonLoss >= 0.01) return;
    const ruleDouble = race.rule.double || p >= race.window.double;
    const ruleTake = race.rule.take && p <= race.window.take + 0.02;
    if (Math.abs(dt - dp) < 0.06 && (dt <= dp) !== ruleTake) { dt = ruleTake ? dp - 0.005 : dp + 0.005; race.adjusted = true; }
    const eff = Math.min(dt, dp);
    if (Math.abs(eff - nd) < 0.04 && (eff > nd) !== ruleDouble) { nd = ruleDouble ? eff - 0.005 : eff + 0.005; race.adjusted = true; }
    out.noDouble = nd; out.doubleTake = dt;
  }
  function cubeFromProbs(pr, game, player, plain) {
    const pos = game.pos;
    const p = clamp(pr.pWin, 0, 1), gw0 = clamp(pr.pGammonWin, 0, p), gl0 = clamp(pr.pGammonLoss, 0, 1 - p);
    const gw = gw0 + (pr.pBgWin || 0), gl = gl0 + (pr.pBgLoss || 0);      // backgammons count as an extra gammon's worth
    const race = raceInfo(game, player);
    const x = race ? clamp(0.55 + 0.00125 * race.pips[0], 0.6, 0.7) : 0.68;
    const isMatch = game.matchLen > 0;
    const r = isMatch
      ? matchCube(p, p > 1e-9 ? gw0 / p : 0, 1 - p > 1e-9 ? gl0 / (1 - p) : 0, x, game, player,
        p > 1e-9 ? Math.min(gw0, pr.pBgWin || 0) / p : 0, 1 - p > 1e-9 ? Math.min(gl0, pr.pBgLoss || 0) / (1 - p) : 0)
      : moneyCube(p, gw, gl, x, game, player);
    let nd = r.nd, dt = r.dt;
    const dp = r.dp;
    const can = BG.canDouble(game, player) || (game.dice == null && game.turn !== player && BG.canDouble(Object.assign({}, game, { turn: player }), player));
    const out = {
      pWin: p, pGammonWin: gw0, pGammonLoss: gl0, noDouble: nd, doubleTake: dt, doublePass: dp,
      best: 'no-double', shouldDouble: false, shouldTake: dt <= dp, tooGood: false, canDouble: can, cubeEfficiency: x,
    };
    // nothing to lose: the opponent wins the match with the cube where it is (post-Crawford trailer etc.)
    if (isMatch && can && game.matchLen - game.score[1 - player] <= (game.cube || 1)) out.freeDouble = true;
    if (race) {
      out.race = race;
      if (!plain) { raceNudge(out, isMatch); nd = out.noDouble; dt = out.doubleTake; }
    }
    if (isMatch) {      // the side being doubled: chance to win the match after a pass and after a take
      const C = game.cube || 1, hi = metAfter(game, player, C, 0), lo = metAfter(game, player, 0, C);
      out.match = { pass: 1 - hi, take: 1 - (lo + (dt + 1) / 2 * (hi - lo)) };
    }
    return verdict(out, nd, dt, dp, can);
  }
  // ---- v2: cubeful lookahead (the gnubg way) -------------------------------------------------
  // The equity of each cube action is the average over the 21 rolls of the cubeful equity of the
  // position after the roller's best play, with the cube where that action leaves it. Leaves are
  // scored with Janowski's formula; finished games exactly. Equities are in units of the cube
  // the node is played at. state: -1 centred, 0 the side on roll owns the cube, 1 the other side.
  const flipState = st => (st === -1 ? -1 : 1 - st);
  function cubeX(pos, onRoll) {
    const r = config.cubeXRace;
    return BG.isRace(pos) ? clamp(r[0] + r[1] * BG.pip(pos, onRoll), r[2], r[3]) : config.cubeXContact;
  }
  function leafCF(ctx, pos, onRoll, state, jac, key) {
    const e = cachedEval(ctx, pos, onRoll, key);
    const jacoby = jac && state === -1;
    if (pos.off[0] === 15 || pos.off[1] === 15) return jacoby ? (e.pWin > 0.5 ? 1 : -1) : e.equity;
    const p = e.pWin, gw = e.pGammonWin + (e.pBgWin || 0), gl = e.pGammonLoss + (e.pBgLoss || 0);
    const Wv = p > 1e-9 ? (p + gw) / p : 1, Lv = 1 - p > 1e-9 ? (1 - p + gl) / (1 - p) : 1;
    if (e.x === undefined) e.x = cubeX(pos, onRoll);
    return janowski(p, Wv, Lv, e.x, state, jacoby ? 2 * p - 1 : undefined);
  }
  /** cubeful equity for P, who rolls now (no double this turn), looking d plies ahead */
  /** the k most promising plays according to the cheap heuristic (move ordering for inner nodes) */
  function preselect(turns, mover, k) {
    if (!(k > 0) || turns.length <= k || !net) return turns;
    const sc = turns.map(t => heuristicEval(t.pos, 1 - mover, false).equity);
    const idx = turns.map((_, i) => i).sort((a, b) => sc[a] - sc[b]);
    return idx.slice(0, k).map(i => turns[i]);
  }
  function* cfND(ctx, pos, P, state, d, jac, inner) {
    if (d <= 0 || pos.off[0] === 15 || pos.off[1] === 15) return leafCF(ctx, pos, P, state, jac);
    const opp = 1 - P, st2 = flipState(state);
    let acc = 0;
    for (let i = 0; i < ROLLS.length; i++) {
      let turns = afterStates(pos, P, ROLLS[i].dice);
      if (inner && ctx.evalFn !== heurEval) turns = preselect(turns, P, config.cubePrune);
      let best = pos, bv;
      if (!turns.length) bv = -leafCF(ctx, pos, opp, st2, jac);
      else {
        bv = -Infinity;
        for (let j = 0; j < turns.length; j++) {
          const v = -leafCF(ctx, turns[j].pos, opp, st2, jac, turns[j].key);
          if (v > bv) { bv = v; best = turns[j].pos; }
        }
      }
      if (d > 1) bv = -(yield* cfV(ctx, best, opp, st2, d - 1, jac, true));
      acc += bv * ROLLS[i].w / 36;
      yield;
    }
    return acc;
  }
  /** cubeful equity for P on roll with the best cube action available to him */
  function* cfV(ctx, pos, P, state, d, jac, inner) {
    if (d <= 0 || pos.off[0] === 15 || pos.off[1] === 15) return leafCF(ctx, pos, P, state, jac);
    const nd = yield* cfND(ctx, pos, P, state, d, jac, inner);
    if (state === 1) return nd;
    const eff = Math.min(2 * (yield* cfND(ctx, pos, P, 1, d, jac, inner)), 1);
    return eff > nd ? eff : nd;
  }
  function verdict(out, nd, dt, dp, can) {
    out.noDouble = nd; out.doubleTake = dt; out.doublePass = dp;
    out.best = 'no-double'; out.tooGood = false; out.shouldTake = dt <= dp;
    const eff = Math.min(dt, dp);
    // ties: cash a certain win rather than play on, and never sit on a free cube
    if (eff > nd + 1e-9 || (eff >= nd - 1e-9 && (out.freeDouble || dt > dp))) out.best = dt <= dp ? 'double-take' : 'double-pass';
    else if (dt > dp && nd >= dp) out.tooGood = true;
    out.shouldDouble = !!can && out.best !== 'no-double';
    return out;
  }
  /** opts: { plies: 1|2 (default: 1, and 2 for close decisions in bear-offs), probs: cubeless rollout
   *  probabilities for `player` → adds a `rollout` block, evalFn (internal) } */
  function* analyzeCubeGen(game, player, opts) {
    opts = opts || {};
    const evalFn = opts.evalFn || bestEval;
    const ctx = makeCtx(evalFn);
    const pr = yield* preRollProbs(evalFn, game.pos, player, opts.cubelessPlies === undefined ? 1 : opts.cubelessPlies, ctx);
    const out = cubeFromProbs(pr, game, player, config.cubeModel !== 'v1');
    out.model = 'v1'; out.plies = 0;
    if (config.cubeModel !== 'v1' && !(game.matchLen > 0) && !BG.result(game.pos)) {
      const state = game.cubeOwner === -1 ? -1 : (game.cubeOwner === player ? 0 : 1);
      const jac = !!game.jacoby;
      out.formula = { noDouble: out.noDouble, doubleTake: out.doubleTake };
      let d = opts.plies || 1;
      let nd = yield* cfND(ctx, game.pos, player, state, d, jac);
      let dt = 2 * (yield* cfND(ctx, game.pos, player, 1, d, jac));
      if (!opts.plies && opts.auto2 !== false) {
        const close = Math.abs(Math.min(dt, 1) - nd) < 0.07 || Math.abs(dt - 1) < 0.09;
        // a second ply only in bear-offs, where the leaves are exact; elsewhere the 1-ply lookahead
        // (averaged with the static estimate in contact positions) measured best against rollouts
        if (close && out.race && BG.allHome(game.pos, 0) && BG.allHome(game.pos, 1)) {
          d = 2;
          nd = yield* cfND(ctx, game.pos, player, state, d, jac);
          dt = 2 * (yield* cfND(ctx, game.pos, player, 1, d, jac));
        }
      }
      if (config.cubeBlend && d === 1 && !out.race) {       // contact positions only: races are volatile and evaluated accurately
        // average with the even-ply (static) estimate: the evaluator's errors alternate with parity
        const b = config.cubeBlend;
        nd = (1 - b) * nd + b * leafCF(ctx, game.pos, player, state, jac);
        dt = (1 - b) * dt + b * 2 * leafCF(ctx, game.pos, player, 1, jac);
      }
      if (config.cubeRaceNudge && out.race) {
        out.noDouble = nd; out.doubleTake = dt; if (out.race.adjusted) delete out.race.adjusted;
        raceNudge(out, false); nd = out.noDouble; dt = out.doubleTake;
      }
      verdict(out, nd, dt, 1, out.canDouble);
      out.model = 'v2'; out.plies = d;
    }
    if (opts.probs) {
      const r = cubeFromProbs(opts.probs, game, player, true);
      out.rollout = {
        pWin: r.pWin, pGammonWin: r.pGammonWin, pGammonLoss: r.pGammonLoss,
        noDouble: r.noDouble, doubleTake: r.doubleTake, doublePass: r.doublePass,
        best: r.best, shouldDouble: r.shouldDouble, shouldTake: r.shouldTake, tooGood: r.tooGood,
        agrees: r.best === out.best && r.shouldTake === out.shouldTake,
      };
    }
    return out;
  }
  function analyzeCube(game, player, opts) { return drain(analyzeCubeGen(game, player, opts)); }

  function levelCube(game, doubler, levelId) {
    const L = LEVEL[levelId] || LEVEL.expert;
    if (config.cubeModel === 'v1') {
      let pr = drain(preRollProbs(L.best ? bestEval : heurEval, game.pos, doubler, L.cubePlies));
      if (L.cubeSigma) pr = noisyProbs(pr, L.cubeSigma);
      return { L, a: cubeFromProbs(pr, game, doubler) };
    }
    // v2: strong levels at full strength (1-ply cubeful lookahead, never the slow 2-ply);
    // weaker levels look ahead with the heuristic and misjudge the result by a level-scaled amount.
    const a = drain(analyzeCubeGen(game, doubler, { plies: L.best ? config.cubeGamePlies : 1, evalFn: L.best ? bestEval : heurEval, cubelessPlies: L.best ? 1 : 0 }));
    if (L.cubeSigma) {
      const p = noisyProbs(a, L.cubeSigma).pWin, shift = (p - a.pWin) * 2.2;
      a.pWin = p;
      if (!(game.matchLen > 0)) verdict(a, a.noDouble + shift * 0.9, a.doubleTake + 2 * shift, a.doublePass, a.canDouble);
      else Object.assign(a, cubeFromProbs(noisyProbs({ pWin: a.pWin - (p - a.pWin), pGammonWin: a.pGammonWin, pGammonLoss: a.pGammonLoss }, 0, p), game, doubler));
    }
    return { L, a };
  }
  function noisyProbs(pr, sigma, forceP) {
    const p0 = pr.pWin, p = forceP !== undefined ? forceP : clamp(p0 + sigma * clamp(gauss(), -1.6, 1.6), 0.01, 0.99);
    return {
      pWin: p, pGammonWin: p0 > 0 ? pr.pGammonWin * p / p0 : 0,
      pGammonLoss: p0 < 1 ? pr.pGammonLoss * (1 - p) / (1 - p0) : 0,
    };
  }
  /** cheap static screen: positions that cannot possibly be a double */
  function clearlyNoDouble(game, player, evalFn) {
    if (game.matchLen > 0) return false;
    // short races / bear-offs are too volatile for a static screen (19/36 on the last roll is a double)
    if (BG.isRace(game.pos) && Math.min(BG.pip(game.pos, 0), BG.pip(game.pos, 1)) < 40) return false;
    const e = evalFn(game.pos, player);
    return e.pWin < 0.56 && e.equity < 0.16;
  }
  function shouldDouble(game, player, levelId) {
    if (!BG.canDouble(game, player)) return false;
    const L0 = LEVEL[levelId] || LEVEL.expert;
    if (clearlyNoDouble(game, player, L0.best ? bestEval : heurEval)) return false;
    const { L, a } = levelCube(game, player, levelId);
    const gain = Math.min(a.doubleTake, a.doublePass) - a.noDouble;
    if (a.freeDouble && L.cubeStyle !== 'model') return L.cubeStyle === 'loose' || rnd() < 0.6;
    if (L.cubeStyle === 'naive') return a.pWin >= 0.74 || gain > 0.25;                 // doubles late, always cashes
    if (L.cubeStyle === 'loose') return (a.best !== 'no-double' && a.pWin >= 0.66) || a.pWin >= 0.80 || gain > 0.25;
    return a.shouldDouble;
  }
  function shouldTake(game, taker, levelId) {
    const { L, a } = levelCube(game, 1 - taker, levelId);
    const mine = 1 - a.pWin;
    if (L.cubeStyle === 'naive') return a.shouldTake || (mine >= 0.17 && a.doubleTake - a.doublePass < 0.35);   // takes too much
    if (L.cubeStyle === 'loose') return a.shouldTake || (mine >= 0.21 && a.doubleTake - a.doublePass < 0.2);
    return a.shouldTake;
  }

  // =====================================================================================
  // Promise client (Web Worker with main-thread fallback)
  // =====================================================================================
  function runGen(gen) {
    return new Promise((resolve, reject) => {
      function step() {
        const t0 = now();
        try {
          for (;;) {
            const r = gen.next();
            if (r.done) { resolve(r.value); return; }
            if (now() - t0 > 12) break;
          }
        } catch (e) { reject(e); return; }
        setTimeout(step, 0);
      }
      setTimeout(step, 0);
    });
  }
  const later = fn => new Promise((resolve, reject) => setTimeout(() => { try { resolve(fn()); } catch (e) { reject(e); } }, 0));
  const local = {
    chooseTurn: (pos, player, dice, levelId, game) => runGen(chooseGen(pos, player, dice, levelId, game)),
    rankTurns: (pos, player, dice, opts) => runGen(rankGen(bestEval, pos, player, dice, opts)),
    shouldDouble: (game, player, levelId) => later(() => shouldDouble(game, player, levelId)),
    shouldTake: (game, taker, levelId) => later(() => shouldTake(game, taker, levelId)),
    analyzeCube: (game, player, opts) => runGen(analyzeCubeGen(game, player, opts)),
    evaluate: (pos, onRoll) => later(() => evaluate(pos, onRoll)),
    winProb: (pos, onRoll) => later(() => winProb(pos, onRoll)),
    rollLuck: (pos, player, dice) => later(() => rollLuck(pos, player, dice)),
    rolloutBatch: (positions, onRoll, opts) => later(() => rolloutBatch(positions, onRoll, opts)),
    info: () => later(() => info()),
  };
  const METHODS = Object.keys(local);
  function info() { return { net: !!net, meta: net && net.meta ? net.meta : null, bearoff: boDist.length }; }
  function workerUrl(opts) {
    if (opts && opts.workerUrl) return opts.workerUrl;
    if (scriptUrl) { try { return new URL('ai-worker.js', scriptUrl).href; } catch (e) { /* fall through */ } }
    return 'ai-worker.js';
  }
  /** opts: { workerUrl, useWorker: false to force the main-thread path, onFallback(reason) } */
  function client(opts) {
    opts = opts || {};
    let worker = null, mode = 'local', seq = 0, dead = false;
    const pending = new Map();
    let warmed = false;
    const warm = () => { if (!warmed && opts.warmup !== false) { warmed = true; runGen(warmupGen()).catch(() => {}); } };
    function toLocal(reason) {
      if (mode === 'local') return;
      mode = 'local';
      warm();
      try { if (worker) worker.terminate(); } catch (e) { /* ignore */ }
      worker = null;
      if (opts.onFallback) { try { opts.onFallback(String(reason)); } catch (e) { /* ignore */ } }
      const jobs = Array.from(pending.values());
      pending.clear();
      for (const j of jobs) local[j.method].apply(null, j.args).then(j.resolve, j.reject);
    }
    if (opts.useWorker !== false && typeof Worker !== 'undefined' && typeof window !== 'undefined') {
      try {
        worker = new Worker(workerUrl(opts));
        mode = 'worker';
        worker.onmessage = ev => {
          const m = ev.data || {};
          if (m.type === 'ready') { api.workerReady = true; api.workerNet = !!m.net; return; }
          if (m.type === 'fatal') { toLocal(m.error || 'worker failed'); return; }
          const j = pending.get(m.id);
          if (!j) return;
          pending.delete(m.id);
          if (m.ok) j.resolve(m.result); else j.reject(new Error(m.error || 'AI worker error'));
        };
        worker.onerror = ev => { if (ev && ev.preventDefault) ev.preventDefault(); toLocal((ev && ev.message) || 'worker error'); };
      } catch (e) { worker = null; mode = 'local'; }
    }
    function call(method, args) {
      if (dead) return Promise.reject(new Error('AI client terminated'));
      if (mode === 'local') return local[method].apply(null, args);
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { method, args, resolve, reject });
        try { worker.postMessage({ id, method, args }); } catch (e) { pending.delete(id); toLocal(e); local[method].apply(null, args).then(resolve, reject); }
      });
    }
    if (mode === 'local') warm();
    const api = {
      workerReady: false, workerNet: false,
      get mode() { return mode; },
      terminate() {
        dead = true;
        try { if (worker) worker.terminate(); } catch (e) { /* ignore */ }
        worker = null;
        for (const j of pending.values()) j.reject(new Error('AI client terminated'));
        pending.clear();
      },
    };
    METHODS.forEach(m => { api[m] = function () { return call(m, Array.prototype.slice.call(arguments)); }; });
    return api;
  }

  /** Bear-off database in small steps (fewest checkers first, so every step is cheap). */
  function* warmupGen() {
    const c = [0, 0, 0, 0, 0, 0];
    for (let total = 1; total <= 15; total++) {
      // enumerate all ways to put `total` checkers on 6 points
      const rec = function* (i, left) {
        if (i === 5) { c[5] = left; boGet(c[0] | (c[1] << 4) | (c[2] << 8) | (c[3] << 12) | (c[4] << 16) | (c[5] << 20)); yield; return; }
        for (let k = left; k >= 0; k--) { c[i] = k; yield* rec(i + 1, left - k); }   // low points first: dependencies are ready
      };
      yield* rec(0, total);
    }
  }
  /** Build the bear-off database up front (the worker does this while idle). */
  function warmup() {
    const s = new Int8Array(26);
    s[6] = 5; s[5] = 4; s[4] = 3; s[3] = 3;
    boGet(boKey(s));
    return boDist.length;
  }

  return {
    LEVELS, OPENING_BOOK, config,
    evaluate, winProb, chooseTurn, rankTurns, shouldDouble, shouldTake, analyzeCube, client,
    rollLuck, rolloutBatch, setNet, hasNet: () => !!net, getNet: () => net, info, warmup, makePlayer,
    heuristicEvaluate: (pos, onRoll) => publicEval(heurEval(pos, onRoll)),
    setRandom: fn => { rnd = fn || Math.random; },
    _methods: METHODS,
    _dispatch: {
      chooseTurn, rankTurns, shouldDouble, shouldTake, analyzeCube, evaluate, winProb, rollLuck, rolloutBatch, info,
    },
    _internals: {
      W, GW, BW, bgFlags, NS, NW, NG, NWT, NGT, X, GXA, GXB, FA, FB, GA, GB, A, B, fillBoards, rearmost, sideFeatures, gammonFeatures, raceTerm,
      contactEval, raceEval, heurEval, bestEval, boGet, boKey, boDist, boMean, boWin, keith, kleinman, metAfter,
      afterStates, outcomeWeights, valueOf, shots, resetBlind: () => { WBlind = null; }, ROLLS, LEVEL, rankGen, drain, exactResult,
      getShots: () => [shotCnt, shotLoss], cubeFromProbs,
    },
  };
});
