/* TD(lambda) self-play trainer for BGNet. Parallel: each worker plays on a private weight copy and
 * merges its per-game delta into a SharedArrayBuffer (Hogwild-style, synced once per game).
 * usage: node tools/train.js --name run --hc 160 --hr 64 --workers 10 --minutes 60 --a0 0.1 --a1 0.01 --l0 0.7 --l1 0.3 [--ce 1] [--init ckpt/x] */
'use strict';
const { Worker, isMainThread, workerData, parentPort } = require('worker_threads');
const fs = require('fs'), path = require('path');
const C = require('./train_core.js');
const MAXPLY = 600;

if (isMainThread) {
  const args = {};
  for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
  const name = args.name || 'run', Hc = +(args.hc || 160), Hr = +(args.hr || 64);
  const nW = +(args.workers || 10), minutes = +(args.minutes || 60);
  const a0 = +(args.a0 || 0.1), a1 = +(args.a1 || 0.01), l0 = +(args.l0 || 0.7), l1 = +(args.l1 || 0.3);
  const ce = +(args.ce || 0), ckEvery = +(args.ckpt || 3) * 60e3;
  const N = C.netSize(Hc) + C.netSize(Hr);
  const sab = new SharedArrayBuffer(N * 8), shared = new Float64Array(sab);
  const ctrlS = new SharedArrayBuffer(8 * 4), ctrl = new Float64Array(ctrlS);
  const cntS = new SharedArrayBuffer(4 * 2 * nW), cnt = new Int32Array(cntS);
  let games0 = 0;
  const dir = path.join(__dirname, 'ckpt');
  fs.mkdirSync(dir, { recursive: true });
  if (args.init) {
    const f = new Float32Array(new Uint8Array(fs.readFileSync(args.init + '.bin')).buffer);
    const meta = JSON.parse(fs.readFileSync(args.init + '.json', 'utf8'));
    if (f.length !== N || meta.Hc !== Hc) throw new Error('init size mismatch');
    shared.set(f); games0 = meta.games || 0;
  } else {
    const r = C.rng(+(args.seed || 777));
    for (let i = 0; i < N; i++) shared[i] = (r() - 0.5) * 0.2;
  }
  ctrl[0] = a0; ctrl[1] = l0; ctrl[2] = 0;
  const t0 = Date.now(), total = minutes * 60e3;
  const workers = [];
  for (let i = 0; i < nW; i++) workers.push(new Worker(__filename, { workerData: { sab, ctrlS, cntS, id: i, Hc, Hr, ce, useBo: +(args.bo || 0), seed: (Date.now() ^ (i * 7919 + 13)) | 0 } }));
  const gamesNow = () => { let g = 0; for (let i = 0; i < nW; i++) g += Atomics.load(cnt, i * 2); return g; };
  const save = tag => {
    const g = games0 + gamesNow();
    const f = Float32Array.from(shared);
    const meta = { name, Hc, Hr, nin: C.NIN, nout: C.NOUT, games: g, minutes: (Date.now() - t0) / 60e3, alpha: ctrl[0], lambda: ctrl[1], ce };
    for (const t of [tag, 'latest']) {
      fs.writeFileSync(path.join(dir, name + '_' + t + '.bin'), Buffer.from(f.buffer));
      fs.writeFileSync(path.join(dir, name + '_' + t + '.json'), JSON.stringify(meta));
    }
    return g;
  };
  let lastCk = Date.now(), ckN = 0, lastG = 0, lastT = Date.now();
  const timer = setInterval(() => {
    const el = Date.now() - t0, fr = Math.min(1, el / total);
    ctrl[0] = a0 * Math.pow(a1 / a0, fr);
    ctrl[1] = l0 + (l1 - l0) * fr;
    if (Date.now() - lastCk >= ckEvery || fr >= 1) {
      lastCk = Date.now();
      const g = save(String(++ckN).padStart(3, '0'));
      let pl = 0; for (let i = 0; i < nW; i++) pl += Atomics.load(cnt, i * 2 + 1);
      console.log(`[${(el / 60e3).toFixed(1)}m] ckpt ${ckN} games ${g} (${((g - games0 - lastG) / ((Date.now() - lastT) / 1e3)).toFixed(0)}/s) avg plies ${(pl / Math.max(1, g - games0)).toFixed(1)} alpha ${ctrl[0].toFixed(4)} lambda ${ctrl[1].toFixed(2)}`);
      lastG = g - games0; lastT = Date.now();
    }
    if (fr >= 1) {
      ctrl[2] = 1; clearInterval(timer);
      setTimeout(() => { save('final'); process.exit(0); }, 1500);
    }
  }, 2000);
  process.on('SIGTERM', () => { save('final'); process.exit(0); });
  process.on('SIGINT', () => { save('final'); process.exit(0); });
} else {
  const { sab, ctrlS, cntS, id, Hc, Hr, ce, seed } = workerData;
  const shared = new Float64Array(sab), ctrl = new Float64Array(ctrlS), cnt = new Int32Array(cntS);
  const N = shared.length;
  const local = new Float64Array(N), snap = new Float64Array(N);
  local.set(shared); snap.set(shared);
  const P = C.createPlayer(local, Hc, Hr);
  if (workerData.useBo) { const BN = require('../net.js'); BN.warmup(); P.bo = BN._boEval; }
  const mg = C.createMoveGen(), pool = mg.pool;
  const rnd = C.rng(seed);
  const X = new Float32Array(MAXPLY * C.NIN), V = new Float64Array(MAXPLY * C.NOUT), R = new Uint8Array(MAXPLY);
  const A = new Int8Array(26), B = new Int8Array(26);
  const SC = C.makeScratch(Hc), SR = C.makeScratch(Hr);
  const xt = new Float64Array(C.NIN), g = new Float64Array(C.NOUT), tg = new Float64Array(C.NOUT);
  const NIN = C.NIN, NOUT = C.NOUT;

  function playGame() {
    C.startSide(A); C.startSide(B);
    C.encode(A, B, xt); X.set(xt, 0); R[0] = 0;
    let T = 1, first = true, mult = 0, exact = false;
    for (;;) {
      let d1 = 1 + ((rnd() * 6) | 0), d2 = 1 + ((rnd() * 6) | 0);
      if (first) { while (d1 === d2) d2 = 1 + ((rnd() * 6) | 0); first = false; }
      let n = mg.generate(A, B, d1, d2);
      if (n === 0) { for (let i = 0; i < 26; i++) { pool[i] = A[i]; pool[26 + i] = B[i]; } n = 1; }
      else if (A[0] >= 11) {
        let won = false;
        for (let c = 0; c < n; c++) if (pool[c * 52] === 15) { won = true; break; }
        if (won) { mult = C.lossMult(B); break; }
      }
      const bi = P.choose(pool, n, A, B);
      if (P.homeBest || T >= MAXPLY) { exact = true; break; } // exact table value, or bootstrap cut-off for an endless game // both sides home: exact table value ends the game
      X.set(P.xBest, T * NIN); R[T] = P.raceBest ? 1 : 0;
      for (let k = 0; k < NOUT; k++) V[T * NOUT + k] = P.yBest[k];
      T++;
      const o = bi * 52;
      for (let i = 0; i < 26; i++) { B[i] = pool[o + i]; A[i] = pool[o + 26 + i]; }
    }
    // terminal: side on roll (B's owner after the winning move = the loser) loses `mult`
    const alpha = ctrl[0], lambda = ctrl[1];
    if (exact) for (let k = 0; k < NOUT; k++) g[k] = P.yBest[k];
    else { g[0] = 0; g[1] = 0; g[2] = 0; g[3] = mult >= 2 ? 1 : 0; g[4] = mult >= 3 ? 1 : 0; }
    for (let t = T - 1; t >= 0; t--) {
      // g = blended return of position t+1 (its on-roll perspective) -> flip for t
      tg[0] = 1 - g[0]; tg[1] = g[3]; tg[2] = g[4]; tg[3] = g[1]; tg[4] = g[2];
      for (let i = 0; i < NIN; i++) xt[i] = X[t * NIN + i];
      if (R[t]) C.trainStep(P.netR, xt, tg, alpha, ce, SR); else C.trainStep(P.netC, xt, tg, alpha, ce, SC);
      if (t > 0) for (let k = 0; k < NOUT; k++) g[k] = (1 - lambda) * V[t * NOUT + k] + lambda * tg[k];
    }
    return T;
  }
  while (ctrl[2] === 0) {
    const T = playGame();
    for (let i = 0; i < N; i++) { const v = shared[i] + (local[i] - snap[i]); shared[i] = v; local[i] = v; snap[i] = v; }
    Atomics.add(cnt, id * 2, 1); Atomics.add(cnt, id * 2 + 1, T);
  }
}
