/* Evaluate checkpoints.
 *   node tools/train_eval.js match <ckptA|random> <ckptB|random> [games=4000] [threads=6]
 *   node tools/train_eval.js openings <ckpt>
 * ckpt = path prefix without .bin/.json (e.g. tools/ckpt/run_latest) */
'use strict';
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const fs = require('fs'), path = require('path');
const C = require('./train_core.js');

function loadPlayer(p) {
  if (p === 'random') return null;
  const meta = JSON.parse(fs.readFileSync(p + '.json', 'utf8'));
  const f = new Float32Array(new Uint8Array(fs.readFileSync(p + '.bin')).buffer);
  const P = C.createPlayer(Float64Array.from(f), meta.Hc, meta.Hr);
  P.meta = meta;
  if (!process.env.NOBO) { try { const BN = require('../net.js'); if (BN._boEval) P.bo = BN._boEval; } catch (e) {} }
  return P;
}

function playMatch(pa, pb, games, seed) {
  const players = [loadPlayer(pa), loadPlayer(pb)];
  const mg = C.createMoveGen(), pool = mg.pool, rnd = C.rng(seed);
  const A = new Int8Array(26), B = new Int8Array(26);
  let pts = 0, wins = 0, gam = [0, 0], bg = [0, 0], plies = 0;
  for (let gme = 0; gme < games; gme++) {
    C.startSide(A); C.startSide(B);
    let turn = gme & 1, first = true;
    for (;;) {
      let d1 = 1 + ((rnd() * 6) | 0), d2 = 1 + ((rnd() * 6) | 0);
      if (first) { while (d1 === d2) d2 = 1 + ((rnd() * 6) | 0); first = false; }
      const n = mg.generate(A, B, d1, d2);
      plies++;
      if (n === 0) { for (let i = 0; i < 26; i++) { const t = A[i]; A[i] = B[i]; B[i] = t; } turn = 1 - turn; continue; }
      let won = false;
      if (A[0] >= 11) for (let c = 0; c < n; c++) if (pool[c * 52] === 15) { won = true; break; }
      if (won) {
        const m = C.lossMult(B);
        pts += turn === 0 ? m : -m; if (turn === 0) wins++;
        if (m >= 2) gam[turn]++; if (m >= 3) bg[turn]++;
        break;
      }
      const P = players[turn];
      const bi = P ? P.choose(pool, n, A, B) : (rnd() * n) | 0;
      const o = bi * 52;
      for (let i = 0; i < 26; i++) { B[i] = pool[o + i]; A[i] = pool[o + 26 + i]; }
      turn = 1 - turn;
    }
  }
  return { pts, wins, gam, bg, games, plies };
}

if (!isMainThread) {
  parentPort.postMessage(playMatch(workerData.a, workerData.b, workerData.games, workerData.seed));
} else {
  const mode = process.argv[2];
  if (mode === 'match') {
    const a = process.argv[3], b = process.argv[4], games = +(process.argv[5] || 4000), th = +(process.argv[6] || 6);
    const per = Math.ceil(games / th / 2) * 2;
    let done = 0; const tot = { pts: 0, wins: 0, gam: [0, 0], bg: [0, 0], games: 0, plies: 0 };
    for (let i = 0; i < th; i++) {
      const w = new Worker(__filename, { workerData: { a, b, games: per, seed: 1000003 * (i + 1) + (Date.now() & 0xffff) } });
      w.on('message', r => {
        tot.pts += r.pts; tot.wins += r.wins; tot.games += r.games; tot.plies += r.plies;
        for (let k = 0; k < 2; k++) { tot.gam[k] += r.gam[k]; tot.bg[k] += r.bg[k]; }
        if (++done === th) {
          const se = 1.3 / Math.sqrt(tot.games);
          console.log(`${path.basename(a)} vs ${path.basename(b)}: ${tot.games} games, ppg ${(tot.pts / tot.games).toFixed(3)} (+-${(2 * se).toFixed(3)}), win ${(100 * tot.wins / tot.games).toFixed(1)}%, gammons ${tot.gam[0]}/${tot.gam[1]}, bg ${tot.bg[0]}/${tot.bg[1]}, plies/game ${(tot.plies / tot.games).toFixed(1)}`);
        }
      });
    }
  } else if (mode === 'openings') {
    const BG = require('../engine.js');
    const P = loadPlayer(process.argv[3]);
    const theory = {
      '2-1': ['13/11 6/5', '24/23 13/11'], '3-1': ['8/5 6/5'], '4-1': ['24/23 13/9', '13/9 6/5'], '5-1': ['24/23 13/8', '13/8 6/5'],
      '6-1': ['13/7 8/7'], '3-2': ['24/21 13/11', '13/11 13/10'], '4-2': ['8/4 6/4'], '5-2': ['24/22 13/8', '13/11 13/8'],
      '6-2': ['24/18 13/11', '24/16'], '4-3': ['24/20 13/10', '24/21 13/9', '13/10 13/9'], '5-3': ['8/3 6/3'],
      '6-3': ['24/18 13/10', '24/15'], '5-4': ['24/20 13/8', '13/9 13/8'], '6-4': ['24/14', '24/18 13/9', '8/2 6/2'], '6-5': ['24/13'],
    };
    const norm = s => s.split(' ').sort().join(' ');
    const on = new Int8Array(26), ot = new Int8Array(26), y = new Float64Array(5);
    let ok = 0;
    const pos = BG.newPosition();
    C.fromPos(pos, 0, on, ot);
    console.log('start position equity (on roll):', P.evalOnRoll(on, ot, y).toFixed(3), 'pWin', y[0].toFixed(3), 'gW', y[1].toFixed(3), 'gL', y[3].toFixed(3));
    for (let a = 2; a <= 6; a++) for (let b = 1; b < a; b++) {
      const turns = BG.legalTurns(pos, 0, [a, b]);
      const sc = turns.map(t => { C.fromPos(t.pos, 1, on, ot); return { t, e: -P.evalOnRoll(on, ot, y) }; }).sort((u, v) => v.e - u.e);
      // collapse e.g. 24/18 18/13 -> 24/13 for comparison
      const fmt = t => {
        let ms = t.moves.map(m => [BG.pointNo(0, m.from), BG.pointNo(0, m.to)]);
        if (ms.length === 2) { if (ms[0][1] === ms[1][0]) ms = [[ms[0][0], ms[1][1]]]; else if (ms[1][1] === ms[0][0]) ms = [[ms[1][0], ms[0][1]]]; }
        return norm(ms.map(m => m[0] + '/' + m[1]).join(' '));
      };
      const best = fmt(sc[0].t), th = theory[a + '-' + b].map(norm);
      const hit = th.includes(best); if (hit) ok++;
      console.log(`${a}-${b}: ${best.padEnd(14)} (${sc[0].e.toFixed(3)})  2nd ${fmt(sc[1].t).padEnd(14)} (${sc[1].e.toFixed(3)})  ${hit ? 'OK' : 'theory: ' + th.join(' | ')}`);
    }
    console.log('openings matching accepted plays:', ok, '/ 15');
  }
}
