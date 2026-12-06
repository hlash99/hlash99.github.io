/* Validate the fast move generator against BG.legalTurns on random-play positions. */
'use strict';
const BG = require('../engine.js');
const C = require('./train_core.js');
const mg = C.createMoveGen();
const rnd = C.rng(12345);
const on = new Int8Array(26), ot = new Int8Array(26);
let checked = 0, bad = 0, maxC = 0, races = 0;
const N = +process.argv[2] || 20000;
while (checked < N) {
  let pos = BG.newPosition(), p = 0;
  for (let ply = 0; ply < 400 && !BG.result(pos); ply++) {
    const d1 = 1 + Math.floor(rnd() * 6), d2 = 1 + Math.floor(rnd() * 6);
    const turns = BG.legalTurns(pos, p, [d1, d2]);
    C.fromPos(pos, p, on, ot);
    // round trip + isRace
    if (BG.key(C.toPos(on, ot, p)) !== BG.key(pos)) { bad++; console.log('roundtrip mismatch'); }
    if (C.isRace(on, ot) !== BG.isRace(pos)) { bad++; console.log('isRace mismatch', BG.key(pos)); }
    if (BG.isRace(pos)) races++;
    const n = mg.generate(on, ot, d1, d2);
    if (n > maxC) maxC = n;
    const a = new Set(turns.map(t => t.key));
    const b = new Set();
    for (let c = 0; c < n; c++) {
      const cm = mg.pool.subarray(c * 52, c * 52 + 26), co = mg.pool.subarray(c * 52 + 26, c * 52 + 52);
      b.add(BG.key(C.toPos(cm, co, p)));
    }
    let ok = a.size === b.size && b.size === n;
    if (ok) for (const k of a) if (!b.has(k)) { ok = false; break; }
    if (!ok) { bad++; if (bad < 5) console.log('MISMATCH', BG.key(pos), 'p', p, d1, d2, 'engine', a.size, 'fast', n, b.size); }
    checked++;
    if (turns.length) {
      // bias toward varied positions: random choice
      pos = turns[Math.floor(rnd() * turns.length)].pos;
      const r = BG.result(pos);
      if (r) { const l = new Int8Array(26), wn = new Int8Array(26); C.fromPos(pos, 1 - r.winner, l, wn); if (C.lossMult(l) !== r.mult) { bad++; console.log('mult mismatch'); } }
    }
    p = 1 - p;
  }
}
console.log('checked', checked, 'positions; mismatches', bad, '; max candidates', maxC, '; race positions', races);
