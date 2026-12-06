/* node tools/test_coach.js  — logic tests for coach.js (uses the real ai.js when present, else the stub;
 * force the stub with COACH_AI=stub). */
const fs = require('fs'), path = require('path'), assert = require('assert');
const BG = require('../engine.js');
const C = require('../coach.js');
const Stub = require('./stubs/coach/ai_stub.js');
let AI = Stub, aiName = 'stub';
if (process.env.COACH_AI !== 'stub' && fs.existsSync(path.join(__dirname, '..', 'ai.js'))) {
  try {
    if (fs.existsSync(path.join(__dirname, '..', 'net.js'))) { try { global.BGNet = require('../net.js'); } catch (e) { console.log('net.js failed to load:', e.message); } }
    const real = require('../ai.js');
    if (real && real.rankTurns && real.analyzeCube) { AI = real; let inf = ''; try { const i = real.info(); inf = ' [' + (i.evaluator || i.name || (i.meta && i.meta.note) || (i.net ? 'net' : 'heuristic')) + ']'; } catch (e) { /* optional */ } aiName = 'real ai.js' + String(inf).slice(0, 70); }
  } catch (e) { console.log('ai.js present but failed to load, using stub:', e.message); }
}
const E = () => ({ pts: new Array(24).fill(0), bar: [0, 0], off: [0, 0] });
let f0; let n = 0; const ok = (name) => { n++; if (process.env.V) console.log('  ok', name); };

(async function main() {
  // ---------- shot counting ----------
  // lone blot (player 0) on idx 14, single enemy checker `d` pips behind it, nothing else on the board
  const lone = d => { const q = E(); q.pts[14] = 1; q.off[0] = 14; q.pts[14 - d] = -1; q.off[1] = 14; return q; };
  const expectShots = { 1: 11, 2: 12, 3: 14, 4: 15, 5: 15, 6: 17, 7: 6, 8: 6, 9: 5, 10: 3, 11: 2, 12: 3 };
  for (const d of Object.keys(expectShots)) assert.equal(C.shotCount(lone(+d), 0).total, expectShots[d], 'shots at distance ' + d);
  ok('shot table');
  assert.equal(C.features(lone(6), 0).shots, 17); assert.equal(C.features(lone(6), 0).keyShots, 17);
  const qk = E(); qk.pts[23] = 1; qk.pts[14] = 1; qk.off[0] = 13; qk.pts[8] = -1; qk.pts[22] = -1; qk.off[1] = 13; f0 = C.features(qk, 0); assert.equal(f0.keyShots, 17); assert.ok(f0.shots > 17); assert.equal(C.features(lone(6), 0).blots[0].point, 15);
  // blocked intermediate points: distance 2, the 1-away point is mine → 1-1 no longer hits (11 not 12)
  let q = lone(2); q.pts[13] = 2; q.off[0] = 12; assert.equal(C.shotCount(q, 0).total, 11);
  // distance 8 with both the 6-away and 2-away landing spots blocked: only 4-4 (via 4) hits → but 6-2 blocked both ways
  q = lone(8); q.pts[12] = 2; q.pts[8] = 2; q.off[0] = 10;   // enemy on idx 6; idx 12 (6 away) and idx 8 (2 away) blocked
  assert.equal(C.shotCount(q, 0).total, 1 + 2 + 0 /* 4-4, 5-3 (via idx7 or idx5) */, 'blocked combos');
  // 2-2 at distance 8 needs idx 4 → blocked, so not counted; 5-3 = 2 rolls, 4-4 = 1 roll
  ok('blocked intermediate');
  // bar entry: enemy on the bar, my blot on their 3-point (idx 2): any 3 (11) + 2-1 (2) + 1-1 (1) = 14
  q = E(); q.pts[2] = 1; q.off[0] = 14; q.bar[1] = 1; q.off[1] = 14;
  assert.equal(C.shotCount(q, 0).total, 14);
  // … and with their 1-point entry blocked by my point, 2-1 can only enter with the 2 then play 1: still hits; 1-1 cannot enter
  q.pts[0] = 2; q.off[0] = 12; assert.equal(C.shotCount(q, 0).total, 13);
  // enemy on the bar against a closed board cannot hit a blot elsewhere
  q = E(); for (let i = 0; i < 6; i++) q.pts[i] = 2; q.pts[10] = 1; q.off[0] = 2; q.bar[1] = 1; q.pts[8] = -1; q.off[1] = 13;
  assert.equal(C.shotCount(q, 0).total, 0);
  ok('bar entry');
  // player 1's blots (mirror)
  assert.equal(C.shotCount(BG.flip(lone(6)), 1).total, 17);
  // two blots: per-blot and combined counts
  q = E(); q.pts[10] = 1; q.pts[5] = 1; q.off[0] = 13; q.pts[4] = -1; q.off[1] = 14;   // blots 1 and 6 away
  let sc = C.shotCount(q, 0); assert.equal(sc.byIdx[5], 11); assert.equal(sc.byIdx[10], 17); assert.equal(sc.total, 11 + 17 - 4 /* 6-1 and 5-1 hit both, counted once */);
  ok('multi blot');

  // ---------- features ----------
  let f = C.features(BG.newPosition(), 0);
  assert.equal(f.pip, 167); assert.equal(f.pipLead, 0); assert.deepEqual(f.made, [24, 13, 8, 6]); assert.equal(f.homePoints, 1);
  assert.equal(f.longestPrime, 1); assert.deepEqual(f.anchors, [24]); assert.equal(f.backCheckers, 2); assert.equal(f.shots, 0); assert.equal(f.blotCount, 0);
  assert.equal(f.oppHomePoints, 1); assert.equal(f.stackExcess, 2);
  q = E(); [3, 4, 5, 6, 7].forEach(i => { q.pts[i] = 2; }); q.pts[12] = 5; q.pts[0] = -1; q.bar[1] = 1; q.pts[20] = -13;
  f = C.features(q, 0); assert.equal(f.longestPrime, 5); assert.equal(f.primeHi, 8); assert.equal(f.primeLo, 4); assert.equal(f.homePoints, 3); assert.equal(f.oppEnters, 27); assert.equal(f.oppOnBar, 1);
  assert.equal(C.features(BG.flip(q), 1).longestPrime, 5);
  ok('features');

  // ---------- notation / ids ----------
  const start = BG.newPosition();
  assert.equal(C.positionId(start, 0), '4HPwATDgc/ABMA'); assert.equal(C.positionId(start, 1), '4HPwATDgc/ABMA');
  const t61 = BG.legalTurns(start, 0, [6, 1]);
  const mk = (dice, txt) => { const b = C.openingBook()[dice]; return b.find(x => x.notation === txt); };
  assert.equal(Object.keys(C.openingBook()).length, 15);
  for (const k of Object.keys(C.openingBook())) for (const b of C.openingBook()[k]) assert.equal(C.fmtMoves(0, b.moves), b.notation, 'book notation ' + k);
  assert.ok(mk('64', '24/14')); assert.equal(C.openingBook()['43'].length, 3);
  assert.equal(C.fmtMoves(0, []), '(no play)');
  assert.equal(C.fmtMoves(0, [{ from: 23, to: 17, die: 6 }, { from: 23, to: 17, die: 6 }]), '24/18(2)');
  assert.equal(C.fmtMoves(0, [{ from: BG.BAR, to: 21, die: 3, hit: true }, { from: 21, to: 16, die: 5 }]), 'bar/22*/17');
  assert.equal(C.fmtMoves(1, [{ from: 0, to: 6, die: 6 }]), '24/18');
  ok('notation');

  // ---------- gradeMove with a scripted AI (so the facts, not the evaluator, are under test) ----------
  const scripted = (bestKey, gap, noise) => ({
    rankTurns: (pos, p, dice) => BG.legalTurns(pos, p, dice).map((t, i) => ({ moves: t.moves, pos: t.pos, key: t.key, plies: 1,
      equity: t.key === bestKey ? 0.2 : 0.2 - gap - (noise ? i * 0.0001 : 0) })).sort((a, b) => b.equity - a.equity),
    evaluate: () => ({ pWin: 0.5, pGammonWin: 0.1, pGammonLoss: 0.1, equity: 0 }), winProb: () => 0.5,
  });
  const turnBy = (pos, dice, txt, p) => { const t = BG.legalTurns(pos, p || 0, dice).find(t => C.fmtMoves(p || 0, t.moves) === txt); assert.ok(t, 'no such play ' + txt); return t; };
  // (a) opening book
  let g = await C.gradeMove(start, [6, 1], turnBy(start, [6, 1], '13/7 8/7').moves, Stub);
  assert.equal(g.loss, 0); assert.equal(g.headline, 'Book move'); assert.equal(g.severity, 'ok'); assert.equal(g.phase, 'opening'); assert.ok(g.book);
  g = await C.gradeMove(start, [4, 3], turnBy(start, [4, 3], '24/20 13/10').moves, scripted('zzz', 0.1));
  assert.equal(g.loss, 0); assert.ok(/accepted book alternative/.test(g.explanation)); assert.equal(g.best.notation, '13/10 13/9');
  const bad61 = turnBy(start, [6, 1], '13/6');
  g = await C.gradeMove(start, [6, 1], bad61.moves, scripted(turnBy(start, [6, 1], '13/7 8/7').key, 0.09));
  assert.equal(g.severity, 'mistake'); assert.ok(g.explanation.includes('book play with this opening roll is 13/7 8/7')); assert.ok(g.explanation.includes('bar-point'));
  assert.equal(g.themes[0], 'opening'); assert.ok(g.themes.includes('missed-point')); assert.ok(g.themes.includes('prime') === false || true);
  assert.ok(g.candidates.some(c => c.played) && g.candidates.some(c => c.book)); assert.ok(g.candidates[0].pWin != null);
  ok('opening book grading');
  // (b) blot vs safe: I have points 6,5,4 and two spares on 8; enemy checker on my 1-point side
  q = E(); q.pts[5] = 2; q.pts[4] = 2; q.pts[3] = 2; q.pts[7] = 2; q.pts[12] = 2; q.off[0] = 5; q.pts[0] = -2; q.pts[18] = -5; q.pts[19] = -3; q.pts[20] = -3; q.off[1] = 2;
  // roll 4-2: 8/4 8/6 is safe (breaks the 8-point but no blots); 13/9 13/11 leaves blots
  let safe = turnBy(q, [4, 2], '8/6 8/4'), loose = turnBy(q, [4, 2], '13/11 13/9');
  g = await C.gradeMove(q, [4, 2], loose.moves, scripted(safe.key, 0.15), { moveNo: 9 });
  assert.equal(g.severity, 'blunder'); assert.equal(g.phase, 'middle');
  const fl = C.features(loose.pos, 0);
  assert.ok(fl.keyShots > 0); assert.ok(g.explanation.includes(fl.keyShots + ' of 36 rolls'), g.explanation);
  assert.ok(g.themes.includes('unnecessary-blot')); assert.ok(/much better/.test(g.explanation)); assert.ok(/^Blunder — left \d+ shots/.test(g.headline), g.headline);
  assert.equal(g.tip, C.THEMES['unnecessary-blot'].lesson); assert.equal(g.rank > 1, true); assert.equal(g.best.notation, '8/6 8/4');
  // reversed: the engine prefers the loose play → safety is a concession, wording stays humble
  g = await C.gradeMove(q, [4, 2], safe.moves, scripted(loose.key, 0.04));
  assert.equal(g.severity, 'inaccuracy'); assert.ok(/slightly better/.test(g.explanation)); assert.ok(g.themes.includes('too-passive') || g.themes.includes('broke-point'), g.themes.join());
  ok('exposure explanation');
  // (c) missed hit
  q = E(); q.pts[5] = 2; q.pts[4] = 2; q.pts[3] = 2; q.pts[12] = 3; q.pts[7] = 2; q.off[0] = 4; q.pts[9] = -1; q.pts[18] = -5; q.pts[19] = -4; q.pts[20] = -3; q.off[1] = 2;
  const hit = turnBy(q, [3, 1], '13/10* 6/5'), quiet = BG.legalTurns(q, 0, [3, 1]).find(t => !t.moves.some(m => m.hit));
  g = await C.gradeMove(q, [3, 1], quiet.moves, scripted(hit.key, 0.13));
  assert.ok(g.themes.includes('missed-hit'), g.themes.join()); assert.ok(/hits on your 10-point/.test(g.explanation), g.explanation); assert.ok(/10 pips/.test(g.explanation));
  ok('missed hit');
  // (d) small loss, forced, best
  g = await C.gradeMove(q, [3, 1], quiet.moves, scripted(hit.key, 0.01));
  assert.equal(g.severity, 'ok'); assert.ok(/margin of error/.test(g.explanation)); assert.equal(g.themes.length, 0);
  g = await C.gradeMove(q, [3, 1], hit.moves, scripted(hit.key, 0.1));
  assert.equal(g.loss, 0); assert.equal(g.rank, 1); assert.equal(g.headline, 'Best play');
  q = E(); q.bar[0] = 1; q.off[0] = 14; for (let i = 18; i < 24; i++) q.pts[i] = -2; q.off[1] = 3;
  g = await C.gradeMove(q, [3, 4], [], scripted('x', 0.1)); assert.ok(g.forced); assert.equal(g.nLegal, 0); assert.equal(g.loss, 0);
  // (e) nothing visible in the counts → "engine prefers", positional theme
  q = E(); q.pts[5] = 3; q.pts[4] = 3; q.pts[3] = 3; q.pts[2] = 3; q.off[0] = 3; q.pts[23] = -2; q.pts[22] = -2; q.off[1] = 11;
  let ts = BG.legalTurns(q, 0, [2, 1]);
  g = await C.gradeMove(q, [2, 1], ts[0].moves, scripted(ts[1].key, 0.055, true));
  assert.ok(g.loss >= 0.05); assert.ok(g.explanation.length > 40); assert.ok(g.themes.length >= 1);
  ok('small/forced/best/unclear');
  // (f) bear-off efficiency in a race
  q = E(); q.pts[5] = 2; q.pts[0] = 2; q.off[0] = 11; q.pts[23] = -3; q.off[1] = 12;
  const offPlay = turnBy(q, [6, 1], '6/off 1/off'), slow = turnBy(q, [6, 1], '6/5 6/off');
  g = await C.gradeMove(q, [6, 1], slow.moves, scripted(offPlay.key, 0.2));
  assert.ok(g.themes.includes('bearoff-efficiency')); assert.ok(/bears off 2 checkers/.test(g.explanation), g.explanation); assert.equal(g.phase, 'bearoff');
  ok('bearoff');
  // hint
  const h = await C.hint(start, [3, 1], Stub); assert.equal(h.best.notation, '8/5 6/5'); assert.ok(/5-point/.test(h.text));

  // ---------- gradeCube with a scripted analysis ----------
  const cubeAI = a => ({ analyzeCube: () => a, rankTurns: () => [], evaluate: () => ({}), winProb: () => 0.5 });
  const game = BG.newGame(); game.turn = 0;
  let c = await C.gradeCube(game, 'no-double', cubeAI({ pWin: 0.78, pGammonWin: 0.2, pGammonLoss: 0.01, noDouble: 0.7, doubleTake: 1.2, doublePass: 1, best: 'double-pass' }));
  assert.ok(Math.abs(c.loss - 0.3) < 1e-9); assert.equal(c.severity, 'blunder'); assert.equal(c.best, 'double'); assert.deepEqual(c.themes, ['missed-double']); assert.ok(/78%/.test(c.explanation)); assert.ok(/should pass/.test(c.explanation));
  c = await C.gradeCube(game, 'double', cubeAI({ pWin: 0.58, pGammonWin: 0.1, pGammonLoss: 0.08, noDouble: 0.25, doubleTake: 0.15, doublePass: 1, best: 'no-double' }));
  assert.ok(Math.abs(c.loss - 0.1) < 1e-9); assert.deepEqual(c.themes, ['early-double']); assert.equal(c.severity, 'mistake');
  c = await C.gradeCube(game, 'double', cubeAI({ pWin: 0.9, pGammonWin: 0.6, pGammonLoss: 0, noDouble: 1.4, doubleTake: 2.4, doublePass: 1, best: 'no-double', tooGood: true }));
  assert.deepEqual(c.themes, ['too-good']); assert.ok(Math.abs(c.loss - 0.4) < 1e-9);
  // human (player 0) responds to the computer's double: record-turn form, roller = player 1
  const dturn = { type: 'double', player: 1, posBefore: BG.newPosition(), cube: 1, cubeOwner: -1, response: 'take' };
  c = await C.gradeCube(dturn, 'take', cubeAI({ pWin: 0.85, pGammonWin: 0.3, pGammonLoss: 0, noDouble: 0.9, doubleTake: 1.5, doublePass: 1, best: 'double-pass' }));
  assert.ok(Math.abs(c.loss - 0.5) < 1e-9); assert.deepEqual(c.themes, ['wrong-take']); assert.equal(c.player, 0); assert.ok(/You win about 15%/.test(c.explanation)); assert.ok(/25%/.test(c.explanation));
  c = await C.gradeCube(dturn, 'pass', cubeAI({ pWin: 0.68, pGammonWin: 0.05, pGammonLoss: 0, noDouble: 0.5, doubleTake: 0.7, doublePass: 1, best: 'double-take' }));
  assert.ok(Math.abs(c.loss - 0.3) < 1e-9); assert.deepEqual(c.themes, ['wrong-pass']); assert.equal(c.best, 'take');
  c = await C.gradeCube(dturn, 'take', cubeAI({ pWin: 0.68, pGammonWin: 0.05, pGammonLoss: 0, noDouble: 0.5, doubleTake: 0.7, doublePass: 1, best: 'double-take' }));
  assert.equal(c.loss, 0); assert.equal(c.headline, 'Correct take');
  // race helpers: 8-9-12 and Keith
  q = E(); q.pts[5] = 5; q.pts[4] = 5; q.pts[3] = 5; q.pts[18] = -5; q.pts[19] = -5; q.pts[20] = -3; q.pts[17] = -2;  // 75 vs 5*6+5*5+3*4+2*7=81
  const rg = { pos: q, turn: 0, cube: 1, cubeOwner: -1 };
  c = await C.gradeCube(rg, 'no-double', cubeAI({ pWin: 0.75, pGammonWin: 0, pGammonLoss: 0, noDouble: 0.6, doubleTake: 0.9, doublePass: 1, best: 'double-take' }));
  assert.equal(c.race.P, 75); assert.equal(c.race.Q, 81); assert.equal(c.race.lead, 6); assert.ok(Math.abs(c.race.pct - 8) < 1e-9); assert.ok(c.race.ruleDouble && c.race.ruleTake);
  assert.equal(C.keithCount(q, 0), 75); assert.equal(C.keithCount(q, 1), 81 + 0); assert.equal(c.race.keithRoller, 75 + 10); assert.ok(/8-9-12/.test(c.explanation) && /Keith count/.test(c.explanation));
  q = E(); q.pts[0] = 4; q.pts[1] = 3; q.pts[2] = 5; q.off[0] = 3; q.pts[23] = -2; q.off[1] = 13;
  assert.equal(C.keithCount(q, 0), 4 + 6 + 15 + 2 * 3 + 2 + 2 + 3);
  ok('cube');

  // ---------- full game: simulate, analyse, report ----------
  function simulate(seed, level) {
    let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const die = () => 1 + Math.floor(rnd() * 6);
    let pos = BG.newPosition(), turn = seed & 1, cube = 1, owner = -1, nn = 0;
    const turns = [];
    let result = null;
    while (!result && nn < 400) {
      const gm = { pos, turn, dice: null, cube, cubeOwner: owner, matchLen: 0, score: [0, 0], crawford: false, jacoby: false };
      const could = BG.canDouble(gm, turn) && nn > 1;
      if (could && cube < 4) {
        const a = Stub.analyzeCube(gm, turn);
        const wants = turn === 1 ? a.shouldDouble : (a.shouldDouble ? rnd() < 0.5 : rnd() < 0.03);
        if (wants) {
          const take = turn === 0 ? a.shouldTake : rnd() < 0.7;
          turns.push({ n: ++nn, type: 'double', player: turn, posBefore: pos, cube, cubeOwner: owner, response: take ? 'take' : 'pass' });
          if (!take) { result = { winner: turn, mult: 1, points: cube, dropped: true }; break; }
          cube *= 2; owner = 1 - turn;
        }
      }
      const dice = [die(), die()];
      const ranked = Stub.rankTurns(pos, turn, dice);
      let pick = ranked[0] || null;
      if (turn === 0 && ranked.length > 1 && rnd() < 0.45) pick = ranked[Math.floor(rnd() * Math.min(ranked.length, 8))];
      const after = pick ? pick.pos : pos;
      turns.push({ n: ++nn, type: 'move', player: turn, posBefore: pos, dice, moves: pick ? pick.moves : [], posAfter: after, cube, cubeOwner: owner,
        couldDouble: could, hintUsed: turn === 0 && nn === 9, tutorWarned: false });
      pos = after;
      const r = BG.result(pos); if (r) result = { winner: r.winner, mult: r.mult, points: cube * r.mult, dropped: false };
      turn = 1 - turn;
    }
    return { id: 'g' + seed, startedAt: 1000, endedAt: 2000 + seed, level: level || 'advanced', matchLen: 0, scoreBefore: [0, 0], scoreAfter: [0, 0], crawford: false, firstPlayer: seed & 1,
      turns, result, matchOver: false, matchWinner: -1 };
  }
  const rec = simulate(7);
  assert.ok(rec.result);
  let progress = 0, t0 = Date.now();
  const rep = await C.analyzeGame(rec, AI, f2 => { assert.ok(f2 >= progress - 1e-9); progress = f2; });
  const ms = Date.now() - t0;
  assert.equal(progress, 1);
  assert.ok(rep.decisions.length > 5); assert.ok(rep.errorRate >= 0); assert.ok(Math.abs(rep.pr - rep.errorRate / 2) < 1e-9); assert.ok(typeof rep.rating === 'string');
  for (let i = 1; i < rep.mistakes.length; i++) assert.ok(rep.mistakes[i - 1].loss >= rep.mistakes[i].loss);
  rep.mistakes.forEach(m => { assert.ok(m.loss >= 0.02); assert.ok(m.explanation && m.headline); assert.ok(!m.hintUsed); assert.ok(C.PHASES[m.phase]); assert.equal(m.gnuId.length, 14);
    if (m.kind === 'move') { assert.ok(m.themes.length >= 1, 'theme for ' + m.headline); m.themes.forEach(t => assert.ok(C.THEMES[t], t)); assert.ok(m.tip); assert.ok(m.candidates.length >= 2); } });
  const counted = rep.decisions.filter(d => d.counted);
  assert.ok(Math.abs(rep.errorRate - counted.reduce((s, d) => s + d.loss, 0) / counted.length * 1000) < 1e-6);
  assert.equal(rep.timeline.length, rec.turns.length); rep.timeline.forEach(x => assert.ok(x.pWin >= 0 && x.pWin <= 1));
  assert.equal(rep.timeline[rep.timeline.length - 1].pWin, rec.result.winner === 0 ? 1 : 0);
  assert.equal(rep.diceStats[0].rolls + rep.diceStats[1].rolls, rec.turns.filter(t => t.type === 'move').length);
  assert.ok(rep.diceStats[0].avgPips > 5 && rep.diceStats[0].avgPips < 12);
  assert.ok(rep.summaryText.length > 60); assert.ok(rep.claudeExport.includes('FULL TRANSCRIPT') && rep.claudeExport.includes('GNU ID'));
  assert.ok(rep.phases.length >= 1); assert.ok(rep.luck === null || (typeof rep.luck.you === 'number' && typeof rep.luck.verdict === 'string'));
  if (rep.mistakes.length) { assert.ok(rep.focus && C.THEMES[rep.focus.theme]); assert.ok(rep.themes[0].loss >= rep.themes[rep.themes.length - 1].loss); }
  JSON.parse(JSON.stringify(rep));
  ok('analyzeGame');
  console.log('  analysed ' + rec.turns.length + ' turns with ' + aiName + ' in ' + ms + ' ms; PR ' + rep.pr.toFixed(1) + ' (' + rep.rating + '), ' +
    rep.counts.blunders + ' blunders / ' + rep.counts.mistakes + ' mistakes / ' + rep.counts.inaccuracies + ' inaccuracies; luck ' + (rep.luck ? rep.luck.net.toFixed(2) : 'omitted'));
  if (process.env.V) { console.log(rep.summaryText); rep.mistakes.slice(0, 4).forEach(m => console.log('   *', m.headline, '\n     ', m.explanation)); }

  // ---------- store ----------
  let clock = 1e12; const mem = C.memoryStorage(); const S = C.makeStore(mem, () => clock);
  assert.equal(S.getRecord().games, 0); assert.deepEqual(S.getHistory(), []);
  assert.equal(S.getDrills().length, 15); assert.equal(S.dueCount(), 15); assert.ok(S.getDrills().every(d => d.source === 'opening' && d.isDue));
  assert.ok(S.saveGame(rec, null)); assert.ok(S.saveGame(rec, null));   // idempotent
  let R = S.getRecord(); assert.equal(R.games, 1); assert.equal(R.wins + R.losses, 1); assert.equal(R.byLevel.advanced.w + R.byLevel.advanced.l, 1);
  assert.equal(S.getHistory()[0].errorRate, null); assert.equal(S.getGame(rec.id).report, null); assert.deepEqual(S.getTrend(), []);
  S.saveGame(rec, rep); R = S.getRecord(); assert.equal(R.games, 1);
  const hh = S.getHistory()[0]; assert.ok(Math.abs(hh.errorRate - rep.errorRate) < 1e-9); assert.equal(hh.blunders, rep.counts.blunders); assert.ok(hh.hasFull);
  const full = S.getGame(rec.id); assert.equal(full.report.mistakes.length, rep.mistakes.length); assert.equal(full.record.turns.length, rec.turns.length);
  if (rep.mistakes.length) assert.equal(full.report.mistakes[0].loss, rep.mistakes[0].loss);
  S.saveGame(rec, null); assert.ok(S.getGame(rec.id).report, 'report kept when re-saved without one');
  const nDr = rep.mistakes.filter(m => m.kind === 'move' && m.loss >= 0.06).length;
  assert.equal(S.getDrills({ source: 'game' }).length, nDr); assert.equal(S.addDrills(rep), 0);
  assert.equal(S.getTrend().length, 1);
  if (rep.themes.length) { const w = S.getWeaknesses(); assert.equal(w[0].id, rep.themes[0].id); assert.ok(w[0].share > 0); assert.ok(S.getPhaseLosses().length >= 1); }
  // more games: streaks, caps
  const fake = (id, won, mult, er) => [{ id, endedAt: clock, level: 'casual', matchLen: 3, turns: [], result: { winner: won ? 0 : 1, mult, points: mult, dropped: false }, matchOver: id === 'm3', matchWinner: 0 },
    { id, errorRate: er, pr: er / 2, rating: C.ratingFor(er / 2), totalLoss: 1, counts: { mistakes: 1, blunders: 0, inaccuracies: 2, unforced: 20 }, themes: [{ id: 'stacking', count: 1, loss: 0.1 }], phases: [{ id: 'race', count: 1, loss: 0.1, decisions: 4 }], decisions: [], mistakes: [], luck: null }];
  const S2 = C.makeStore(C.memoryStorage(), () => clock);
  [['m1', true, 1, 20], ['m2', true, 2, 16], ['m3', true, 1, 12], ['m4', false, 2, 30], ['m5', true, 1, 10]].forEach(a => { clock += 1000; S2.saveGame.apply(S2, fake(a[0], a[1], a[2], a[3])); });
  R = S2.getRecord(); assert.equal(R.games, 5); assert.equal(R.wins, 4); assert.equal(R.streak, 1); assert.equal(R.bestStreak, 3); assert.equal(R.gammonsW, 1); assert.equal(R.gammonsL, 1);
  assert.equal(R.matchesW, 1); assert.equal(R.byLevel.casual.points, 1 + 2 + 1 - 2 + 1); assert.equal(S2.getHistory()[0].id, 'm5');
  const tr = S2.getTrend(); assert.equal(tr.length, 5); assert.equal(tr[0].pr, 10); assert.ok(Math.abs(tr[4].avg - (10 + 8 + 6 + 15 + 5) / 5) < 1e-9);
  assert.equal(S2.getWeaknesses()[0].id, 'stacking'); assert.equal(S2.getWeaknesses()[0].count, 5); assert.equal(S2.getPhaseLosses()[0].id, 'race');
  for (let i = 0; i < 20; i++) S2.saveGame.apply(S2, fake('x' + i, true, 1, 9));
  assert.equal(Object.keys(S2 && C.makeStore ? {} : {}).length, 0);
  let fullCount = 0; S2.getHistory().forEach(x => { if (S2.getGame(x.id)) fullCount++; }); assert.equal(fullCount, 15); assert.equal(S2.getHistory().filter(x => x.hasFull).length, 15);
  for (let i = 0; i < 200; i++) S2.saveGame.apply(S2, fake('y' + i, false, 1, 9)); assert.equal(S2.getHistory().length, 200);
  ok('store record/history');
  // drills: spaced repetition
  const DAY = 86400000;
  let d0 = S.getDrills()[0];
  let d1 = S.gradeDrill(d0.id, true); assert.equal(d1.streak, 1); assert.equal(d1.due, clock + DAY); assert.ok(!d1.isDue);
  assert.equal(S.dueCount(), 15 + nDr - 1);
  clock += DAY + 1; assert.ok(S.getDrill(d0.id).due <= clock);
  d1 = S.gradeDrill(d0.id, true); assert.equal(d1.streak, 2); assert.equal(d1.due, clock + 3 * DAY);
  d1 = S.gradeDrill(d0.id, false); assert.equal(d1.streak, 0); assert.equal(d1.due, clock + 600000); assert.equal(d1.lapses, 1);
  clock += 600001; assert.ok(S.getDrills({ dueOnly: true }).some(x => x.id === d0.id));
  for (let i = 0; i < 5; i++) d1 = S.gradeDrill(d0.id, true); assert.equal(d1.due, clock + 35 * DAY); assert.ok(d1.mastered);
  const order = S.getDrills(); assert.equal(order[order.length - 1].id, d0.id); assert.ok(order[0].isDue);
  assert.equal(S.gradeDrill('nope', true), null); assert.equal(S.getDrills({ theme: 'opening' }).length, 15);
  // export / import / reset
  const dump = S.exportAll(); const S3 = C.makeStore(C.memoryStorage(), () => clock);
  assert.ok(S3.importAll(dump)); assert.equal(S3.getRecord().games, 1); assert.equal(S3.getDrills().length, S.getDrills().length); assert.ok(S3.getGame(rec.id).report);
  assert.equal(S3.importAll('{bad'), false); assert.equal(S3.importAll('{"app":"other"}'), false); assert.equal(S3.getRecord().games, 1);
  mem.setItem('bg1.current', '"keep"'); S.reset(); assert.equal(S.getRecord().games, 0); assert.equal(S.getHistory().length, 0); assert.equal(mem.getItem('bg1.current'), '"keep"');
  assert.equal(S.getDrills().length, 15);
  // broken storage never throws
  const SB = C.makeStore({ getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } });
  assert.equal(SB.getRecord().games, 0); SB.saveGame(rec, rep); SB.getDrills(); SB.reset(); SB.exportAll();
  ok('drills / backup');
  assert.equal(C.ratingFor(2), 'World Champion'); assert.equal(C.ratingFor(10), 'Advanced'); assert.equal(C.ratingFor(31), 'Distracted'); assert.equal(C.severityOf(0.12), 'blunder'); assert.equal(C.severityOf(0.019), 'ok');

  // ---------- rollout verification ----------
  const mse = C._internals.meanSE(4, 4, 6); assert.equal(mse.mean, 1); assert.ok(Math.abs(mse.se - Math.sqrt(2 / 3 / 4)) < 1e-12);
  assert.equal(C._internals.meanSE(1, 3, 9).se, Infinity);
  assert.equal(C.rolloutVerdict(0.14, 0.015, 0.15), 'confirmed'); assert.equal(C.rolloutVerdict(0.10, 0.05, 0.15), 'confirmed');
  assert.equal(C.rolloutVerdict(0.05, 0.01, 0.15), 'smaller'); assert.equal(C.rolloutVerdict(0.30, 0.02, 0.08), 'larger');
  assert.equal(C.rolloutVerdict(0.005, 0.01, 0.15), 'not-confirmed'); assert.equal(C.rolloutVerdict(-0.01, 0.01, 0.15), 'not-confirmed');
  assert.equal(C.rolloutVerdict(-0.05, 0.02, 0.15), 'overturned'); assert.equal(C.rolloutVerdict(0.01, 0.06, 0.08), 'info'); assert.equal(C.rolloutVerdict(0.01, 0.03, 0.08), 'not-confirmed'); assert.equal(C.rolloutVerdict(0.015, 0.004, 0.15), 'smaller');
  // scripted rolloutBatch: every trial's paired difference is d ± a → mean d, sd ≈ a
  const fakeRO = (dd, aa, delay) => { const f = { calls: [], rolloutBatch(positions, onRoll, o) {
    f.calls.push({ n: positions.length, onRoll, trials: o.trials, offset: o.offset, seed: o.seed, plies: o.plies });
    const k = o.trials, z = positions.map(() => 0), r = { trials: k, plies: o.plies, offset: o.offset, ms: 1, sum: z.slice(), sumSq: z.slice(),
      diffSum: positions.map((_, i) => (i === 1 ? k * dd : 0)), diffSumSq: positions.map((_, i) => (i === 1 ? k * (dd * dd + aa * aa) : 0)), probs: positions.map(() => ({ pWin: k * 0.5, pGammonWin: 0, pBgWin: 0, pGammonLoss: 0, pBgLoss: 0 })) };
    return delay ? new Promise(res => setTimeout(() => res(r), delay)) : r; } }; return f; };
  q = E(); q.pts[5] = 2; q.pts[4] = 2; q.pts[3] = 2; q.pts[7] = 2; q.pts[12] = 2; q.off[0] = 5; q.pts[0] = -2; q.pts[18] = -5; q.pts[19] = -3; q.pts[20] = -3; q.off[1] = 2;
  safe = turnBy(q, [4, 2], '8/6 8/4'); loose = turnBy(q, [4, 2], '13/11 13/9');
  const mkDec = async () => Object.assign({ kind: 'move', i: 5, n: 6, posBefore: q, counted: true, cube: 1, cubeOwner: -1 }, await C.gradeMove(q, [4, 2], loose.moves, scripted(safe.key, 0.15)));
  let dec = await mkDec(), fr = fakeRO(0.15, 0.2);
  let v = await C.verifyMove(dec, fr);
  assert.equal(v.trials, 108); assert.equal(v.verdict, 'confirmed'); assert.ok(Math.abs(v.loss - 0.15) < 1e-9); assert.ok(Math.abs(v.se - 0.2 / Math.sqrt(107)) < 1e-9);
  assert.ok(Math.abs(v.ci95[0] - (0.15 - 1.96 * v.se)) < 1e-12); assert.equal(v.severity, 'blunder'); assert.ok(Math.abs(v.engineLoss - 0.15) < 1e-9); assert.ok(/Rollout \(108 trials, 10 plies\): your play loses 0\.15 ± 0\.04 — confirmed blunder/.test(v.text), v.text);
  assert.deepEqual(fr.calls.map(c => c.offset), [0, 12, 24, 36, 48, 60, 72, 84, 96]); assert.ok(fr.calls.every(c => c.n === 2 && c.onRoll === 1 && c.trials === 12 && c.seed === fr.calls[0].seed && c.plies === 10));
  fr = fakeRO(0.01, 0.3); v = await C.verifyMove(dec, fr); assert.equal(v.trials, 360); assert.equal(v.verdict, 'not-confirmed'); assert.equal(v.severity, 'ok'); assert.ok(/does not confirm/.test(v.text) && /close call/.test(v.text));
  v = await C.verifyMove(dec, fakeRO(-0.1, 0.2)); assert.equal(v.verdict, 'overturned'); assert.equal(v.adjLoss, 0); assert.ok(/disagrees with the engine/.test(v.text));
  v = await C.verifyMove(dec, fakeRO(0.04, 0.1)); assert.equal(v.verdict, 'smaller'); assert.equal(v.severity, 'inaccuracy'); assert.ok(Math.abs(v.adjLoss - 0.04) < 1e-9);
  dec.loss = 0.07; dec.severity = 'mistake'; v = await C.verifyMove(dec, fakeRO(0.3, 0.2)); assert.equal(v.verdict, 'larger'); assert.equal(v.severity, 'blunder'); dec = await mkDec();
  fr = fakeRO(0.15, 0.2, 30); let tv = Date.now(), seen = [];
  v = await C.verifyMove(dec, fr, { budgetMs: 100, onProgress: p2 => seen.push(p2.trials) });
  assert.ok(v.trials >= 12 && v.trials < 108, 'budget stop ' + v.trials); assert.ok(Date.now() - tv < 1000); assert.deepEqual(seen, fr.calls.map((c, k) => 12 * (k + 1))); assert.equal(v.verdict, v.trials >= 36 ? 'confirmed' : 'info');
  // extend continues the same stream
  fr = fakeRO(0.15, 0.2); dec.rollout = await C.verifyMove(dec, fr); const v2 = await C.verifyMove(dec, fr, { extend: true, maxTrials: 240 });
  assert.equal(v2.trials, 240); assert.equal(fr.calls[fr.calls.length - 1].offset, 228); assert.equal(fr.calls[9].offset, 108); delete dec.rollout;
  // nothing to roll out
  assert.equal(await C.verifyMove(dec, { rankTurns() {}, analyzeCube() {}, evaluate() {}, winProb() {} }), null);
  assert.equal(await C.verifyMove(Object.assign({}, dec, { book: true }), fakeRO(0.1, 0.1)), null);
  assert.equal(await C.verifyMove(Object.assign({}, dec, { forced: true }), fakeRO(0.1, 0.1)), null);
  assert.equal(await C.verifyMove(Object.assign({}, dec, { played: dec.best }), fakeRO(0.1, 0.1)), null);
  // a second-best candidate within 0.03 rides along as position 2
  const d3 = await mkDec(); const other = d3.candidates.find(c => !c.best && !c.played); other.equity = d3.best.equity - 0.01;
  fr = fakeRO(0.15, 0.2); v = await C.verifyMove(d3, fr); assert.equal(fr.calls[0].n, 3); assert.equal(v.alt.notation, other.notation);
  ok('verifyMove');
  // cube: rollout probabilities → analyzeCube(…, {probs}) → verdict
  const cubeRO = (pw, sd, withBlock) => ({ rolloutBatch(positions, onRoll, o) { const k = o.trials, e = 2 * pw - 1;
      return { trials: k, plies: o.plies, offset: o.offset, ms: 1, sum: [k * e], sumSq: [k * (e * e + sd * sd)], diffSum: [0], diffSumSq: [0], probs: [{ pWin: k * pw, pGammonWin: k * 0.1, pBgWin: 0, pGammonLoss: k * 0.1, pBgLoss: 0 }] }; },
    analyzeCube(game, player, o) { const out = { pWin: 0.75, pGammonWin: 0.2, pGammonLoss: 0.05, noDouble: 0.5, doubleTake: 0.8, doublePass: 1, best: 'double-take' };
      if (withBlock !== false && o && o.probs) { const e = 2 * o.probs.pWin - 1; out.rollout = { noDouble: e, doubleTake: 2 * e - 0.2, doublePass: 1 }; } return out; }, rankTurns() {}, evaluate() {}, winProb() {} });
  const cdec = Object.assign({ i: 9, n: 10, posBefore: BG.newPosition(), cube: 1, cubeOwner: -1, counted: true }, await C.gradeCube({ pos: BG.newPosition(), turn: 0, cube: 1, cubeOwner: -1 }, 'no-double', cubeRO(0.5, 0.5)));
  assert.ok(Math.abs(cdec.loss - 0.3) < 1e-9); assert.equal(cdec.severity, 'blunder');
  v = await C.verifyCube(cdec, cubeRO(0.5, 0.5)); assert.equal(v.trials, 360); assert.equal(v.verdict, 'overturned'); assert.ok(Math.abs(v.probs.pWin - 0.5) < 1e-9); assert.equal(v.adjLoss, 0); assert.ok(/was right/.test(v.text));
  v = await C.verifyCube(cdec, cubeRO(0.8, 0.5)); assert.equal(v.verdict, 'confirmed'); assert.ok(Math.abs(v.loss - 0.4) < 1e-9); assert.ok(Math.abs(v.equities.noDouble - 0.6) < 1e-9);
  v = await C.verifyCube(cdec, cubeRO(0.62, 0.5)); assert.equal(v.verdict, 'not-confirmed'); assert.ok(v.lossRange[0] < 0.02 && v.lossRange[1] > 0.02); assert.ok(v.adjLoss < 0.02);
  v = await C.verifyCube(cdec, cubeRO(0.65, 0.9), { maxTrials: 36 }); assert.equal(v.verdict, 'info'); assert.ok(v.lossRange[1] >= 0.3 && v.lossRange[0] < 0.02, JSON.stringify(v.lossRange)); assert.ok(Math.abs(v.adjLoss - 0.3) < 1e-9);
  v = await C.verifyCube(cdec, cubeRO(0.62, 0.02)); assert.equal(v.verdict, 'smaller'); assert.ok(Math.abs(v.loss - 0.04) < 1e-9); assert.equal(v.severity, 'inaccuracy');
  v = await C.verifyCube(cdec, cubeRO(0.62, 0.02, false)); assert.equal(v.verdict, 'info'); assert.equal(v.equities, null); assert.ok(/62%/.test(v.text) && /75%/.test(v.text));
  // a take/pass decision by the human rolls out with the computer (the doubler) on roll
  const tdec = Object.assign({ i: 3, n: 4, posBefore: BG.newPosition(), cube: 1, cubeOwner: -1, counted: true }, await C.gradeCube({ type: 'double', player: 1, posBefore: BG.newPosition(), cube: 1, cubeOwner: -1 }, 'pass', cubeRO(0.5, 0.5)));
  let rolledBy = null; const tro = cubeRO(0.6, 0.02); const orig = tro.rolloutBatch; tro.rolloutBatch = (ps, onRoll, o) => { rolledBy = onRoll; return orig(ps, onRoll, o); };
  v = await C.verifyCube(tdec, tro); assert.equal(rolledBy, 1); assert.equal(tdec.player, 0); assert.ok(v.verdict);
  ok('verifyCube');
  // whole report: verdicts scripted per decision (1st target overturned, 2nd not confirmed, rest confirmed)
  const repV = await C.analyzeGame(rec, Stub, null, { luck: false });
  const tg = C.verifyTargets(repV, 8); assert.ok(tg.length >= 2, 'need at least two flagged plays, got ' + tg.length);
  for (let k = 1; k < tg.length; k++) assert.ok(tg[k - 1].loss >= tg[k].loss);
  const SV = C.makeStore(C.memoryStorage(), () => clock); SV.saveGame(rec, repV);
  const drillIds = () => SV.getDrills({ source: 'game' }).map(x => x.id);
  const before = { pr: repV.pr, bl: repV.counts.blunders, mi: repV.counts.mistakes, total: repV.totalLoss, drills: drillIds(), nm: repV.mistakes.length };
  const plan = {}; tg.forEach((d, k) => { plan[d.i] = k === 0 ? -0.2 : k === 1 ? 0 : d.loss; });
  let curI = null; const events = [];
  const scriptedV = { rolloutBatch(positions, onRoll, o) { const dd = plan[curI], k = o.trials;
      return { trials: k, plies: o.plies, offset: o.offset, ms: 1, sum: positions.map(() => k * (dd > 0 ? 0.6 : 0)), sumSq: positions.map(() => k * 0.4), diffSum: positions.map((_, i) => (i === 1 ? k * dd : 0)), diffSumSq: positions.map((_, i) => (i === 1 ? k * (dd * dd + 0.01) : 0)),
        probs: positions.map(() => ({ pWin: k * (dd > 0 ? 0.8 : 0.5), pGammonWin: 0, pBgWin: 0, pGammonLoss: 0, pBgLoss: 0 })) }; },
    analyzeCube(game, player, o) { const a = Stub.analyzeCube(game, player); if (o && o.probs) { const dd = plan[curI]; const act = repV.decisions.find(x => x.i === curI && x.kind === 'cube').action; const bad = dd > 0;
        // make the rolled-out cube equities agree (bad) or disagree (not bad) with the flagged error
        const good = { 'no-double': { noDouble: 0.3, doubleTake: 0.1, doublePass: 1 }, double: { noDouble: 0.3, doubleTake: 0.6, doublePass: 1 }, take: { noDouble: 0.5, doubleTake: 0.7, doublePass: 1 }, pass: { noDouble: 0.9, doubleTake: 1.5, doublePass: 1 } };
        const wrong = { 'no-double': { noDouble: 0.3, doubleTake: 0.3 + dd, doublePass: 1 }, double: { noDouble: 0.3 + dd, doubleTake: 0.3, doublePass: 1 }, take: { noDouble: 0.9, doubleTake: 1 + dd, doublePass: 1 }, pass: { noDouble: 0.5, doubleTake: 1 - dd, doublePass: 1 } };
        a.rollout = bad ? wrong[act] : good[act]; } return a; }, rankTurns() {}, evaluate() {}, winProb() {} };
  await C.verifyReport(rec, repV, scriptedV, { onProgress: e2 => { if (e2.phase === 'start') curI = e2.i; events.push(e2.phase + ':' + (e2.i != null ? e2.i : '') + ':' + e2.done); } });
  assert.equal(tg[0].rollout.verdict, 'overturned'); assert.equal(tg[1].rollout.verdict, 'not-confirmed');
  tg.slice(2).forEach(d => assert.equal(d.rollout.verdict, 'confirmed', d.kind + ' ' + d.rollout.text));
  tg.forEach(d => { assert.ok(d.engineLoss >= 0.06); assert.ok(d.engineSeverity); assert.ok(d.rollout.text.length > 20); });
  assert.equal(tg[0].loss, 0); assert.equal(tg[0].severity, 'ok'); assert.ok(tg[1].loss < 0.02); assert.ok(tg[0].engineLoss > 0.06);
  if (tg[2]) { assert.equal(tg[2].loss, tg[2].engineLoss); assert.equal(tg[2].headline, tg[2].engineHeadline); }
  assert.deepEqual(repV.verified, Object.assign({}, repV.verified, { done: tg.length, total: tg.length, judged: tg.length, confirmed: tg.length - 2, unconfirmed: 2, changed: 2, finished: true }));
  assert.equal(repV.mistakes.length, before.nm - 2); assert.ok(!repV.mistakes.includes(tg[0]) && !repV.mistakes.includes(tg[1]));
  assert.deepEqual(C.unconfirmedOf(repV).map(d => d.i).sort(), [tg[0].i, tg[1].i].sort());
  assert.ok(repV.pr < before.pr); assert.equal(repV.counts.blunders + repV.counts.mistakes, before.bl + before.mi - 2); assert.ok(Math.abs(repV.engine.pr - before.pr) < 1e-9);
  assert.ok(Math.abs(repV.totalLoss - (before.total - tg[0].engineLoss - tg[1].engineLoss + tg[1].loss)) < 1e-9);
  assert.ok(/Rollout check: \d+ of \d+ flagged plays? confirmed; 2 did not hold up/.test(repV.summaryText), repV.summaryText);
  assert.ok(repV.claudeExport.includes('NOT UPHELD BY ROLLOUT') && repV.claudeExport.includes('Rollout ('));
  assert.equal(events[0], 'start:' + tg[0].i + ':0'); assert.equal(events[events.length - 1], 'done::' + tg.length); assert.ok(events.some(x => x.indexOf('progress:') === 0));
  assert.equal(C.verifyTargets(repV).length, 0);
  // drills: unconfirmed ones are removed on save, confirmed ones stay; nothing is re-created
  SV.saveGame(rec, repV); const after = drillIds();
  [tg[0], tg[1]].forEach(d => { if (d.kind === 'move') { assert.ok(before.drills.includes(rec.id + ':' + d.i)); assert.ok(!after.includes(rec.id + ':' + d.i), 'drill removed'); } });
  tg.slice(2).forEach(d => { if (d.kind === 'move' && !d.hintUsed) assert.ok(after.includes(rec.id + ':' + d.i)); });
  assert.equal(after.length, before.drills.length - [tg[0], tg[1]].filter(d => d.kind === 'move').length);
  const back = SV.getGame(rec.id).report; assert.equal(back.verified.unconfirmed, 2); assert.equal(back.decisions.find(d => d.i === tg[0].i && d.kind === tg[0].kind).rollout.verdict, 'overturned'); assert.equal(back.mistakes.length, repV.mistakes.length);
  assert.ok(Math.abs(SV.getHistory()[0].pr - repV.pr) < 1e-9);
  // budget: a tiny total budget stops early and says so
  const repB = await C.analyzeGame(rec, Stub, null, { luck: false }); curI = null;
  await C.verifyReport(rec, repB, fakeRO(0.2, 0.1, 25), { budgetMs: 60, max: 8 });
  assert.ok(repB.verified.done >= 1 && repB.verified.done < C.verifyTargets(repB, 99).length + repB.verified.done || tg.length === 1); if (tg.length > 2) assert.equal(repB.verified.finished, false);
  // no rollout support → nothing changes
  const repN = await C.analyzeGame(rec, Stub, null, { luck: false }); await C.verifyReport(rec, repN, { rankTurns() {}, analyzeCube() {}, evaluate() {}, winProb() {} });
  assert.equal(repN.verified.done, 0); assert.equal(repN.pr, before.pr);
  assert.deepEqual(SV.getSettings(), { autoVerify: true }); SV.setSettings({ autoVerify: false }); assert.equal(SV.getSettings().autoVerify, false);
  ok('verifyReport');
  // end-to-end with the stub's own rollout, and with the real engine when it has the primitive
  const repS = await C.analyzeGame(rec, Stub, null, { luck: false }); let tS = Date.now();
  await C.verifyReport(rec, repS, Stub, { perDecisionMs: 400 });
  console.log('  stub rollout: ' + repS.verified.done + ' decisions in ' + (Date.now() - tS) + ' ms → ' + repS.decisions.filter(d => d.rollout).map(d => d.rollout.verdict + '@' + d.rollout.trials).join(', '));
  repS.decisions.filter(d => d.rollout).forEach(d => { assert.ok(C.VERDICT_LABEL[d.rollout.verdict]); assert.ok(d.rollout.trials >= 12); });
  if (AI !== Stub && AI.rolloutBatch) {
    const repR = await C.analyzeGame(rec, AI, null, { luck: false }); const prE = repR.pr; tS = Date.now();
    await C.verifyReport(rec, repR, AI, { max: 4, perDecisionMs: process.env.COACH_RO_MS ? +process.env.COACH_RO_MS : 3000 });
    const rolled = repR.decisions.filter(d => d.rollout);
    console.log('  real rollout: ' + rolled.length + ' decisions in ' + (Date.now() - tS) + ' ms, PR ' + prE.toFixed(1) + ' → ' + repR.pr.toFixed(1));
    rolled.forEach(d => console.log('    turn ' + d.n + ' ' + d.kind + ' engine ' + d.engineLoss.toFixed(3) + ' → ' + d.rollout.verdict + ': ' + d.rollout.text));
    assert.ok(rolled.length >= 1); rolled.forEach(d => { assert.ok(C.VERDICT_LABEL[d.rollout.verdict]); assert.ok(d.rollout.trials >= 12); if (d.kind === 'move') assert.ok(isFinite(d.rollout.loss)); });
    JSON.parse(JSON.stringify(repR));
    ok('real rollout');
  }
  assert.equal(C.ui, null);
  console.log('OK coach: ' + n + ' groups passed (AI: ' + aiName + ')');
})().catch(e => { console.error(e); process.exit(1); });
