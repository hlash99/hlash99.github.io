// Grading at the match score: node tools/test_score.js
const BG = require('../engine.js');
globalThis.BG = BG;
try { globalThis.BGWild = require('../wnet.js'); } catch (e) { /* optional */ }
try { globalThis.BGNet = require('../net.js'); } catch (e) { /* optional */ }
const AI = globalThis.BGAI = require('../ai.js'), C = require('../coach.js');
const assert = require('assert');
const M = (matchLen, score, x) => Object.assign({ pos: null, turn: 0, cube: 1, cubeOwner: -1, matchLen, score, crawford: false, jacoby: false }, x);
(async () => {
  // weights: at double match point gammons are worth nothing extra
  const w = AI._internals ? AI._internals.outcomeWeights(M(5, [4, 4]), 0) : null;
  if (w) assert(Math.abs(w.w2 - 1) < 1e-9 && Math.abs(w.l2 - 1) < 1e-9, 'DMP gammon weight');
  // random game positions: the play the engine ranks first at the score must grade as no error at the score
  let n = 0, differ = 0, worst = { loss: 0 }, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, die = () => 1 + Math.floor(rnd() * 6);
  while (n < 120) {
    let pos = BG.newPosition(), p = 0;
    for (let k = 0; k < 60 && n < 120 && !BG.result(pos); k++) {
      const d = [die(), die()], legal = BG.legalTurns(pos, p, d);
      if (p === 0 && k > 6 && legal.length > 3 && !BG.isRace(pos)) {
        const g = M(5, [4, 4]), at = AI.rankTurns(pos, 0, d, { game: g })[0], money = AI.rankTurns(pos, 0, d)[0];
        n++;
        if (at.key !== money.key) {
          differ++;
          const right = await C.gradeMove(pos, d, at.moves, AI, { game: g }), old = await C.gradeMove(pos, d, at.moves, AI);
          assert(right.loss < 0.06, 'best play at the score graded ' + right.loss);
          if (old.loss > worst.loss) worst = { loss: old.loss, now: right.loss, play: right.played.notation, money: old.best.notation, dice: d };
        }
      }
      if (legal.length) pos = legal[Math.floor(rnd() * Math.min(legal.length, 6))].pos;
      p = 1 - p;
    }
  }
  console.log('DMP: ' + differ + ' of ' + n + ' positions have a different best play than for money; worst old verdict', worst);
  // rollouts score results at the match score too
  const pos = BG.newPosition(), a = AI.rolloutBatch([pos], 0, { trials: 36, plies: 6, game: M(5, [4, 4]) }), pr = a.probs[0];
  assert(Math.abs(a.sum[0] - (2 * pr.pWin - 36)) < 1e-6, 'DMP rollout = wins only');
  const b = AI.rolloutBatch([pos], 0, { trials: 36, plies: 6 }), q = b.probs[0];
  assert(Math.abs(b.sum[0] - (2 * q.pWin - 36 + q.pGammonWin + q.pBgWin - q.pGammonLoss - q.pBgLoss)) < 1e-3, 'money rollout unchanged');
  // a cube hint takes the cube decision out of the PR but leaves the checker play in
  const d = [3, 1], mv = BG.legalTurns(pos, 0, d)[0].moves, t = { n: 1, type: 'move', player: 0, posBefore: pos, dice: d, moves: mv, posAfter: BG.applyMoves(pos, 0, mv), cube: 1, cubeOwner: -1, couldDouble: true, hintUsed: false, cubeHint: true };
  const rep = await C.analyzeGame({ id: 'x', matchLen: 0, scoreBefore: [0, 0], turns: [t] }, AI, null, { luck: false });
  assert(rep.decisions.filter(x => x.kind === 'move').every(x => x.counted) && rep.decisions.filter(x => x.kind !== 'move').every(x => !x.counted), 'cube hint');
  assert.strictEqual(C.scoreText(C.scoreCtx(M(5, [4, 3], { crawford: true }))), 'Match to 5, you 4, opponent 3 (Crawford game)');
  console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
