/* Backgammon rules engine — pure, no DOM. Works in browsers (global BG), workers and Node.
 *
 * POSITION  pos = { pts:Int[24], bar:[n0,n1], off:[n0,n1] }
 *   pts[i] > 0  → that many checkers of player 0;  pts[i] < 0 → player 1.
 *   Player 0 travels from index 23 down to 0 (home board = idx 0..5) and bears off past idx 0.
 *   Player 1 travels from index 0 up to 23 (home board = idx 18..23) and bears off past idx 23.
 *   A player's own "point number" (standard notation): player 0 → idx+1, player 1 → 24-idx.
 * MOVE      { from: idx|BG.BAR, to: idx|BG.OFF, die: 1..6, hit: bool }
 * TURN      { moves:[MOVE...], pos: resulting position, key: string }
 * Positions are treated as immutable: every function returns fresh objects.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const BAR = 'bar', OFF = 'off';

  function newPosition() {
    const pts = new Array(24).fill(0);
    pts[23] = 2; pts[12] = 5; pts[7] = 3; pts[5] = 5;
    pts[0] = -2; pts[11] = -5; pts[16] = -3; pts[18] = -5;
    return { pts, bar: [0, 0], off: [0, 0] };
  }
  const clone = pos => ({ pts: pos.pts.slice(), bar: pos.bar.slice(), off: pos.off.slice() });
  const key = pos => pos.pts.join(',') + '|' + pos.bar.join(',') + '|' + pos.off.join(',');
  const sign = p => (p === 0 ? 1 : -1);
  /** count of player p's checkers on idx i (0 if empty or opponent's) */
  const count = (pos, p, i) => { const v = pos.pts[i] * sign(p); return v > 0 ? v : 0; };
  /** Mirror so player 1 becomes player 0 and vice versa (handy for single-perspective evaluators). */
  function flip(pos) {
    const pts = new Array(24);
    for (let i = 0; i < 24; i++) pts[i] = -pos.pts[23 - i] || 0;
    return { pts, bar: [pos.bar[1], pos.bar[0]], off: [pos.off[1], pos.off[0]] };
  }
  /** own point number (1..24) of idx for player p */
  const pointNo = (p, i) => (p === 0 ? i + 1 : 24 - i);
  const idxOf = (p, pointNumber) => (p === 0 ? pointNumber - 1 : 24 - pointNumber);

  function pip(pos, p) {
    let n = pos.bar[p] * 25;
    for (let i = 0; i < 24; i++) { const c = count(pos, p, i); if (c) n += c * pointNo(p, i); }
    return n;
  }
  function allHome(pos, p) {
    if (pos.bar[p]) return false;
    if (p === 0) { for (let i = 6; i < 24; i++) if (pos.pts[i] > 0) return false; }
    else { for (let i = 0; i < 18; i++) if (pos.pts[i] < 0) return false; }
    return true;
  }
  /** true when no further contact is possible (pure race) */
  function isRace(pos) {
    if (pos.bar[0] || pos.bar[1]) return false;
    let max0 = -1, min1 = 24;
    for (let i = 0; i < 24; i++) {
      if (pos.pts[i] > 0) max0 = i;
      else if (pos.pts[i] < 0 && min1 === 24) min1 = i;
    }
    return max0 < min1;
  }

  /** All legal single-checker moves for player p with one die (ignores the "use max dice" rule). */
  function singleMoves(pos, p, die) {
    const out = [], s = sign(p), pts = pos.pts;
    const open = t => pts[t] * s >= -1;
    const mk = (from, to) => out.push({ from, to, die, hit: to !== OFF && pts[to] * s === -1 });
    if (pos.bar[p] > 0) {
      const t = p === 0 ? 24 - die : die - 1;
      if (open(t)) mk(BAR, t);
      return out;
    }
    const home = allHome(pos, p);
    for (let i = 0; i < 24; i++) {
      if (pts[i] * s <= 0) continue;
      const t = p === 0 ? i - die : i + die;
      if (t >= 0 && t <= 23) { if (open(t)) mk(i, t); continue; }
      if (!home) continue;
      const dist = pointNo(p, i);
      if (die === dist) { mk(i, OFF); continue; }
      // die larger than needed: only allowed from the rearmost occupied point
      let behind = false;
      if (p === 0) { for (let j = i + 1; j <= 5; j++) if (pts[j] > 0) { behind = true; break; } }
      else { for (let j = 18; j < i; j++) if (pts[j] < 0) { behind = true; break; } }
      if (!behind) mk(i, OFF);
    }
    return out;
  }

  function applyMove(pos, p, m) {
    const n = clone(pos), s = sign(p);
    if (m.from === BAR) n.bar[p]--; else n.pts[m.from] -= s;
    if (m.to === OFF) { n.off[p]++; return n; }
    if (n.pts[m.to] * s === -1) { n.pts[m.to] = 0; n.bar[1 - p]++; }
    n.pts[m.to] += s;
    return n;
  }
  function applyMoves(pos, p, moves) { let n = pos; for (const m of moves) n = applyMove(n, p, m); return n; }

  const diceList = dice => (dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : [dice[0], dice[1]]);

  /** Every legal complete turn (max dice used, higher die if only one playable), one per distinct
   *  resulting position. Returns [] when the player has no legal move (must pass). */
  function legalTurns(pos, p, dice) {
    const results = [];
    let best = 0;
    const seen = new Set();
    function dfs(cur, left, moves) {
      let moved = false;
      const tried = new Set();
      for (let k = 0; k < left.length; k++) {
        const d = left[k];
        if (tried.has(d)) continue;
        tried.add(d);
        const ms = singleMoves(cur, p, d);
        if (!ms.length) continue;
        const rest = left.slice(0, k).concat(left.slice(k + 1));
        for (const m of ms) {
          moved = true;
          const nx = applyMove(cur, p, m);
          const kk = key(nx) + '#' + rest.join('');
          if (seen.has(kk)) continue;
          seen.add(kk);
          dfs(nx, rest, moves.concat([m]));
        }
      }
      if (!moved && moves.length) {
        if (moves.length > best) best = moves.length;
        results.push({ moves, pos: cur, key: key(cur) });
      }
    }
    dfs(pos, diceList(dice), []);
    let turns = results.filter(t => t.moves.length === best);
    if (best === 1 && dice[0] !== dice[1]) {
      const hi = Math.max(dice[0], dice[1]);
      if (turns.some(t => t.moves[0].die === hi)) turns = turns.filter(t => t.moves[0].die === hi);
    }
    const uniq = new Map();
    for (const t of turns) if (!uniq.has(t.key)) uniq.set(t.key, t);
    return Array.from(uniq.values());
  }

  function maxDepth(pos, p, left) {
    if (!left.length) return 0;
    let best = 0;
    const tried = new Set();
    for (let k = 0; k < left.length; k++) {
      const d = left[k];
      if (tried.has(d)) continue;
      tried.add(d);
      const ms = singleMoves(pos, p, d);
      if (!ms.length) continue;
      const rest = left.slice(0, k).concat(left.slice(k + 1));
      for (const m of ms) {
        const v = 1 + maxDepth(applyMove(pos, p, m), p, rest);
        if (v > best) best = v;
        if (best === left.length) return best;
      }
    }
    return best;
  }
  /** dice still unplayed after `prefix` moves of a turn rolled as `dice` */
  function remainingDice(dice, prefix) {
    const left = diceList(dice);
    for (const m of prefix) { const k = left.indexOf(m.die); if (k >= 0) left.splice(k, 1); }
    return left;
  }
  /** For interactive play: the single moves that may legally be played next, given the position
   *  at the START of the turn, the roll, and the moves already played this turn (prefix).
   *  Returns [] when the turn is complete (or no move was possible at all). */
  function nextMoves(startPos, p, dice, prefix) {
    prefix = prefix || [];
    const total = maxDepth(startPos, p, diceList(dice));
    if (prefix.length >= total) return [];
    const cur = applyMoves(startPos, p, prefix);
    const left = remainingDice(dice, prefix);
    let out = [];
    const tried = new Set();
    for (let k = 0; k < left.length; k++) {
      const d = left[k];
      if (tried.has(d)) continue;
      tried.add(d);
      const rest = left.slice(0, k).concat(left.slice(k + 1));
      for (const m of singleMoves(cur, p, d)) {
        if (prefix.length + 1 + maxDepth(applyMove(cur, p, m), p, rest) === total) out.push(m);
      }
    }
    if (total === 1 && dice[0] !== dice[1]) {
      const hi = Math.max(dice[0], dice[1]);
      if (out.some(m => m.die === hi)) out = out.filter(m => m.die === hi);
    }
    return out;
  }
  /** For interactive play: every square the checker on `from` can reach right now, including
   *  multi-die hops with the same checker. Returns [{to, path:[MOVE...]}] (shortest path per target). */
  function destinations(startPos, p, dice, prefix, from) {
    prefix = prefix || [];
    const out = new Map();
    (function walk(pre, src, path) {
      for (const m of nextMoves(startPos, p, dice, pre)) {
        if (m.from !== src) continue;
        const np = path.concat([m]);
        const prev = out.get(m.to);
        if (!prev || prev.path.length > np.length) out.set(m.to, { to: m.to, path: np });
        if (m.to !== OFF) walk(pre.concat([m]), m.to, np);
      }
    })(prefix, from, []);
    return Array.from(out.values());
  }
  /** number of dice that must be played this turn (0 = forced pass) */
  const turnLength = (pos, p, dice) => maxDepth(pos, p, diceList(dice));

  /** null while the game is on, else { winner, mult } — mult 1 single, 2 gammon, 3 backgammon. */
  function result(pos) {
    for (let p = 0; p < 2; p++) {
      if (pos.off[p] < 15) continue;
      const l = 1 - p;
      let mult = 1;
      if (pos.off[l] === 0) {
        mult = 2;
        let inHome = pos.bar[l] > 0;
        if (!inHome) {
          if (p === 0) { for (let i = 0; i <= 5; i++) if (pos.pts[i] < 0) inHome = true; }
          else { for (let i = 18; i <= 23; i++) if (pos.pts[i] > 0) inHome = true; }
        }
        if (inHome) mult = 3;
      }
      return { winner: p, mult };
    }
    return null;
  }

  // ---------- dice ----------
  function rollDie() {
    const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    if (c) {
      const b = new Uint8Array(1);
      do c.getRandomValues(b); while (b[0] >= 252); // 252 = 6*42 → unbiased
      return (b[0] % 6) + 1;
    }
    return 1 + Math.floor(Math.random() * 6);
  }
  const rollDice = () => [rollDie(), rollDie()];
  /** Opening roll: each side throws one die, ties are re-thrown. dice[0] is player 0's die.
   *  The higher die moves first and plays that roll. */
  function openingRoll() {
    let a, b, rerolls = 0;
    do { a = rollDie(); b = rollDie(); if (a === b) rerolls++; } while (a === b);
    return { dice: [a, b], first: a > b ? 0 : 1, rerolls };
  }

  // ---------- game / match / doubling cube ----------
  /** opts: { matchLen: 0 (money session, unlimited) | N points, jacoby: bool (money only),
   *          score:[a,b], crawford: bool, crawfordDone: bool } */
  function newGame(opts) {
    opts = opts || {};
    return {
      pos: newPosition(),
      turn: -1,                 // -1 until the opening roll decides
      dice: null,               // current roll, null = player on turn has not rolled yet
      cube: 1, cubeOwner: -1,   // -1 = centred
      matchLen: opts.matchLen || 0,
      score: (opts.score || [0, 0]).slice(),
      crawford: !!opts.crawford,         // THIS game is the Crawford game → no doubling
      crawfordDone: !!opts.crawfordDone, // Crawford game already played in this match
      jacoby: !!opts.jacoby && !(opts.matchLen > 0),
    };
  }
  /** May `player` offer a double right now? (own turn, before rolling, cube access, not Crawford,
   *  cube not already big enough to finish the match for the doubler). */
  function canDouble(game, player) {
    if (game.turn !== player || game.dice) return false;
    if (result(game.pos)) return false;
    if (game.cubeOwner !== -1 && game.cubeOwner !== player) return false;
    if (game.cube >= 64) return false;
    if (game.crawford) return false;
    if (game.matchLen > 0 && game.score[player] + game.cube >= game.matchLen) return false;
    return true;
  }
  /** Double accepted: cube doubles and passes to the taker. Mutates game. */
  function acceptDouble(game, doubler) { game.cube *= 2; game.cubeOwner = 1 - doubler; return game; }
  /** Points won for a finished game. `dropped` = loser declined a double (always cube×1). */
  function pointsFor(game, mult, dropped) {
    if (dropped) return game.cube;
    if (game.jacoby && game.cubeOwner === -1) return game.cube; // Jacoby: no gammons on a centred cube
    return game.cube * mult;
  }
  /** Add points to the match score. Returns { score, matchOver, matchWinner, next } where `next`
   *  holds the opts for newGame() of the following game (Crawford bookkeeping done). */
  function scoreGame(game, winner, points) {
    const score = game.score.slice();
    score[winner] += points;
    const L = game.matchLen;
    const matchOver = L > 0 && score[winner] >= L;
    let crawford = false, crawfordDone = game.crawfordDone || game.crawford;
    if (L > 0 && !matchOver && !crawfordDone && (score[0] === L - 1 || score[1] === L - 1)) crawford = true;
    return {
      score, matchOver, matchWinner: matchOver ? winner : -1,
      next: { matchLen: L, jacoby: game.jacoby, score, crawford, crawfordDone },
    };
  }

  // ---------- notation ----------
  function formatMove(p, m) {
    const f = m.from === BAR ? 'bar' : String(pointNo(p, m.from));
    const t = m.to === OFF ? 'off' : String(pointNo(p, m.to));
    return f + '/' + t + (m.hit ? '*' : '');
  }
  function formatTurn(p, dice, moves) {
    const head = dice[0] + '-' + dice[1] + ': ';
    if (!moves || !moves.length) return head + '(no play)';
    return head + moves.map(m => formatMove(p, m)).join(' ');
  }

  return {
    BAR, OFF, newPosition, clone, key, flip, sign, count, pointNo, idxOf, pip, allHome, isRace,
    singleMoves, applyMove, applyMoves, legalTurns, nextMoves, destinations, turnLength, remainingDice,
    result, rollDie, rollDice, openingRoll,
    newGame, canDouble, acceptDouble, pointsFor, scoreGame, formatMove, formatTurn,
  };
});
