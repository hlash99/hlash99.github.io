/* node tools/test_ai.js — tests for ai.js (heuristic path forced; the net path is tested with a fake net). */
'use strict';
process.env.BGAI_NO_NET = '1';
const assert = require('assert');
const BG = require('../engine.js');
const AI = require('../ai.js');
const { mulberry32 } = require('./bench.js');

let nTests = 0;
const section = (name, fn) => { fn(); nTests++; console.log('ok  ' + name); };
const E = () => ({ pts: new Array(24).fill(0), bar: [0, 0], off: [0, 0] });
/** build a position from own-point maps: P({6:5, 8:3}, {6:5}) → player 0 / player 1 checkers; rest borne off */
function P(mine, his, extra) {
  const q = E(); let n0 = 0, n1 = 0;
  for (const k in mine) { if (k === 'bar') { q.bar[0] = mine[k]; } else q.pts[BG.idxOf(0, +k)] = mine[k]; n0 += mine[k]; }
  for (const k in his) { if (k === 'bar') { q.bar[1] = his[k]; } else q.pts[BG.idxOf(1, +k)] = -his[k]; n1 += his[k]; }
  q.off = [15 - n0, 15 - n1];
  return Object.assign(q, extra || {});
}
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ' expected ' + b + ' ± ' + eps + ', got ' + a);
const fmt = (p, d, t) => BG.formatTurn(p, d, t.moves);
function checkShape(e) {
  for (const k of ['pWin', 'pGammonWin', 'pGammonLoss', 'equity']) assert.ok(Number.isFinite(e[k]), k + ' finite');
  assert.ok(e.pWin >= 0 && e.pWin <= 1); assert.ok(e.pGammonWin >= 0 && e.pGammonWin <= e.pWin + 1e-9);
  assert.ok(e.pGammonLoss >= 0 && e.pGammonLoss <= 1 - e.pWin + 1e-9); assert.ok(e.equity >= -3 && e.equity <= 3);
}
function moneyGame(pos, turn, o) { const g = BG.newGame(o || {}); g.pos = pos; g.turn = turn; return g; }

AI.setRandom(mulberry32(42));
assert.strictEqual(AI.hasNet(), false);

section('levels', () => {
  assert.deepStrictEqual(AI.LEVELS.map(l => l.id), ['beginner', 'casual', 'intermediate', 'advanced', 'expert']);
  for (const l of AI.LEVELS) assert.ok(l.name && l.blurb);
});

section('evaluate: shape, symmetry, terminal positions', () => {
  const s = BG.newPosition();
  const a = AI.evaluate(s, 0), b = AI.evaluate(s, 1);
  checkShape(a); near(a.pWin, b.pWin, 1e-9); assert.ok(a.pWin > 0.5 && a.pWin < 0.6, 'on roll is a small favourite');
  near(a.equity, 2 * a.pWin - 1 + a.pGammonWin - a.pGammonLoss + (a.pBgWin || 0) - (a.pBgLoss || 0), 1e-9);
  assert.ok((a.pBgWin || 0) <= a.pGammonWin && (a.pBgLoss || 0) <= a.pGammonLoss, 'backgammons are a subset of gammons');
  near(AI.winProb(s, 0), a.pWin, 1e-12); near(AI.winProb(s, 1), 1 - a.pWin, 1e-12);
  // flip invariance
  const q = P({ 6: 4, 5: 3, 8: 3, 13: 3, 24: 2 }, { 6: 5, 4: 2, 8: 3, 13: 4, 22: 1 });
  near(AI.evaluate(q, 0).equity, AI.evaluate(BG.flip(q), 1).equity, 1e-9);
  near(AI.evaluate(q, 1).equity, AI.evaluate(BG.flip(q), 0).equity, 1e-9);
  // game over: single, gammon, backgammon, both perspectives
  let t = P({}, { 3: 2 }); let e = AI.evaluate(t, 1);
  assert.deepStrictEqual([e.pWin, e.equity], [0, -1]); assert.strictEqual(AI.evaluate(t, 0).equity, 1);
  t = P({}, { 3: 15 }); e = AI.evaluate(t, 0); assert.strictEqual(e.equity, 2); assert.strictEqual(e.pGammonWin, 1);
  assert.strictEqual(AI.evaluate(t, 1).equity, -2); assert.strictEqual(AI.evaluate(t, 1).pGammonLoss, 1);
  t = P({}, { 3: 14, 22: 1 }); assert.strictEqual(AI.evaluate(t, 0).equity, 3); assert.strictEqual(AI.evaluate(t, 1).equity, -3);
  assert.strictEqual(AI.winProb(t, 1), 1);
});

section('bear-off database', () => {
  const I = AI._internals;
  const s = new Int8Array(26);
  s[6] = 1; let d = I.boDist[I.boGet(I.boKey(s))]; near(d[1], 27 / 36, 1e-6, 'one checker on the 6pt');
  s[6] = 2; d = I.boDist[I.boGet(I.boKey(s))]; near(d[1], 4 / 36, 1e-6, 'two checkers on the 6pt');
  s[6] = 0; s[1] = 2; d = I.boDist[I.boGet(I.boKey(s))]; near(d[1], 1, 1e-6);
  s[1] = 3; d = I.boDist[I.boGet(I.boKey(s))]; near(d[1], 6 / 36, 1e-6); near(d[2], 30 / 36, 1e-6);
  // on roll with a checker on the 1pt always wins; 2 on the 6pt vs 1 on the 1pt wins only with 3-3..6-6
  near(AI.evaluate(P({ 1: 1 }, { 1: 1 }), 0).pWin, 1, 1e-6);
  near(AI.evaluate(P({ 6: 2 }, { 1: 1 }), 0).pWin, 4 / 36, 1e-6);
  near(AI.evaluate(P({ 6: 2 }, { 1: 1 }), 1).pWin, 1, 1e-6);
  // gammon in a bear-off: I have 1 checker left on the 1pt, he has all 15 at home → certain gammon on roll
  const g = AI.evaluate(P({ 1: 1 }, { 6: 5, 5: 5, 4: 5 }), 0); near(g.pGammonWin, 1, 1e-6); near(g.equity, 2, 1e-6);
  // ... and none once he has borne a checker off
  near(AI.evaluate(P({ 1: 1 }, { 6: 5, 5: 5, 4: 4 }), 0).pGammonWin, 0, 1e-9);
});

/** race position: both sides start from `base` (own-point map, all points <= 12); the opponent is n pips worse */
const RACE_BASE = { 12: 3, 8: 3, 6: 4, 5: 3, 4: 2 };     // 107 pips
function racePos(n) {
  const his = Object.assign({}, RACE_BASE);
  let left = n;
  while (left > 0) {
    const from = Math.min(...Object.keys(his).map(Number).filter(k => his[k] > 0 && k < 12));
    const to = Math.min(12, from + left);
    his[from]--; his[to] = (his[to] || 0) + 1; left -= to - from;
  }
  const q = P(RACE_BASE, his);
  assert.ok(BG.isRace(q)); assert.strictEqual(BG.pip(q, 0), 107); assert.strictEqual(BG.pip(q, 1), 107 + n);
  return q;
}
section('race evaluation is sane and monotone', () => {
  let prev = 0;
  for (const extra of [0, 4, 8, 12, 20]) {
    const e = AI.evaluate(racePos(extra), 0); checkShape(e);
    assert.ok(e.pWin > prev, 'more lead → more wins'); prev = e.pWin;
    if (extra === 0) near(e.pWin, 0.62, 0.06, 'even 107-pip race, on roll');
    if (extra === 12) near(e.pWin, 0.84, 0.07, '~11% lead');
  }
  // race gammon: opponent far from home with nothing off, I am nearly done
  const g = AI.evaluate(P({ 2: 2, 1: 2 }, { 18: 5, 13: 5, 8: 5 }), 0);
  assert.ok(g.pWin > 0.999 && g.pGammonWin > 0.9, 'obvious race gammon ' + g.pGammonWin);
  const g2 = AI.evaluate(P({ 6: 5, 5: 5, 4: 5 }, { 7: 1, 6: 5, 5: 5, 4: 4 }), 0);
  assert.ok(g2.pGammonWin < 0.02, 'no gammon when he is about to bear off');
});

section('contact evaluation prefers the obviously better side', () => {
  // I own a 5-point prime in front of two checkers and he is on the bar against a 5-point board
  const strong = P({ 8: 2, 7: 2, 6: 3, 5: 3, 4: 3, 3: 2 }, { bar: 1, 24: 1, 13: 4, 8: 3, 6: 4, 5: 2 });
  const e = AI.evaluate(strong, 0); checkShape(e);
  assert.ok(e.pWin > 0.8, 'priming position should be a big favourite, got ' + e.pWin);
  assert.ok(e.pGammonWin > e.pGammonLoss);
  assert.ok(AI.evaluate(strong, 1).pWin < 0.25);
  // bearing in against an ace-point anchor and a strong board: leaving a direct shot must cost something
  const hb = { 24: 2, 6: 3, 5: 3, 4: 2, 3: 2, 2: 2, 1: 1 };
  const safe = P({ 8: 2, 6: 5, 5: 4, 4: 4 }, hb), loose = P({ 8: 1, 7: 1, 6: 5, 5: 4, 4: 4 }, hb);
  assert.ok(AI.evaluate(safe, 1).pWin + 0.03 < AI.evaluate(loose, 1).pWin, 'direct shots must hurt');
});

section('shot counting', () => {
  const I = AI._internals;
  // my lone blot on my 8pt, his checker on my 2pt (6 away), nothing in between: 17 shots (11 sixes + 5-1 4-2 x2... + 3-3 2-2)
  let q = P({ 8: 1, 1: 14 }, { 23: 1, 1: 14 });   // his 23pt = my 2pt
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 17);
  // 4 away: 11 direct + 3-1 x2 + 2-2 + 1-1 = 15
  q = P({ 6: 1, 1: 14 }, { 23: 1, 1: 14 });
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 15);
  // 8 away, indirect only: 6-2 x2, 5-3 x2, 4-4, 2-2 = 6
  q = P({ 10: 1, 1: 14 }, { 23: 1, 1: 14 });
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 6);
  // blocking the 6-2 / 5-3 landing spots removes them: my points on 4,5 (2+2,2+3), 7 and 8 (2+5, 2+6): only 4-4 (via 6) and 2-2 blocked (4) → 4-4 only
  q = P({ 10: 1, 4: 2, 5: 2, 7: 2, 8: 2, 1: 6 }, { 23: 1, 1: 14 });
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 1);
  // from the bar: blot on my 4pt, he has one on the bar → 11 fours + 3-1 x2 + 2-2 = 14 (1-1 cannot enter on my ace point)
  q = P({ 4: 1, 1: 14 }, { bar: 1, 1: 14 });
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 14);
  // against the rules engine on positions from real play: rolls with which the opponent CAN hit
  const rng = mulberry32(5); const die = () => 1 + Math.floor(rng() * 6);
  let n = 0, exact = 0, sumAbs = 0, worst = 0;
  for (let game = 0; game < 12; game++) {
    let pos = BG.newPosition(), turn = 0;
    for (let k = 0; k < 60 && !BG.result(pos); k++) {
      const t = AI.chooseTurn(pos, turn, [die(), die()], k % 2 ? 'beginner' : 'intermediate');
      if (t) pos = t.pos;
      turn = 1 - turn;
      if (BG.isRace(pos)) break;
      // blots of the side that just moved (1 - turn), shooter = turn
      let truth = 0;
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (BG.legalTurns(pos, turn, [a, b]).some(x => x.moves.some(m => m.hit))) truth++;
      I.fillBoards(pos, 1 - turn); I.shots(I.A, I.B);
      const d = Math.abs(I.getShots()[0] - truth);
      n++; sumAbs += d; if (d === 0) exact++; if (d > worst) worst = d;
    }
  }
  console.log('    shot counts vs engine on ' + n + ' positions: exact ' + (100 * exact / n).toFixed(1) + '%, mean abs diff ' + (sumAbs / n).toFixed(3) + ', worst ' + worst);
  assert.ok(exact / n > 0.9 && sumAbs / n < 0.2, 'shot counter should agree with the rules engine');
  // no enemy behind the blot → 0
  q = P({ 4: 1, 1: 14 }, { 1: 15 });
  I.fillBoards(q, 0); I.shots(I.A, I.B); assert.strictEqual(I.getShots()[0], 0);
});

section('rankTurns / chooseTurn basics and legality', () => {
  const s = BG.newPosition();
  const r = AI.rankTurns(s, 0, [3, 1]);
  assert.strictEqual(r.length, 16);
  for (let i = 1; i < r.length; i++) assert.ok(r[i - 1].equity >= r[i].equity, 'sorted best first');
  assert.ok(r[0].plies === 2 && r[r.length - 1].plies === 1);
  for (const t of r) { assert.ok(Array.isArray(t.moves) && t.pos && t.key === BG.key(t.pos)); assert.ok(Number.isFinite(t.equity)); }
  const shallow = AI.rankTurns(s, 0, [3, 1], { deep: false });
  assert.ok(shallow.every(t => t.plies === 1));
  // mustInclude forces a deep look at a named play
  const last = shallow[shallow.length - 1];
  const forced = AI.rankTurns(s, 0, [3, 1], { mustInclude: [last.key] });
  assert.strictEqual(forced.find(t => t.key === last.key).plies, 2);
  // forced pass → null / []
  const q = E(); q.bar[0] = 1; q.off[0] = 14; for (let i = 18; i < 24; i++) q.pts[i] = -2; q.off[1] = 3;
  for (const l of AI.LEVELS) assert.strictEqual(AI.chooseTurn(q, 0, [3, 4], l.id), null);
  assert.deepStrictEqual(AI.rankTurns(q, 0, [3, 4]), []);
  // random self-play: every level always returns one of the legal turns
  const rng = mulberry32(7); const die = () => 1 + Math.floor(rng() * 6);
  for (const l of AI.LEVELS) {
    let pos = BG.newPosition(), turn = 0, n = 0;
    while (!BG.result(pos) && n < (l.id === 'expert' ? 60 : 400)) {
      const dice = [die(), die()];
      const legal = BG.legalTurns(pos, turn, dice);
      const t = AI.chooseTurn(pos, turn, dice, turn === 0 ? l.id : 'intermediate');
      if (!legal.length) assert.strictEqual(t, null);
      else { assert.ok(legal.some(x => x.key === t.key), l.id + ' returned an illegal turn'); pos = t.pos; }
      turn = 1 - turn; n++;
    }
  }
});

section('2-ply equals an independent brute-force computation', () => {
  const pos = P({ 24: 1, 21: 1, 13: 4, 8: 3, 6: 4, 5: 2 }, { 24: 2, 13: 4, 8: 2, 7: 2, 6: 3, 4: 2 });
  const dice = [4, 2];
  const r = AI.rankTurns(pos, 0, dice, { maxDeep: 3 });
  const money = e => e.equity;
  for (const t of r.filter(x => x.plies === 2)) {
    let eq = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
      const replies = BG.legalTurns(t.pos, 1, [a, b]);
      let worst = Infinity;
      if (!replies.length) worst = money(AI.evaluate(t.pos, 0));
      for (const rp of replies) worst = Math.min(worst, money(AI.evaluate(rp.pos, 0)));
      eq += worst / 36;
    }
    near(t.equity, eq, 1e-9, '2-ply equity');
  }
  // 1-ply equity = −(opponent's on-roll equity)
  for (const t of AI.rankTurns(pos, 0, dice, { deep: false })) near(t.equity, -AI.evaluate(t.pos, 1).equity, 1e-9);
});

section('obvious plays', () => {
  // win the game now rather than fiddle about
  let q = P({ 4: 1, 2: 1 }, { 1: 2 });
  for (const l of AI.LEVELS) { const t = AI.chooseTurn(q, 0, [4, 2], l.id); assert.ok(BG.result(t.pos), l.id + ' must bear off both'); }
  // strong levels: hit the blot on the way to making a point / pick the safe play when a blot would face a double shot
  q = P({ 13: 2, 8: 2, 6: 4, 5: 3, 4: 2, 3: 2 }, { 24: 2, 18: 1, 13: 3, 6: 5, 5: 2, 4: 2 });   // his blot on his 18 = my 7pt
  for (const id of ['advanced', 'expert']) {
    const t = AI.chooseTurn(q, 0, [6, 1], id);
    assert.ok(t.moves.some(m => m.hit), id + ' should hit: ' + fmt(0, [6, 1], t));
  }
  // exact end-game: must not leave a shot when a completely safe play exists
  q = P({ 6: 2, 5: 2, 4: 2 }, { 24: 2, 1: 5 });      // his anchor on my ace point; 6-5: 6/off 5/off leaves blots, but forced
  const ranked = AI.rankTurns(q, 0, [2, 1]);
  const bestPos = ranked[0].pos;
  let blots = 0; for (let i = 0; i < 6; i++) if (bestPos.pts[i] === 1) blots++;
  assert.strictEqual(blots, 0, 'safe play exists with 2-1 (6/4 5/4 or 6/3): ' + fmt(0, [2, 1], ranked[0]));
});

section('opening book', () => {
  const s = BG.newPosition();
  assert.strictEqual(Object.keys(AI.OPENING_BOOK).length, 15);
  for (const key of Object.keys(AI.OPENING_BOOK)) {
    const dice = [+key[0], +key[1]];
    for (const player of [0, 1]) {
      const r = AI.rankTurns(s, player, dice);
      const plays = AI.OPENING_BOOK[key];
      assert.ok(r[0].book, 'book play first for ' + key);
      const bookN = r.filter(t => t.book).length;
      assert.strictEqual(bookN, plays.length, 'all book plays found for ' + key + ' p' + player);
      for (let i = 0; i < r.length; i++) {
        if (i < bookN) { assert.ok(r[i].book, key + ': book plays lead'); assert.ok(r[0].equity - r[i].equity <= 0.01 + 1e-12, key + ': alternatives within 0.01'); }
        else { assert.ok(!r[i].book); assert.ok(r[i].equity < r[bookN - 1].equity); }
      }
      // the first-ranked play is the primary book move: check by rebuilding it
      for (const id of ['advanced', 'expert']) assert.strictEqual(AI.chooseTurn(s, player, dice, id).key, r[0].key, id + ' plays the book move ' + key);
    }
  }
  // spot-check the actual moves
  const first = d => fmt(0, d, AI.rankTurns(s, 0, d)[0]).split(': ')[1].split(' ').sort().join(' ');
  assert.strictEqual(first([3, 1]), '6/5 8/5'); assert.strictEqual(first([6, 1]), '13/7 8/7'); assert.strictEqual(first([4, 2]), '6/4 8/4');
  const lover = AI.rankTurns(s, 0, [6, 5])[0].pos; assert.strictEqual(lover.pts[23], 1); assert.strictEqual(lover.pts[12], 6);
  const split = AI.rankTurns(s, 1, [6, 2])[0].pos; assert.strictEqual(split.pts[BG.idxOf(1, 18)], -1); assert.strictEqual(split.pts[BG.idxOf(1, 11)], -1);
  // not applied away from the starting position or to doubles
  assert.ok(!AI.rankTurns(s, 0, [3, 3]).some(t => t.book));
  const s2 = AI.chooseTurn(s, 0, [6, 5], 'expert').pos;
  assert.ok(!AI.rankTurns(s2, 1, [3, 1]).some(t => t.book));
});

section('rollLuck', () => {
  const s = BG.newPosition();
  let avg = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) avg += AI.rollLuck(s, 0, [a, b]) / 36;
  near(avg, 0, 1e-9, 'luck averages to zero');
  assert.ok(AI.rollLuck(s, 0, [3, 1]) > AI.rollLuck(s, 0, [6, 3]) - 0.5);
  assert.ok(AI.rollLuck(P({ 6: 2 }, { 1: 1 }), 0, [6, 6]) > 1 && AI.rollLuck(P({ 6: 2 }, { 1: 1 }), 0, [2, 1]) < 0);
});

section('cube: money', () => {
  let g = moneyGame(BG.newPosition(), 0);
  let a = AI.analyzeCube(g, 0);
  for (const k of ['pWin', 'pGammonWin', 'pGammonLoss', 'noDouble', 'doubleTake', 'doublePass']) assert.ok(Number.isFinite(a[k]), k);
  assert.strictEqual(a.best, 'no-double'); assert.strictEqual(a.shouldDouble, false); assert.strictEqual(a.shouldTake, true); assert.strictEqual(a.doublePass, 1);
  for (const l of AI.LEVELS) for (let k = 0; k < 40; k++) { assert.strictEqual(AI.shouldDouble(g, 0, l.id), false, l.id + ' opening double'); assert.strictEqual(AI.shouldTake(g, 1, l.id), true, l.id + ' opening take'); }
  // not on roll / dice already thrown → never
  assert.strictEqual(AI.shouldDouble(g, 1, 'expert'), false);
  // huge race lead → double, pass
  g = moneyGame(P({ 6: 3, 5: 3, 4: 2 }, { 8: 3, 6: 5, 5: 4, 4: 3 }), 0);
  a = AI.analyzeCube(g, 0);
  assert.strictEqual(a.best, 'double-pass'); assert.ok(a.shouldDouble && !a.shouldTake && !a.tooGood);
  for (const l of AI.LEVELS) assert.strictEqual(AI.shouldDouble(g, 0, l.id), true, l.id);
  for (const id of ['intermediate', 'advanced', 'expert']) assert.strictEqual(AI.shouldTake(g, 1, id), false, id);
  // exact last-roll positions: 2 checkers on the 6pt vs 1 on the ace: I win 4/36 → he doubles... I am 11%: pass
  g = moneyGame(P({ 1: 1 }, { 6: 2 }), 1);          // player 1 on roll with two on his 6pt, wins 4/36: no double
  a = AI.analyzeCube(g, 1); near(a.pWin, 4 / 36, 1e-6); assert.strictEqual(a.best, 'no-double');
  // classic: on roll in a last-roll position winning 75% → double, take (exactly the take point is a wash; use 72%)
  g = moneyGame(P({ 6: 1 }, { 1: 1 }), 0);          // one checker on my 6pt: 27/36 = 75%
  a = AI.analyzeCube(g, 0); near(a.pWin, 0.75, 1e-6); assert.ok(a.shouldDouble, 'last-roll 75% is a double');
  // too good to double: he has three on the bar against my closed board and nothing borne off
  g = moneyGame(P({ 6: 3, 5: 2, 4: 2, 3: 2, 2: 2, 1: 2, 8: 2 }, { bar: 3, 13: 4, 12: 4, 8: 4 }), 0);
  a = AI.analyzeCube(g, 0);
  assert.ok(a.pGammonWin > 0.5, 'closed-out three checkers is very gammonish: ' + a.pGammonWin);
  assert.ok(a.tooGood && a.best === 'no-double' && !a.shouldTake, 'too good to double');
  // holding the cube: opponent owns it → cannot double
  g = moneyGame(P({ 6: 3, 5: 3, 4: 2 }, { 8: 3, 6: 5, 5: 4, 4: 3 }), 0); g.cube = 2; g.cubeOwner = 1;
  a = AI.analyzeCube(g, 0); assert.strictEqual(a.shouldDouble, false); assert.strictEqual(AI.shouldDouble(g, 0, 'expert'), false);
  // owning the cube makes the holder slower to redouble than to double
  const mid = P({ 13: 3, 8: 3, 6: 5, 5: 2, 4: 2 }, { 13: 3, 8: 3, 6: 5, 5: 2, 3: 2 });
  const c = AI.analyzeCube(moneyGame(mid, 0), 0);
  const gg = moneyGame(mid, 0); gg.cube = 2; gg.cubeOwner = 0;
  const o = AI.analyzeCube(gg, 0);
  assert.ok(o.noDouble > c.noDouble - 1e-9, 'owning the cube is worth something');
});

section('cube: races follow the 8-9-12 rule and report race info', () => {
  const rows = [];
  for (const lead of [0, 3, 6, 10, 12, 15, 18]) {
    const q = racePos(lead);
    const g = moneyGame(q, 0);
    const a = AI.analyzeCube(g, 0);
    assert.ok(a.race && a.race.pips[0] === 107 && a.race.pips[1] === BG.pip(q, 1));
    near(a.race.leadPct, 100 * (BG.pip(q, 1) - 107) / 107, 1e-9);
    rows.push([BG.pip(q, 1) - 107, a.pWin.toFixed(3), a.best]);
    const pct = a.race.leadPct;
    if (pct <= 5) assert.strictEqual(a.best, 'no-double', 'lead ' + pct.toFixed(1) + '%');
    if (pct >= 9 && pct <= 11.5) assert.strictEqual(a.best, 'double-take', 'lead ' + pct.toFixed(1) + '%');
    if (pct >= 14) assert.strictEqual(a.best, 'double-pass', 'lead ' + pct.toFixed(1) + '%');
  }
  console.log('    race lead → ' + rows.map(r => '+' + r[0] + ':' + r[1] + ' ' + r[2]).join(' | '));
});

section('cube: match play', () => {
  const lead = P({ 6: 3, 5: 3, 4: 2 }, { 8: 3, 6: 5, 5: 4, 4: 3 });
  // Crawford game: no doubling at all
  let g = moneyGame(lead, 0, { matchLen: 5, score: [3, 4], crawford: true });
  assert.strictEqual(AI.analyzeCube(g, 0).shouldDouble, false);
  for (const l of AI.LEVELS) assert.strictEqual(AI.shouldDouble(g, 0, l.id), false);
  // dead cube: doubler already wins the match with the current cube
  g = moneyGame(lead, 0, { matchLen: 5, score: [3, 0] }); g.cube = 2; g.cubeOwner = 0;
  assert.strictEqual(BG.canDouble(g, 0), false); assert.strictEqual(AI.analyzeCube(g, 0).shouldDouble, false);
  // post-Crawford: the trailer doubles at the first opportunity, whatever the position (even as an underdog)
  const start = BG.newPosition();
  g = moneyGame(start, 0, { matchLen: 5, score: [2, 4], crawfordDone: true });   // trailer needs 3 (odd → no free drop)
  let a = AI.analyzeCube(g, 0);
  assert.ok(a.shouldDouble, 'post-Crawford trailer doubles immediately');
  assert.ok(a.shouldTake, 'leader takes an even position');
  for (const id of ['casual', 'intermediate', 'advanced', 'expert']) assert.strictEqual(AI.shouldDouble(g, 0, id), true, id + ' post-Crawford double');
  g = moneyGame(start, 0, { matchLen: 5, score: [1, 4], crawfordDone: true });   // trailer needs 4 (even): still doubles
  assert.ok(AI.analyzeCube(g, 0).shouldDouble);
  const behind = P({ 8: 3, 6: 5, 5: 4, 4: 3 }, { 13: 3, 8: 4, 6: 5, 5: 3 });
  g = moneyGame(behind, 0, { matchLen: 5, score: [1, 4], crawfordDone: true });
  assert.ok(AI.analyzeCube(g, 0).shouldDouble, 'even as an underdog');
  // the leader at match point cannot double
  g = moneyGame(start, 1, { matchLen: 5, score: [1, 4], crawfordDone: true });
  assert.strictEqual(AI.shouldDouble(g, 1, 'expert'), false);
  // taker who loses the match by passing always takes
  g = moneyGame(lead, 0, { matchLen: 5, score: [4, 2], crawfordDone: true });   // player 1 (trailer, needs 3) is being... player 0 can't double (match point)
  g = moneyGame(lead, 0, { matchLen: 3, score: [1, 1] }); g.cube = 2; g.cubeOwner = 0;   // redouble to 4: passing costs player 1 the match
  assert.strictEqual(BG.canDouble(g, 0), false);            // 1 + 2 >= 3 → dead cube for the doubler
  g = moneyGame(start, 0, { matchLen: 3, score: [0, 2], crawfordDone: true });   // trailer 0 doubles; if player 1 passes he still leads 2-1
  a = AI.analyzeCube(g, 0); assert.ok(a.shouldDouble);
  g = moneyGame(lead, 0, { matchLen: 5, score: [3, 4], crawfordDone: true });   // pass → 4-4 DMP 50%; take → needs 2 of 3... he is way behind → pass is right
  a = AI.analyzeCube(g, 0); assert.ok((a.shouldDouble || a.tooGood) && !a.shouldTake);
  g = moneyGame(lead, 0, { matchLen: 5, score: [4, 3] });                        // not legal for the leader; but the trailer (player 1) on roll:
  g = moneyGame(start, 1, { matchLen: 3, score: [2, 1], crawfordDone: true });  // player 1 needs 2, doubles: passing loses nothing more than the game → 2-2; fine
  a = AI.analyzeCube(g, 1); assert.ok(a.shouldDouble);
  // 2-away 2-away: doubling window opens very early (cube is dead after the take) — a modest edge is a double/take
  const edge = P({ 13: 3, 8: 3, 6: 5, 5: 2, 4: 2 }, { 13: 3, 8: 3, 7: 2, 6: 5, 5: 2 });
  g = moneyGame(edge, 0, { matchLen: 5, score: [3, 3] });
  a = AI.analyzeCube(g, 0);
  assert.ok(a.pWin > 0.55 && a.pWin < 0.78, 'test position is a modest favourite: ' + a.pWin);
  assert.strictEqual(a.best, 'double-take', '2-away/2-away modest edge');
  const m = AI.analyzeCube(moneyGame(edge, 0), 0);
  assert.ok(m.doubleTake - m.noDouble < a.doubleTake - a.noDouble, 'doubling is more urgent at 2-away/2-away than for money');
  // gammon-go for the taker's side is ignored when the doubler only needs the cube value: needs 2 with cube 1
  g = moneyGame(start, 0, { matchLen: 7, score: [0, 0] });
  a = AI.analyzeCube(g, 0); assert.strictEqual(a.best, 'no-double'); assert.ok(a.shouldTake);
});

section('match-aware checker play', () => {
  const I = AI._internals;
  // DMP: gammons are worthless both ways
  let g = BG.newGame({ matchLen: 3, score: [2, 2] });
  let w = I.outcomeWeights(g, 0); near(w.w2, 1, 1e-9); near(w.l2, 1, 1e-9);
  // Crawford, I lead 4-1 to 5: my gammons are worthless, his (needs 4) are valuable
  g = BG.newGame({ matchLen: 5, score: [4, 1], crawford: true });
  w = I.outcomeWeights(g, 0); near(w.w2, 1, 1e-9); assert.ok(w.l2 > 1.2);
  assert.strictEqual(I.outcomeWeights(BG.newGame(), 0), null);
  const t = AI.chooseTurn(BG.newPosition(), 0, [5, 2], 'advanced', g); assert.ok(t && t.moves.length === 2);
});

section('pluggable net', () => {
  let calls = 0;
  const fake = { meta: { games: 0, hidden: 0, note: 'fake' }, evaluate(pos, onRoll) { calls++; return AI.heuristicEvaluate(pos, onRoll); } };
  assert.strictEqual(AI.setNet({ evaluate() { throw new Error('boom'); } }), false, 'broken nets are rejected');
  assert.strictEqual(AI.setNet(fake), true); assert.ok(AI.hasNet()); assert.strictEqual(AI.info().net, true);
  const s = P({ 24: 1, 21: 1, 13: 4, 8: 3, 6: 4, 5: 2 }, { 24: 2, 13: 4, 8: 2, 7: 2, 6: 3, 4: 2 });
  const use = fn => { calls = 0; fn(); return calls; };
  assert.ok(use(() => AI.evaluate(s, 0)) === 1);
  assert.ok(use(() => AI.winProb(s, 0)) === 1);
  assert.ok(use(() => AI.rankTurns(s, 0, [4, 2])) > 50);
  assert.ok(use(() => AI.analyzeCube(moneyGame(s, 0), 0)) > 20);
  assert.ok(use(() => AI.chooseTurn(s, 0, [4, 2], 'advanced')) > 5);
  assert.ok(use(() => AI.chooseTurn(s, 0, [4, 2], 'expert')) > 50);
  assert.ok(use(() => AI.shouldDouble(moneyGame(s, 0), 0, 'expert')) > 20);
  assert.ok(use(() => AI.shouldTake(moneyGame(s, 0), 1, 'advanced')) === 1);
  for (const id of ['beginner', 'casual', 'intermediate']) {
    assert.strictEqual(use(() => AI.chooseTurn(s, 0, [4, 2], id)), 0, id + ' stays on the heuristic');
    assert.strictEqual(use(() => AI.shouldDouble(moneyGame(s, 0), 0, id)), 0);
  }
  // identical results to the heuristic because the fake wraps it
  const withNet = AI.rankTurns(s, 0, [4, 2]).map(t => t.key + t.equity.toFixed(9)).join();
  // game-over and bear-off positions never reach the net
  assert.strictEqual(use(() => AI.evaluate(P({}, { 3: 2 }), 0)), 0);
  assert.strictEqual(use(() => AI.evaluate(P({ 6: 2 }, { 1: 1 }), 0)), 0);
  // a net that returns junk fields is sanitised
  AI.setNet({ evaluate: () => ({ pWin: 0.6, pGammonWin: 0.9, pGammonLoss: -1 }) });
  const e = AI.evaluate(s, 0); checkShape(e); near(e.pGammonWin, 0.6, 1e-9); near(e.equity, 0.8, 1e-9);
  AI.setNet(null); assert.ok(!AI.hasNet());
  assert.strictEqual(AI.rankTurns(s, 0, [4, 2]).map(t => t.key + t.equity.toFixed(9)).join(), withNet);
});

section('timing: worst-case expert move', () => {
  AI.warmup();
  const rng = mulberry32(99); const die = () => 1 + Math.floor(rng() * 6);
  let worst = 0, worstDesc = '', total = 0, n = 0;
  // doubles in open middle-game positions have the most candidates
  for (let game = 0; game < 6; game++) {
    let pos = BG.newPosition(), turn = 0, k = 0;
    while (!BG.result(pos) && k < 40) {
      const dice = k % 3 === 0 ? [1 + (k + game) % 6, 1 + (k + game) % 6] : [die(), die()];
      const t0 = Date.now();
      const t = AI.chooseTurn(pos, turn, dice, 'expert');
      const ms = Date.now() - t0; total += ms; n++;
      if (ms > worst) { worst = ms; worstDesc = dice.join('-') + ' with ' + BG.legalTurns(pos, turn, dice).length + ' plays'; }
      if (t) pos = t.pos;
      turn = 1 - turn; k++;
    }
  }
  console.log('    expert (heuristic, 2-ply): avg ' + (total / n).toFixed(1) + ' ms, worst ' + worst + ' ms (' + worstDesc + ')');
  assert.ok(worst < 1500, 'expert move must return in < 1.5 s');
});

(async () => {
  // ---- promise client (Node → main-thread fallback) ----
  const c = AI.client();
  assert.strictEqual(c.mode, 'local');
  const s = BG.newPosition();
  const [ev, wp, ranked, turn, cube, dbl, take, luck, inf] = await Promise.all([
    c.evaluate(s, 0), c.winProb(s, 1), c.rankTurns(s, 0, [4, 2]), c.chooseTurn(s, 1, [3, 1], 'expert'),
    c.analyzeCube(moneyGame(s, 0), 0), c.shouldDouble(moneyGame(s, 0), 0, 'expert'), c.shouldTake(moneyGame(s, 0), 1, 'expert'),
    c.rollLuck(s, 0, [3, 1]), c.info(),
  ]);
  assert.deepStrictEqual(ev, AI.evaluate(s, 0)); near(wp, AI.winProb(s, 1), 1e-12);
  assert.deepStrictEqual(ranked.map(t => t.key), AI.rankTurns(s, 0, [4, 2]).map(t => t.key));
  assert.strictEqual(turn.key, AI.chooseTurn(s, 1, [3, 1], 'expert').key);
  assert.deepStrictEqual(cube, AI.analyzeCube(moneyGame(s, 0), 0));
  assert.strictEqual(dbl, false); assert.strictEqual(take, true); assert.ok(luck > 0); assert.strictEqual(inf.net, false);
  // the fallback must not block: a timer scheduled first fires before a long ranking finishes
  let ticks = 0; const iv = setInterval(() => ticks++, 1);
  await c.rankTurns(P({ 24: 2, 13: 5, 8: 3, 6: 5 }, { 24: 2, 13: 5, 8: 3, 6: 5 }), 0, [2, 2], { maxDeep: 12, window: 1 });
  clearInterval(iv); assert.ok(ticks >= 1, 'fallback yields to the event loop');
  c.terminate();
  await assert.rejects(() => c.evaluate(s, 0));
  nTests++; console.log('ok  promise client (fallback path)');

  // ---- level ordering smoke test (small; the real table comes from tools/bench.js --ladder) ----
  const { playGame } = require('./bench.js');
  const mk = id => ({ choose: (pos, p, dice) => AI.chooseTurn(pos, p, dice, id) });
  let pts = 0; const N = 30;
  for (let k = 0; k < N; k++) {
    for (let g = 0; g < 2; g++) {
      const A = Object.assign(mk('advanced'), { slot: 0 }), B = Object.assign(mk('beginner'), { slot: 1 });
      const st = [{ moves: 0, ms: 0, max: 0 }, { moves: 0, ms: 0, max: 0 }];
      const r = playGame(BG, g === 0 ? [A, B] : [B, A], mulberry32(500 + k), st);
      pts += ((r.winner === 0) === (g === 0)) ? r.mult : -r.mult;
    }
  }
  console.log('    advanced vs beginner over ' + 2 * N + ' games: ' + (pts / (2 * N)).toFixed(2) + ' ppg');
  assert.ok(pts > 0, 'advanced must beat beginner');
  nTests++; console.log('ok  level ordering smoke test');
  console.log('\nall ' + nTests + ' test groups passed');
})().catch(e => { console.error(e); process.exit(1); });
