/* Head-to-head of two evaluators at equal plies with duplicate dice (each dice sequence played twice,
 * sides swapped). Usage: node tools/bench_nets.js [games=1000] [plies=1]   → ppg for wnet.js vs net.js */
const BG = require('../engine.js'), AI = require('../ai.js'), TD = require('../net.js'), W = require('../wnet.js');
const games = +process.argv[2] || 1000, plies = +process.argv[3] || 1;
const A = AI.makePlayer({ evaluator: W, plies }), B = AI.makePlayer({ evaluator: TD, plies });
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function play(p0, p1, seed) {
  const r = rng(seed), die = () => 1 + Math.floor(r() * 6);
  let pos = BG.newPosition(), a, b; do { a = die(); b = die(); } while (a === b);
  let turn = a > b ? 0 : 1, dice = [a, b];
  for (;;) {
    const t = (turn === 0 ? p0 : p1).chooseTurn(pos, turn, dice);
    if (t) pos = t.pos;
    const res = BG.result(pos); if (res) return res.winner === 0 ? res.mult : -res.mult;
    turn = 1 - turn; dice = [die(), die()];
  }
}
let sum = 0, sq = 0, n = 0, wins = 0; const t0 = Date.now();
for (let g = 0; g < games / 2; g++) {
  const x = play(A, B, 1000 + g), y = -play(B, A, 1000 + g), pair = (x + y) / 2;
  sum += pair; sq += pair * pair; n++; wins += (x > 0) + (y > 0);
}
const mean = sum / n, se = Math.sqrt((sq / n - mean * mean) / n);
console.log(`wildbg vs TD net, ${plies}-ply, ${n * 2} games: ppg ${mean >= 0 ? '+' : ''}${mean.toFixed(3)} ±${se.toFixed(3)}  win ${(100 * wins / (2 * n)).toFixed(1)}%  [${((Date.now() - t0) / 1000).toFixed(0)}s]`);
