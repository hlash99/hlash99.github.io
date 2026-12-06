/* Verify net.js against the trainer's evaluator + sanity/speed checks.  node tools/train_verify.js <ckpt> [net.js path] */
'use strict';
const fs = require('fs'), path = require('path');
const BG = require('../engine.js'), C = require('./train_core.js');
const ck = process.argv[2], netPath = process.argv[3] || path.join(__dirname, '..', 'net.js');
const N = require(path.resolve(netPath));
const meta = JSON.parse(fs.readFileSync(ck + '.json', 'utf8'));
const f = new Float32Array(new Uint8Array(fs.readFileSync(ck + '.bin')).buffer);
const P = C.createPlayer(Float64Array.from(f), meta.Hc, meta.Hr);
P.bo = N._boEval;
const rnd = C.rng(99), on = new Int8Array(26), ot = new Int8Array(26), y = new Float64Array(5);
let maxd = 0, n = 0, nBo = 0, boDiff = 0, bad = 0;
const sample = [];
for (let g = 0; g < 400; g++) {
  let pos = BG.newPosition(), p = 0;
  for (let ply = 0; ply < 300; ply++) {
    const r = BG.result(pos);
    const e = N.evaluate(pos, p);
    if (r) { const exp = (r.winner === p ? 1 : -1) * r.mult; if (e.equity !== exp) { bad++; console.log('terminal wrong', e, r); } break; }
    for (const k of ['pWin', 'pGammonWin', 'pGammonLoss']) if (!(e[k] >= 0 && e[k] <= 1)) bad++;
    const eq2 = 2 * e.pWin - 1 + e.pGammonWin - e.pGammonLoss + e.pBgWin - e.pBgLoss;
    if (Math.abs(eq2 - e.equity) > 1e-9) bad++;
    C.fromPos(pos, p, on, ot);
    const te = P.evalOnRoll(on, ot, y);
    const home = BG.isRace(pos) && BG.allHome(pos, 0) && BG.allHome(pos, 1);
    if (home) { nBo++; boDiff += Math.abs(e.pWin - y[0]); }
    else if (on[0] === 0 && ot[0] === 0) { // no clamps active except ordering
      const d = Math.abs(e.pWin - y[0]); if (d > maxd) maxd = d; n++;
    }
    if (sample.length < 20000) sample.push([pos, p]);
    const d1 = 1 + Math.floor(rnd() * 6), d2 = 1 + Math.floor(rnd() * 6);
    const turns = BG.legalTurns(pos, p, [d1, d2]);
    if (turns.length) { // mostly greedy so positions look like real games
      let best = turns[0], be = Infinity;
      if (rnd() < 0.8) for (const t of turns) { const v = N.evaluate(t.pos, 1 - p).equity; if (v < be) { be = v; best = t; } }
      else best = turns[Math.floor(rnd() * turns.length)];
      pos = best.pos;
    }
    p = 1 - p;
  }
}
console.log('net.js vs trainer pWin: max abs diff', maxd.toExponential(2), 'over', n, 'positions; invariant violations', bad);
console.log('bear-off positions:', nBo, 'mean |table - raceNet| pWin', (boDiff / Math.max(1, nBo)).toFixed(4));
N.warmup();
let t0 = process.hrtime.bigint(), s = 0; const REP = 10;
for (let r = 0; r < REP; r++) for (const [pos, p] of sample) s += N.evaluate(pos, p).equity;
const us = Number(process.hrtime.bigint() - t0) / 1e3 / (REP * sample.length);
console.log('evaluate speed:', us.toFixed(2), 'us/call over', sample.length, 'positions; file', (fs.statSync(netPath).size / 1024).toFixed(1), 'KB; meta', JSON.stringify(N.meta).slice(0, 120));
