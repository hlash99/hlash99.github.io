const BG = require('../engine.js'); const assert = require('assert');
const E = () => ({ pts: new Array(24).fill(0), bar: [0, 0], off: [0, 0] });
// opening counts
let p = BG.newPosition(); assert.equal(BG.pip(p, 0), 167); assert.equal(BG.pip(p, 1), 167);
assert.equal(BG.legalTurns(p, 0, [3, 1]).length, 16);   // known: 3-1 opening has 16 distinct plays
assert.equal(BG.legalTurns(p, 0, [6, 6]).length > 0, true);
// flip symmetry
assert.equal(BG.key(BG.flip(BG.flip(p))), BG.key(p));
assert.equal(BG.legalTurns(BG.flip(p), 1, [3, 1]).length, 16);
// bar entry blocked → pass
let q = E(); q.bar[0] = 1; q.off[0] = 14; for (let i = 18; i < 24; i++) q.pts[i] = -2; q.off[1] = 3;
assert.equal(BG.legalTurns(q, 0, [3, 4]).length, 0); assert.equal(BG.turnLength(q, 0, [3, 4]), 0);
// must use both dice if possible; higher die if only one
q = E(); q.pts[23] = 1; q.off[0] = 14; q.pts[17] = -2; q.pts[18]=-2; q.off[1] = 11; // 24pt checker: 6 blocked(17), 5 → 18 blocked
q.pts[18] = 0; q.pts[12] = -2;  // roll 6-5: 6 blocked. 5 → idx18 open; then 6 from 18 → 12 blocked. only 5 playable
let t = BG.legalTurns(q, 0, [6, 5]); assert.equal(t.length, 1); assert.equal(t[0].moves[0].die, 5);
// either die playable but not both → must play higher
q = E(); q.pts[10] = 1; q.off[0] = 14; q.pts[1] = -2; q.off[1] = 13; // from idx10: 5→5 ok, 4→6 ok; then 5+4 → idx1 blocked
t = BG.legalTurns(q, 0, [5, 4]); assert.equal(t.length, 1); assert.equal(t[0].moves.length, 1); assert.equal(t[0].moves[0].die, 5);
assert.deepEqual(BG.nextMoves(q, 0, [5, 4], []).map(m => m.die), [5]);
// bearoff: larger die from highest point only
q = E(); q.pts[3] = 2; q.pts[1] = 1; q.off[0] = 12; q.pts[23] = -1; q.off[1] = 14;
t = BG.singleMoves(q, 0, 6); assert.equal(t.length, 1); assert.equal(t[0].from, 3); assert.equal(t[0].to, BG.OFF);
t = BG.singleMoves(q, 0, 3); assert.equal(t.length, 1); assert.equal(t[0].from, 3); assert.equal(t[0].to, 0);
// p1 bearoff mirror
let f = BG.flip(q); t = BG.singleMoves(f, 1, 6); assert.equal(t.length, 1); assert.equal(t[0].from, 20);
// hit
q = E(); q.pts[5] = 1; q.pts[3] = -1; q.off[0] = 14; q.off[1] = 14; let r = BG.applyMove(q, 0, BG.singleMoves(q, 0, 2)[0]);
assert.equal(r.bar[1], 1); assert.equal(r.pts[3], 1);
// results
q = E(); q.off[0] = 15; q.pts[20] = -15; assert.deepEqual(BG.result(q), { winner: 0, mult: 2 });
q.pts[20] = -14; q.pts[2] = -1; assert.equal(BG.result(q).mult, 3);
q.pts[2] = 0; q.off[1] = 1; assert.equal(BG.result(q).mult, 1);
// destinations: multi-hop
p = BG.newPosition(); let d = BG.destinations(p, 0, [6, 5], [], 23); assert.ok(d.some(x => x.to === 12 && x.path.length === 2));
// cube / crawford
let g = BG.newGame({ matchLen: 3 }); g.turn = 0; assert.ok(BG.canDouble(g, 0)); assert.ok(!BG.canDouble(g, 1));
BG.acceptDouble(g, 0); assert.equal(g.cube, 2); assert.equal(g.cubeOwner, 1); assert.ok(!BG.canDouble(g, 0));
let s = BG.scoreGame(g, 0, 2); assert.ok(s.next.crawford); let g2 = BG.newGame(s.next); g2.turn = 1; assert.ok(!BG.canDouble(g2, 1));
s = BG.scoreGame(g2, 1, 1); assert.ok(!s.next.crawford && s.next.crawfordDone);
// random playouts: conservation, termination, nextMoves consistent with legalTurns
let games = 0, plies = 0, mults = [0, 0, 0, 0];
for (let n = 0; n < 400; n++) {
  let pos = BG.newPosition(), turn = n & 1, k = 0;
  while (!BG.result(pos)) {
    const dice = BG.rollDice(), ts = BG.legalTurns(pos, turn, dice);
    assert.equal(ts.length ? ts[0].moves.length : 0, BG.turnLength(pos, turn, dice));
    if (ts.length) {
      const pick = ts[Math.floor(Math.random() * ts.length)];
      // replay through nextMoves
      let pre = [];
      for (const m of pick.moves) { const nm = BG.nextMoves(pos, turn, dice, pre); assert.ok(nm.some(x => x.from === m.from && x.to === m.to && x.die === m.die), 'nextMoves missing'); pre.push(m); }
      assert.equal(BG.nextMoves(pos, turn, dice, pre).length, 0);
      // every nextMoves greedy walk ends in a legal turn
      pre = []; let nm; while ((nm = BG.nextMoves(pos, turn, dice, pre)).length) pre.push(nm[Math.floor(Math.random() * nm.length)]);
      const endKey = BG.key(BG.applyMoves(pos, turn, pre)); assert.ok(ts.some(x => x.key === endKey), 'walk not in legalTurns');
      pos = pick.pos;
    }
    for (let pl = 0; pl < 2; pl++) { let c = pos.bar[pl] + pos.off[pl]; for (let i = 0; i < 24; i++) c += BG.count(pos, pl, i); assert.equal(c, 15); }
    turn = 1 - turn; if (++k > 5000) throw new Error('no termination');
  }
  games++; plies += k; mults[BG.result(pos).mult]++;
}
console.log('OK', games, 'games, avg plies', (plies / games).toFixed(0), 'mults', mults.slice(1));
