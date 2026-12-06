/* Self-consistency of a checkpoint: |0-ply equity - 1-ply lookahead equity| on self-play positions, by position class.
 * A proxy for evaluation error (and a map of blind spots).  node tools/train_consist.js <ckpt> [games=300] */
'use strict';
const fs = require('fs');
const C = require('./train_core.js');
const ck = process.argv[2], games = +(process.argv[3] || 300);
const meta = JSON.parse(fs.readFileSync(ck + '.json', 'utf8'));
const f = new Float32Array(new Uint8Array(fs.readFileSync(ck + '.bin')).buffer);
const P = C.createPlayer(Float64Array.from(f), meta.Hc, meta.Hr);
try { P.bo = require('../net.js')._boEval; } catch (e) {}
const mg = C.createMoveGen(), mg2 = C.createMoveGen(), rnd = C.rng(4242);
const A = new Int8Array(26), B = new Int8Array(26), y = new Float64Array(5);
const hi = a => { if (a[25]) return 25; for (let i = 24; i >= 1; i--) if (a[i]) return i; return 0; };
const back = a => { let n = a[25]; for (let i = 19; i <= 24; i++) n += a[i]; return n; };
function lookahead(a, b) { // equity for side a on roll, averaged over 21 rolls with best 1-ply reply
  let tot = 0;
  for (let d1 = 1; d1 <= 6; d1++) for (let d2 = 1; d2 <= d1; d2++) {
    const w = d1 === d2 ? 1 : 2, n = mg2.generate(a, b, d1, d2);
    let e;
    if (n === 0) e = -P.evalOnRoll(b, a, y);
    else {
      let won = false;
      if (a[0] >= 11) for (let c = 0; c < n; c++) if (mg2.pool[c * 52] === 15) { won = true; break; }
      if (won) e = C.lossMult(b);
      else { P.choose(mg2.pool, n, a, b); e = -C.equityOf(P.yBest); }
    }
    tot += w * e;
  }
  return tot / 36;
}
const cats = {};
const add = (c, d) => { const o = cats[c] || (cats[c] = { n: 0, s: 0, s2: 0, big: 0 }); o.n++; o.s += Math.abs(d); o.s2 += d * d; if (Math.abs(d) > 0.15) o.big++; };
for (let g = 0; g < games; g++) {
  C.startSide(A); C.startSide(B);
  let first = true;
  for (let ply = 0; ply < 500; ply++) {
    const ha = hi(A), hb = hi(B), race = ha < 25 && hb < 25 && ha + hb < 25;
    if (race && ha <= 6 && hb <= 6) break; // exact table from here
    if (ply > 0 && rnd() < 0.5) {
      const d = P.evalOnRoll(A, B, y) - lookahead(A, B);
      let c;
      if (race) c = 'race (not both home)';
      else if (A[25] || B[25]) c = 'contact: checker on bar';
      else if (A[0] > 0 || B[0] > 0) c = 'contact: during bear-off';
      else if (back(A) >= 4 || back(B) >= 4) c = 'contact: 4+ checkers back (back game / deep anchors)';
      else if (back(A) === 0 || back(B) === 0) c = 'contact: one side escaped (holding / bear-in vs anchor)';
      else c = 'contact: other (opening / middle game)';
      add(c, d); add('ALL', d);
    }
    let d1 = 1 + ((rnd() * 6) | 0), d2 = 1 + ((rnd() * 6) | 0);
    if (first) { while (d1 === d2) d2 = 1 + ((rnd() * 6) | 0); first = false; }
    const n = mg.generate(A, B, d1, d2);
    if (n === 0) { for (let i = 0; i < 26; i++) { const t = A[i]; A[i] = B[i]; B[i] = t; } continue; }
    let won = false;
    if (A[0] >= 11) for (let c = 0; c < n; c++) if (mg.pool[c * 52] === 15) { won = true; break; }
    if (won) break;
    const bi = P.choose(mg.pool, n, A, B), o = bi * 52;
    for (let i = 0; i < 26; i++) { B[i] = mg.pool[o + i]; A[i] = mg.pool[o + 26 + i]; }
  }
}
console.log('0-ply vs 1-ply lookahead equity gap,', ck);
for (const c of Object.keys(cats).sort()) { const o = cats[c]; console.log(c.padEnd(58), 'n', String(o.n).padStart(6), ' mean|d|', (o.s / o.n).toFixed(4), ' rms', Math.sqrt(o.s2 / o.n).toFixed(4), ' >0.15:', (100 * o.big / o.n).toFixed(1) + '%'); }
