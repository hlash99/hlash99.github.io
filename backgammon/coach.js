/* Backgammon coach — grading, explanations, game reports, progress store, review/stats overlays.
 * Global BGCoach (UMD). Logic is DOM-free and loads in Node; BGCoach.ui needs a browser.
 * The human is player 0 by convention; every "point number" in text is the mover's own numbering.
 * `ai` arguments accept BGAI itself (sync) or a BGAI.client() (promises) — both are awaited.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'), root);
  else root.BGCoach = factory(root.BG, root);
})(typeof self !== 'undefined' ? self : this, function (BG, root) {
  'use strict';
  const VERSION = 1;

  // =====================================================================================
  // Severity, rating bands, themes
  // =====================================================================================
  const SEVERITY = { ok: 0.02, inaccuracy: 0.06, mistake: 0.12, blunder: Infinity,
    order: ['ok', 'inaccuracy', 'mistake', 'blunder'],
    label: { ok: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' } };
  const CUBE_TOLERANCE = 0.05;
  function severityOf(loss) {
    return loss < SEVERITY.ok ? 'ok' : loss < SEVERITY.inaccuracy ? 'inaccuracy' : loss < SEVERITY.mistake ? 'mistake' : 'blunder';
  }
  /** XG "PR" bands (PR = average equity lost per unforced decision × 500). */
  const PR_BANDS = [
    { max: 2.5, label: 'World Champion' }, { max: 5, label: 'World Class' }, { max: 7.5, label: 'Expert' },
    { max: 12.5, label: 'Advanced' }, { max: 17.5, label: 'Intermediate' }, { max: 22.5, label: 'Casual Player' },
    { max: 30, label: 'Beginner' }, { max: Infinity, label: 'Distracted' }];
  function ratingFor(pr) {
    if (pr == null || isNaN(pr)) return '—';
    for (const b of PR_BANDS) if (pr < b.max) return b.label;
    return 'Distracted';
  }
  const PHASES = {
    opening: { id: 'opening', name: 'Opening' }, middle: { id: 'middle', name: 'Middle game' },
    race: { id: 'race', name: 'Race' }, bearoff: { id: 'bearoff', name: 'Bear-in & bear-off' },
    cube: { id: 'cube', name: 'Cube' } };

  const T = (id, name, lesson, advice) => ({ id, name, lesson, advice });
  const THEMES = {
    'opening': T('opening', 'Opening plays',
      'The 15 opening rolls have been solved by decades of analysis — learn the book play for each and you start every game on the right foot.',
      'Run the opening drills until all 15 rolls are automatic.'),
    'unnecessary-blot': T('unnecessary-blot', 'Unnecessary blots',
      'Before you let go of a checker, count the shots: a blot within 6 pips of an enemy checker is hit by 11 to 17 of the 36 rolls, one 7 or more away by 6 or fewer. Take a risk only when it buys something (a key point, a hit, an escape).',
      'Count the hitting rolls before you leave a blot, and ask what the risk buys you.'),
    'missed-hit': T('missed-hit', 'Missed hits',
      'When in doubt, hit. A hit takes away half the opponent\'s roll, costs them pips, and they may dance — it matters most when your home board has points made and theirs is weak.',
      'Look for every hit first; only then decide whether a quiet play is really better.'),
    'wrong-hit': T('wrong-hit', 'Hits that backfire',
      'A hit is not automatic: hitting loose in your own board against a strong enemy board, or breaking a key point to hit, can cost more than it gains. Weigh the return shots.',
      'Before hitting, count the return shots and what you give up to make the hit.'),
    'missed-point': T('missed-point', 'Missed point-making',
      'Points win games. Your 5-point, 4-point and bar-point (and the opponent\'s 5-point as an anchor) are the most valuable — when a roll makes one of them, that is usually the play.',
      'On every roll, check first whether two checkers can land together on a new point.'),
    'broke-point': T('broke-point', 'Breaking good points',
      'A made point is an asset you paid for. Keep your blocking points while enemy checkers are still behind them, and move spare checkers instead.',
      'Play your spares, not your points — break a point only when nothing else moves.'),
    'broke-anchor': T('broke-anchor', 'Breaking the anchor',
      'An anchor in the opponent\'s board is your insurance: it gives you a safe landing spot and keeps you in the game when you fall behind. Leave it only when you are clearly winning the race, or both checkers go together.',
      'Hold your anchor until the race favours you; do not leave one checker stranded.'),
    'prime': T('prime', 'Priming',
      'Consecutive points form a prime; four in a row is strong, five is crushing, six cannot be passed. When you have checkers to trap, extend the prime before anything else.',
      'Build points next to each other — think in walls, not single points.'),
    'home-board': T('home-board', 'Home board when they are on the bar',
      'With an enemy checker on the bar every extra home-board point matters: against n closed points they stay out on n×n of 36 rolls (9 with three points, 16 with four, 25 with five).',
      'When the opponent is on the bar, close points in your board before tidying up elsewhere.'),
    'too-passive': T('too-passive', 'Playing too safe',
      'The safest play is not always the best. Early on, and whenever the opponent\'s board is weak, a well-placed blot that builds a key point is worth a few shots — being hit costs little, the point gains a lot.',
      'Ask what the bold play wins when it works, not only what it loses when it is hit.'),
    'race-plan': T('race-plan', 'Race or contact? The wrong game plan',
      'Count pips, then choose a plan: ahead in the race — run, break contact, play safe; behind — keep contact, hold your anchor and points, and wait for a shot.',
      'Compare pip counts before each key decision: ahead = race, behind = stay and fight.'),
    'back-checkers': T('back-checkers', 'Stranded back checkers',
      'Your two back checkers get harder to extract as the opponent builds points in front of them. Get them moving, or anchored on a higher point, before the wall is built.',
      'Mobilise the back checkers early — split or run before you are primed.'),
    'stacking': T('stacking', 'Stacking and buried checkers',
      'Checkers piled six-high on one point, or buried on your 1- and 2-points, are out of play. Spread them where they act as builders for the points you still need.',
      'Keep checkers spread on useful points; avoid tall stacks and dead checkers deep in your board.'),
    'bearoff-safety': T('bearoff-safety', 'Bear-in / bear-off safety',
      'While the opponent still has a checker on the bar or in your board, safety beats speed: clear points from the back, keep an even number of checkers on your highest points, and do not leave a shot to take an extra checker off.',
      'Bearing off against contact: clear from the back and count the rolls that would leave a shot next turn.'),
    'bearoff-efficiency': T('bearoff-efficiency', 'Race and bear-off efficiency',
      'In a pure race only wastage matters: bring checkers home with as few pips as possible (aim for the 6-point), bear a checker off whenever you can, and fill gaps instead of piling onto low points.',
      'In a race, take checkers off when you can and avoid wasting pips on the low points.'),
    'missed-double': T('missed-double', 'Missed doubles',
      'Double when you are a solid favourite and your position could become too good to take after one good exchange. If the opponent should pass, every roll you play on undoubled is a risk taken for nothing.',
      'Before every roll when you hold or share the cube, ask: "would they take? would they still take after my best roll?"'),
    'early-double': T('early-double', 'Premature doubles',
      'Doubling gives the opponent the cube and its leverage for the rest of the game. A small edge — roughly under 65–68% with few gammons — is not enough; wait for a real threat.',
      'Wait until you have both a solid lead and a threat to lose your market.'),
    'too-good': T('too-good', 'Too good to double',
      'When you win a gammon very often, doubling the opponent out collects 1 point where playing on averages more. Play on for the gammon while the risk of losing is small.',
      'With a big gammon chance and little risk, keep the cube and play for two points.'),
    'wrong-take': T('wrong-take', 'Takes that should be passes',
      'To take you need about 25% wins (a little less when owning the cube helps, clearly more when you lose gammons). Below that, passing and losing 1 point is cheaper than playing for 2.',
      'Estimate your winning chances and gammon risk honestly: under about 25%, pass.'),
    'wrong-pass': T('wrong-pass', 'Passes that should be takes',
      'Passing costs a certain 1 point. Taking costs 2 only when you lose, wins 2 when you win, and gives you the cube — so with 25% or better winning chances and no big gammon danger, take.',
      'Do not pass out of fear: with a quarter of the wins and the cube on your side, taking is right.'),
    'positional': T('positional', 'Positional judgement',
      'Some differences are too subtle for simple counts: where spare checkers sit, which builders bear on which points, timing. Study the engine\'s choice in these spots and look for the pattern.',
      'Compare your play with the engine\'s on the board and ask what its checkers do next turn.'),
  };

  // =====================================================================================
  // Small helpers
  // =====================================================================================
  const ORD = ['0th', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th', '13th', '14th', '15th'];
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const pct = x => Math.round(x * 100) + '%';
  const eq = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(3);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function ptName(n) { return n === 7 ? 'bar-point' : n === 13 ? 'mid-point' : n + '-point'; }
  function yourPt(n) {
    if (n >= 19) return 'the opponent\'s ' + (25 - n) + '-point (your ' + n + '-point)';
    return 'your ' + ptName(n);
  }
  function listPts(ns) {
    const a = ns.map(n => ptName(n));
    return 'your ' + (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  }
  const START_KEY = BG.key(BG.newPosition());

  /** group single moves into checker journeys: [{from,to,hit,via:[{at,hit}]}] */
  function chains(moves) {
    const ch = [];
    for (const m of moves || []) {
      const c = ch.find(x => x.to === m.from && x.to !== BG.OFF);
      if (c) { c.via.push({ at: c.to, hit: c.hit }); c.to = m.to; c.hit = !!m.hit; c.n++; }
      else ch.push({ from: m.from, to: m.to, hit: !!m.hit, via: [], n: 1 });
    }
    return ch;
  }
  /** compact standard notation without the dice: "13/7 8/7", "24/18(2)", "bar/22*", "(no play)" */
  function fmtMoves(player, moves) {
    if (!moves || !moves.length) return '(no play)';
    const pn = i => (i === BG.BAR ? 'bar' : i === BG.OFF ? 'off' : String(BG.pointNo(player, i)));
    const ord = i => (i === BG.BAR ? 25 : i === BG.OFF ? 0 : BG.pointNo(player, i));
    const strs = chains(moves).sort((a, b) => ord(b.from) - ord(a.from) || ord(b.to) - ord(a.to)).map(c => {
      let s = pn(c.from);
      for (const v of c.via) if (v.hit) s += '/' + pn(v.at) + '*';
      return s + '/' + pn(c.to) + (c.hit ? '*' : '');
    });
    const out = [];
    for (const s of strs) { const e = out.find(o => o.s === s); if (e) e.k++; else out.push({ s, k: 1 }); }
    return out.map(o => o.s + (o.k > 1 ? '(' + o.k + ')' : '')).join(' ');
  }

  /** GNU Backgammon Position ID (14 chars). */
  function positionId(pos, onRoll) {
    const bits = [];
    const side = p => {
      for (let n = 1; n <= 24; n++) { const c = BG.count(pos, p, BG.idxOf(p, n)); for (let k = 0; k < c; k++) bits.push(1); bits.push(0); }
      for (let k = 0; k < pos.bar[p]; k++) bits.push(1); bits.push(0);
    };
    side(onRoll || 0); side(1 - (onRoll || 0));
    while (bits.length < 80) bits.push(0);
    const bytes = [];
    for (let b = 0; b < 10; b++) { let v = 0; for (let k = 0; k < 8; k++) v |= bits[b * 8 + k] << k; bytes.push(v); }
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let s = '';
    for (let i = 0; i < 10; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      s += A[a >> 2] + A[((a & 3) << 4) | ((b || 0) >> 4)];
      if (b !== undefined) s += A[((b & 15) << 2) | ((c || 0) >> 6)];
      if (c !== undefined) s += A[c & 63];
    }
    return s;
  }

  /** plain-text description of a position from `player`'s point of view */
  function positionText(pos, player) {
    const p = player || 0, o = 1 - p;
    const line = (who) => {
      const a = [];
      for (let n = 24; n >= 1; n--) { const c = BG.count(pos, who, BG.idxOf(p, n)); if (c) a.push(n + ':' + c); }
      return a.join(' ') + ' | bar ' + pos.bar[who] + ' | off ' + pos.off[who] + ' | pips ' + BG.pip(pos, who);
    };
    return 'You (points:checkers, you move 24→1): ' + line(p) + '\nOpp (same point numbering):            ' + line(o);
  }

  // =====================================================================================
  // Opening book (player 0 from the starting position)
  // =====================================================================================
  const BOOK_TEXT = {
    '21': ['13/11 6/5', '24/23 13/11'], '31': ['8/5 6/5'], '32': ['24/21 13/11', '13/11 13/10'],
    '41': ['24/23 13/9', '13/9 6/5'], '42': ['8/4 6/4'], '43': ['13/10 13/9', '24/21 13/9', '24/20 13/10'],
    '51': ['24/23 13/8', '13/8 6/5'], '52': ['24/22 13/8', '13/11 13/8'], '53': ['8/3 6/3'],
    '54': ['24/20 13/8', '13/9 13/8'], '61': ['13/7 8/7'], '62': ['24/18 13/11'], '63': ['24/18 13/10'],
    '64': ['8/2 6/2', '24/18 13/9', '24/14'], '65': ['24/13'] };
  let _book = null;
  /** → { '61': [{notation, moves, key, main}], ... } */
  function openingBook() {
    if (_book) return _book;
    _book = {};
    const start = BG.newPosition();
    for (const k of Object.keys(BOOK_TEXT)) {
      const dice = [+k[0], +k[1]], legal = BG.legalTurns(start, 0, dice);
      _book[k] = BOOK_TEXT[k].map((txt, j) => {
        const q = BG.clone(start);
        txt.split(' ').forEach(part => { const [f, t] = part.split('/').map(Number); q.pts[f - 1]--; q.pts[t - 1]++; });
        const turn = legal.find(t => t.key === BG.key(q));
        return turn ? { notation: txt, moves: turn.moves, key: turn.key, main: j === 0 } : null;
      }).filter(Boolean);
    }
    return _book;
  }
  function bookFor(pos, player, dice) {
    if (player !== 0 || !dice || dice[0] === dice[1] || BG.key(pos) !== START_KEY) return null;
    return openingBook()[String(Math.max(dice[0], dice[1])) + Math.min(dice[0], dice[1])] || null;
  }

  // =====================================================================================
  // Features
  // =====================================================================================
  /** Count the rolls (of 36) with which `player`'s opponent can hit at least one of player's blots.
   *  Exact: every roll is enumerated with the engine (direct + combination shots, blocked
   *  intermediate points, bar entry and forced-play rules all respected).
   *  → { total, byIdx: { idx: rolls that can hit the blot on idx } } */
  function shotCount(pos, player) {
    const opp = 1 - player, byIdx = {}, rolls = [];
    let total = 0;
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      const w = a === b ? 1 : 2, hitAt = new Set();
      for (const t of BG.legalTurns(pos, opp, [a, b])) for (const m of t.moves) if (m.hit) hitAt.add(m.to);
      if (hitAt.size) { total += w; rolls.push({ w, at: Array.from(hitAt) }); hitAt.forEach(i => { byIdx[i] = (byIdx[i] || 0) + w; }); }
    }
    return { total, byIdx, rolls };
  }

  /** Countable facts about `player`'s side of `pos`. Point numbers are the player's own (1..24).
   *  opts.shots === false skips the (slower) shot enumeration. */
  function features(pos, player, opts) {
    const o = opts || {}, opp = 1 - player;
    const checkers = new Array(25).fill(0), oppAt = new Array(25).fill(0);
    for (let n = 1; n <= 24; n++) {
      const i = BG.idxOf(player, n);
      checkers[n] = BG.count(pos, player, i); oppAt[n] = BG.count(pos, opp, i);
    }
    const made = [], blotPts = [], stacks = [];
    let homePoints = 0, backCheckers = pos.bar[player], outside = pos.bar[player], stackExcess = 0, maxStack = 0, oppHomePoints = 0;
    for (let n = 24; n >= 1; n--) {
      const c = checkers[n];
      if (c >= 2) { made.push(n); if (n <= 6) homePoints++; }
      if (c === 1) blotPts.push(n);
      if (c >= 5) stacks.push({ point: n, count: c });
      if (c > 4) stackExcess += c - 4;
      if (c > maxStack) maxStack = c;
      if (n >= 19) { backCheckers += c; if (oppAt[n] >= 2) oppHomePoints++; }
      if (n >= 7) outside += c;
    }
    let longestPrime = 0, primeHi = 0, run = 0;
    for (let n = 1; n <= 25; n++) {
      if (n <= 24 && checkers[n] >= 2) run++;
      else { if (run > longestPrime) { longestPrime = run; primeHi = n - 1; } run = 0; }
    }
    const race = BG.isRace(pos);
    let highest = 0; for (let n = 6; n >= 1; n--) if (checkers[n]) { highest = n; break; }
    let gaps = 0; for (let n = 1; n < highest; n++) if (!checkers[n]) gaps++;
    const pip = BG.pip(pos, player), oppPip = BG.pip(pos, opp);
    // shots = rolls hitting any blot; keyShots = the same, ignoring blots on my 22/23/24-points
    // (a back checker hit there loses 1–3 pips, so it is not what "leaving a shot" usually means)
    let shots = 0, keyShots = 0, byIdx = {};
    if (o.shots !== false && !race && blotPts.length) {
      const s = shotCount(pos, player); shots = s.total; byIdx = s.byIdx;
      for (const r of s.rolls) if (r.at.some(i => BG.pointNo(player, i) <= 21)) keyShots += r.w;
    }
    const blots = blotPts.map(n => ({ point: n, idx: BG.idxOf(player, n), shots: byIdx[BG.idxOf(player, n)] || 0 }));
    return {
      pip, oppPip, pipLead: oppPip - pip,
      onBar: pos.bar[player], oppOnBar: pos.bar[opp], off: pos.off[player],
      checkers, made, pointsMade: made.length, homePoints, oppHomePoints,
      longestPrime, primeHi, primeLo: longestPrime ? primeHi - longestPrime + 1 : 0,
      anchors: made.filter(n => n >= 19), backCheckers, outside,
      blots, blotCount: blots.length, shots, keyShots,
      stacks, stackExcess, maxStack, buried: race ? 0 : checkers[1] + checkers[2],
      race, contact: !race, allHome: BG.allHome(pos, player), gaps,
      oppEnters: pos.bar[opp] ? 36 - homePoints * homePoints : null,
      myEnters: pos.bar[player] ? 36 - oppHomePoints * oppHomePoints : null,
    };
  }

  /** Keith count for a pure race → adjusted pip count for one side (without the roller's 1/7). */
  function keithCount(pos, player) {
    const c = n => BG.count(pos, player, BG.idxOf(player, n));
    let k = BG.pip(pos, player);
    k += 2 * Math.max(0, c(1) - 1) + Math.max(0, c(2) - 1) + Math.max(0, c(3) - 3);
    for (let n = 4; n <= 6; n++) if (!c(n)) k++;
    return k;
  }

  // =====================================================================================
  // AI adapter
  // =====================================================================================
  function wrapAI(ai) {
    if (ai && ai.__bgcWrapped) return ai;
    if (!ai) {
      const g = root && root.BGAI;
      if (!g) throw new Error('BGCoach: no AI available');
      ai = g.client ? (wrapAI._client || (wrapAI._client = g.client())) : g;
    }
    const w = { __bgcWrapped: true, raw: ai };
    ['rankTurns', 'analyzeCube', 'evaluate', 'winProb'].forEach(k => {
      w[k] = (...a) => { try { return Promise.resolve(ai[k](...a)); } catch (e) { return Promise.reject(e); } };
    });
    if (typeof ai.rolloutBatch === 'function') w.rolloutBatch = (...a) => { try { return Promise.resolve(ai.rolloutBatch(...a)); } catch (e) { return Promise.reject(e); } };
    return w;
  }

  // =====================================================================================
  // Move explanations
  // =====================================================================================
  const POINT_VALUE = { 1: .15, 2: .3, 3: .55, 4: .85, 5: 1, 6: .9, 7: .8, 8: .5, 9: .4, 10: .35, 11: .35, 12: .3, 13: .35,
    18: .5, 19: .3, 20: .85, 21: .75, 22: .45, 23: .3, 24: .25 };
  const pv = n => POINT_VALUE[n] || 0.25;
  const hitPoints = (player, moves) => (moves || []).filter(m => m.hit).map(m => BG.pointNo(player, m.to));

  /** Feature differences between the played and the best position.
   *  → { pro:[facts favouring the best play], con:[facts favouring the played one] }, each fact
   *  { theme, w (rough importance), you (what your play does), best (what the best play does), short, extra:[themes] } */
  function compareFacts(before, played, best, player, playedMoves, bestMoves) {
    const opp = 1 - player;
    const f0 = features(before, player, { shots: false }), fp = features(played, player), fb = features(best, player);
    const pro = [], con = [];
    const contactAfter = !(fp.race && fb.race);

    // --- exposure -----------------------------------------------------------------------
    const riskOf = f => {
      if (!f.keyShots) return 0;
      const worst = f.blots.filter(b => b.point <= 21).sort((a, b) => b.shots - a.shots || a.point - b.point)[0] || { point: 21 };
      return (f.keyShots / 36) * (0.12 + 0.30 * (25 - worst.point) / 24 + 0.04 * f.oppHomePoints);
    };
    const d = fp.keyShots - fb.keyShots;
    const shotsTxt = f => {
      const ex = f.blots.filter(b => b.shots > 0 && b.point <= 21).sort((a, b) => b.shots - a.shots);
      if (ex.length === 1) return 'leaves a blot on ' + yourPt(ex[0].point) + ' that ' + f.keyShots + ' of 36 rolls hit (' + pct(f.keyShots / 36) + ')';
      return 'leaves blots on ' + listPts(ex.map(b => b.point)) + '; ' + f.keyShots + ' of 36 rolls (' + pct(f.keyShots / 36) + ') hit at least one';
    };
    if (Math.abs(d) >= 2) {
      const w = Math.max(0.02, Math.abs(riskOf(fp) - riskOf(fb)));
      if (d > 0) {
        const ex = fp.blots.filter(b => b.shots > 0 && b.point <= 21);
        const bearing = f0.backCheckers === 0 && f0.outside <= 3;
        pro.push({ theme: bearing ? 'bearoff-safety' : 'unnecessary-blot', w, you: shotsTxt(fp),
          best: fb.keyShots === 0 ? (fb.blotCount ? 'leaves nothing the opponent can hit' : 'leaves no blot at all')
            : 'leaves only ' + fb.keyShots + ' hitting ' + (fb.keyShots === 1 ? 'roll' : 'rolls'),
          short: 'left ' + plural(fp.keyShots, 'shot') + (ex.length === 1 ? ' on your ' + ptName(ex[0].point) : '') });
      } else {
        con.push({ theme: 'too-passive', w, kind: 'safer',
          you: fp.keyShots === 0 ? 'leaves no shot, where the best play allows ' + fb.keyShots + ' of 36 rolls to hit'
            : 'is safer (' + fp.keyShots + ' of 36 rolls hit, against ' + fb.keyShots + ' after the best play)' });
      }
    }

    // --- hitting ------------------------------------------------------------------------
    const hp = played.bar[opp] - before.bar[opp], hb = best.bar[opp] - before.bar[opp];
    if (hb > hp) {
      const pts = hitPoints(player, bestMoves), n = pts.length ? Math.max.apply(null, pts) : 0;
      let b = 'hits' + (n ? ' on ' + yourPt(n) : '') + (hb - hp > 1 ? ', putting two checkers on the bar' : ', putting a checker on the bar');
      if (n) b += ' and costing the opponent ' + n + ' pips';
      if (fb.homePoints >= 3) b += '; against your ' + fb.homePoints + '-point board they stay out on ' + (fb.homePoints * fb.homePoints) + ' of 36 rolls';
      pro.push({ theme: 'missed-hit', w: 0.07 + 0.004 * n + 0.025 * fb.homePoints + 0.05 * (hb - hp - 1),
        you: hp ? 'hits only one checker' : 'does not hit', best: b, short: 'missed a hit' + (n ? ' on your ' + ptName(n) : '') });
    } else if (hp > hb) {
      const pts = hitPoints(player, playedMoves), n = pts.length ? Math.max.apply(null, pts) : 0;
      con.push({ theme: 'wrong-hit', w: 0.08 + 0.003 * n, kind: 'hit', you: 'hits' + (n ? ' on ' + yourPt(n) : '') });
    }

    // --- points made / broken -----------------------------------------------------------
    const pointFacts = [];
    if (contactAfter) {
      const setP = new Set(fp.made), setB = new Set(fb.made), set0 = new Set(f0.made);
      for (const n of fb.made) if (!setP.has(n)) {
        let fact;
        if (set0.has(n)) fact = { theme: n >= 19 ? 'broke-anchor' : 'broke-point', w: 0.10 * pv(n),
          you: n >= 19 ? 'gives up your anchor on ' + yourPt(n) : 'breaks ' + yourPt(n), best: 'keeps it',
          short: n >= 19 ? 'broke your anchor' : 'broke your ' + ptName(n), n };
        else fact = { theme: 'missed-point', w: 0.11 * pv(n), you: 'passes that up', best: 'makes ' + yourPt(n),
          short: 'missed making ' + (n >= 19 ? 'an anchor' : 'your ' + ptName(n)), n };
        fact.extra = [];
        if (n <= 6 && best.bar[opp] > 0 && fb.homePoints > fp.homePoints) {
          fact.best += ', so the checker on the bar comes in on only ' + fb.oppEnters + ' of 36 rolls (' + (36 - fp.homePoints * fp.homePoints) + ' after your play)';
          fact.w += 0.04; fact.extra.push('home-board');
        }
        pointFacts.push(fact); pro.push(fact);
      }
      for (const n of fp.made) if (!setB.has(n)) {
        con.push({ theme: 'broke-point', w: 0.10 * pv(n), kind: 'point', you: (set0.has(n) ? 'keeps ' : 'makes ') + yourPt(n) });
      }
      if (fb.longestPrime > fp.longestPrime && fb.longestPrime >= 4 && pointFacts.length) {
        const f = pointFacts.slice().sort((a, b) => b.w - a.w)[0];
        f.best += ' — that gives you a ' + fb.longestPrime + '-point prime (your ' + fb.primeHi + '- to ' + fb.primeLo + '-points) against ' + fp.longestPrime + ' in a row after your play';
        f.w += 0.03 + 0.03 * (fb.longestPrime - 3); f.extra.push('prime');
      }
    }

    // --- game plan: race / contact / back checkers --------------------------------------
    if (fp.race && !fb.race) {
      if (fp.pipLead < 0) pro.push({ theme: 'race-plan', w: 0.14, short: 'broke contact while behind in the race',
        you: 'breaks contact although you trail by ' + plural(-fp.pipLead, 'pip') + ' (' + fp.pip + ' to ' + fp.oppPip + ')',
        best: 'keeps contact, which is your realistic way to turn the game around' });
      else con.push({ theme: 'race-plan', w: 0.08, kind: 'race', you: 'reaches a pure race in which you lead by ' + plural(fp.pipLead, 'pip') });
    } else if (fb.race && !fp.race) {
      if (fb.pipLead > 0) pro.push({ theme: 'race-plan', w: 0.12, short: 'stayed in contact when ahead in the race',
        you: 'stays in contact, where you can still be hit or blocked',
        best: 'breaks contact for a pure race you lead by ' + plural(fb.pipLead, 'pip') + ' (' + fb.pip + ' to ' + fb.oppPip + ')' });
      else con.push({ theme: 'race-plan', w: 0.06, kind: 'contact', you: 'keeps contact' });
    } else if (!fp.race) {
      const db = fp.backCheckers - fb.backCheckers;
      if (db >= 1 && !pointFacts.some(f => f.theme === 'broke-anchor')) pro.push({ theme: 'back-checkers', w: 0.045 * db + (fb.pipLead > 8 ? 0.03 : 0),
        you: 'leaves ' + plural(fp.backCheckers, 'checker') + ' back in the opponent\'s home board',
        best: 'gets ' + (db === 1 ? 'a back checker' : db + ' back checkers') + ' out of the opponent\'s home board' + (fb.pipLead > 8 ? ' while you lead the race by ' + fb.pipLead + ' pips' : ''),
        short: 'left a back checker behind' });
      else if (db <= -1) con.push({ theme: 'back-checkers', w: 0.04, kind: 'run', you: 'gets a back checker out of the opponent\'s home board' });
    }

    // --- stacking / buried --------------------------------------------------------------
    if (contactAfter) {
      const ex = fp.stackExcess - fb.stackExcess;
      if (ex >= 1) {
        let n = 0; for (let k = 1; k <= 24; k++) if (fp.checkers[k] >= 5 && fp.checkers[k] > fb.checkers[k] && fp.checkers[k] > (fp.checkers[n] || 0)) n = k;
        if (n) pro.push({ theme: 'stacking', w: 0.025 * ex + (fp.checkers[n] >= 6 ? 0.02 : 0),
          you: 'piles a ' + ORD[fp.checkers[n]] + ' checker on ' + yourPt(n), best: 'keeps your checkers spread where they can make new points',
          short: 'stacked your ' + ptName(n) });
      }
      const bur = fp.buried - fb.buried;
      if (bur >= 1 && fp.oppOnBar === 0) {
        const n = fp.checkers[1] > fb.checkers[1] ? 1 : 2;
        pro.push({ theme: 'stacking', w: 0.035 * bur, you: 'buries a checker on your ' + n + '-point, where it is out of play for the rest of the game',
          best: 'keeps that checker in play', short: 'buried a checker on your ' + n + '-point' });
      }
    }

    // --- bearing in / off ---------------------------------------------------------------
    const doff = fb.off - fp.off, offB = fb.off - f0.off, offP = fp.off - f0.off;
    if (doff >= 1) pro.push({ theme: 'bearoff-efficiency', w: (fb.race ? 0.08 : 0.05) * doff, short: 'bore off fewer checkers',
      you: offP ? 'takes only ' + plural(offP, 'checker') + ' off' : 'takes no checker off', best: 'bears off ' + plural(offB, 'checker') });
    else if (doff <= -1) con.push({ theme: 'bearoff-efficiency', w: 0.05 * -doff, kind: 'off', you: 'takes ' + plural(-doff, 'more checker') + ' off' });
    else if (fp.race && fb.race) {
      const dout = fp.outside - fb.outside;
      if (dout >= 1) pro.push({ theme: 'bearoff-efficiency', w: 0.04 * dout, short: 'brought fewer checkers home',
        you: 'still has ' + plural(fp.outside, 'checker') + ' outside your home board', best: 'brings ' + plural(dout, 'more checker') + ' home, so you start bearing off sooner' });
      else if (fp.allHome && fp.gaps > fb.gaps) pro.push({ theme: 'bearoff-efficiency', w: 0.03, short: 'left a gap in your board',
        you: 'leaves ' + plural(fp.gaps, 'empty point') + ' below your highest checker, so more future rolls are wasted', best: 'keeps your home points evenly covered' });
    }
    pro.sort((a, b) => b.w - a.w); con.sort((a, b) => b.w - a.w);
    return { pro, con, played: fp, best: fb, before: f0 };
  }

  /** What a single play accomplishes, in words (used for hints and book moves). */
  function describePlay(before, moves, player) {
    const p = player || 0, opp = 1 - p, after = BG.applyMoves(before, p, moves || []);
    const f0 = features(before, p, { shots: false }), f = features(after, p);
    const bits = [], set0 = new Set(f0.made);
    const hits = hitPoints(p, moves);
    if (hits.length) bits.push('hits on ' + listPts(hits));
    const newPts = f.made.filter(n => !set0.has(n));
    if (newPts.length) bits.push('makes ' + newPts.map(yourPt).join(' and '));
    if (f.longestPrime >= 4 && f.longestPrime > f0.longestPrime) bits.push('builds a ' + f.longestPrime + '-point prime');
    if (f.off > f0.off) bits.push('bears off ' + plural(f.off - f0.off, 'checker'));
    if (f.race && !f0.race) bits.push('breaks contact (race: you ' + f.pip + ', opponent ' + f.oppPip + ')');
    else if (f.backCheckers < f0.backCheckers && !f.race) bits.push('gets a back checker moving');
    if (after.bar[opp] && f.homePoints >= 2) bits.push('leaves the opponent ' + f.oppEnters + ' of 36 rolls to enter');
    if (!f.race) bits.push(f.keyShots ? 'leaves ' + f.keyShots + ' of 36 rolls that hit' : (f.blots.some(b => b.point <= 21) ? 'leaves no blot within reach' : 'leaves no blot exposed'));
    return bits.join('; ');
  }

  function buildExplanation(ctx) {
    const { player, loss, bestN, playedN, facts, book } = ctx;
    const pro = facts.pro, con = facts.con;
    const qual = loss < SEVERITY.inaccuracy ? 'slightly better' : loss < SEVERITY.mistake ? 'clearly better' : 'much better';
    const themes = [];
    let text, headlineBit;
    const A = pro[0], B = pro[1] && pro[1].w >= Math.max(0.03, 0.45 * pro[0].w) ? pro[1] : null;
    const C = con[0] && con[0].w >= 0.05 ? con[0] : null;
    const lead = book ? 'The book play with this opening roll is ' + bestN + '.' + (loss >= SEVERITY.ok ? ' The engine rates it ' + qual + ' than ' + playedN + ' (by ' + loss.toFixed(3) + ').' : ' The engine rates your ' + playedN + ' about the same, but the book play has stood up to decades of analysis.')
      : 'The engine rates ' + bestN + ' ' + qual + ' than ' + playedN + ' (by ' + loss.toFixed(3) + ' equity).';
    const unclear = !A || (C && C.w > 1.5 * A.w);
    if (!unclear) {
      text = lead + ' Your play ' + A.you + '; the best play ' + A.best + '.';
      if (B) text += ' Also, yours ' + B.you + ', while the best play ' + B.best + '.';
      if (C) text += ' Your play does have a plus — it ' + C.you + ' — but the engine judges that to be worth less here.';
      themes.push(A.theme); (A.extra || []).forEach(t => themes.push(t));
      if (B) { themes.push(B.theme); (B.extra || []).forEach(t => themes.push(t)); }
      if (C && C.kind === 'safer' && loss >= SEVERITY.inaccuracy) themes.push('too-passive');
      if (C && C.kind === 'hit' && loss >= SEVERITY.inaccuracy) themes.push('wrong-hit');
      headlineBit = A.short;
    } else if (C) {
      text = lead + ' On the simple counts your play has a real plus: it ' + C.you + '. The engine still prefers ' + bestN + (A ? ', which ' + A.best : '') +
        '. The reason is not fully captured by shot, point and pip counts, so treat this as the engine\'s judgement and not a rule.';
      if (C.kind === 'safer') { themes.push('too-passive'); headlineBit = 'the engine prefers the bolder ' + bestN; }
      else if (C.kind === 'hit') { themes.push('wrong-hit'); headlineBit = 'the engine prefers not hitting'; }
      else { themes.push('positional'); headlineBit = 'the engine prefers ' + bestN; }
      if (A) themes.push(A.theme);
    } else {
      text = lead + ' Shots, points made and pip counts come out about the same for both plays, so the reason is not visible in simple counts — the engine prefers where the spare checkers and builders end up. Compare the two diagrams.';
      themes.push(facts.played.race ? 'bearoff-efficiency' : 'positional');
      headlineBit = 'the engine prefers ' + bestN;
    }
    if (book) themes.unshift('opening');
    const uniq = themes.filter((t, i) => themes.indexOf(t) === i);
    return { text, themes: uniq, headlineBit };
  }

  function phaseOf(pos, player, moveNo) {
    if (BG.isRace(pos)) {
      let outside = pos.bar[player];
      for (let n = 7; n <= 24; n++) outside += BG.count(pos, player, BG.idxOf(player, n));
      return outside <= 3 ? 'bearoff' : 'race';
    }
    if (BG.allHome(pos, player)) return 'bearoff';
    if (moveNo != null && moveNo <= 4) return 'opening';
    if (BG.key(pos) === START_KEY) return 'opening';
    return 'middle';
  }

  /** Grade one checker play. opts: { player (default 0), moveNo (the mover's nth move, for the phase tag),
   *  detail (default true: add win/gammon % to the candidate table), rank: opts passed to ai.rankTurns } */
  async function gradeMove(posBefore, dice, moves, ai, opts) {
    const o = withScore(opts), player = o.player || 0, opp = 1 - player;
    moves = moves || [];
    const legal = BG.legalTurns(posBefore, player, dice);
    const nLegal = legal.length;
    const playedPos = BG.applyMoves(posBefore, player, moves), pkey = BG.key(playedPos);
    const playedN = fmtMoves(player, moves);
    const base = { player, dice: dice.slice(), phase: phaseOf(posBefore, player, o.moveNo), gnuId: positionId(posBefore, player), book: false };
    if (nLegal <= 1) {
      const only = nLegal ? legal[0].moves : [];
      return Object.assign(base, { loss: 0, severity: 'ok', rank: 1, nLegal, forced: true,
        played: { moves, equity: null, notation: playedN }, best: { moves: only, equity: null, notation: fmtMoves(player, only) },
        candidates: [], themes: [], headline: nLegal ? 'Forced play' : 'No legal play',
        explanation: nLegal ? 'Only one legal play with this roll.' : 'No checker could move with this roll.', tip: '' });
    }
    const A = wrapAI(ai);
    let ranked = (await A.rankTurns(posBefore, player, dice, o.rank)) || [];
    // Close calls and moderate errors get a second, deeper look (selective 3-ply) so the verdict the
    // player learns from is the engine's best one; clear-cut plays and big blunders don't need it.
    if (!(o.rank && (o.rank.deep === false || o.rank.plies3 !== undefined)) && ranked.length > 1) {
      const pl0 = ranked.find(c => (c.key || BG.key(c.pos)) === pkey);
      const l0 = pl0 ? ranked[0].equity - pl0.equity : 0;
      if (l0 >= 0.02 && l0 <= 0.2) {
        try {
          const r2 = await A.rankTurns(posBefore, player, dice, Object.assign({}, o.rank, { plies3: true, mustInclude: [pkey] }));
          if (r2 && r2.length) ranked = r2;
        } catch (e) { /* keep the 2-ply ranking */ }
      }
    }
    const cands = ranked.map(c => ({ moves: c.moves, pos: c.pos, key: c.key || BG.key(c.pos), equity: c.equity, plies: c.plies }));
    let pi = cands.findIndex(c => c.key === pkey);
    if (pi < 0) {  // not among the engine's turns (should not happen for legal plays): evaluate directly
      const e = await A.evaluate(playedPos, opp);
      cands.push({ moves, pos: playedPos, key: pkey, equity: -e.equity, plies: 0 });
      cands.sort((a, b) => b.equity - a.equity);
      pi = cands.findIndex(c => c.key === pkey);
    }
    const played = cands[pi];
    let best = cands[0], rank = pi + 1, loss = Math.max(0, best.equity - played.equity);
    // opening book overrides the evaluator from the exact starting position
    const book = bookFor(posBefore, player, dice);
    let isBook = false, offBook = false;
    if (book) {
      const main = cands.find(c => c.key === book[0].key);
      book.forEach(b => { const c = cands.find(x => x.key === b.key); if (c) c.book = true; });
      base.book = true;
      if (book.some(b => b.key === pkey)) { isBook = true; loss = 0; if (main) best = main; rank = 1; }
      else if (main) { offBook = true; best = main; loss = Math.max(0, main.equity - played.equity); }
    }
    const severity = severityOf(loss);
    const show = cands.slice(0, 5);
    if (!show.includes(played)) show.push(played);
    if (!show.includes(best)) show.unshift(best);
    const candidates = show.map(c => ({ moves: c.moves, equity: c.equity, notation: fmtMoves(player, c.moves), diff: c.equity - cands[0].equity,
      played: c === played, best: c === best, book: !!c.book, rank: cands.indexOf(c) + 1, plies: c.plies, _pos: c.pos }));
    if (o.detail !== false) {
      for (const c of candidates) {
        try { const e = await A.evaluate(c._pos, opp); c.pWin = 1 - e.pWin; c.pGammonWin = e.pGammonLoss; c.pGammonLoss = e.pGammonWin; } catch (e) { /* optional */ }
      }
    }
    candidates.forEach(c => { delete c._pos; });
    const bestN = fmtMoves(player, best.moves);
    const out = Object.assign(base, { loss, severity, rank, nLegal, forced: false,
      played: { moves, equity: played.equity, notation: playedN }, best: { moves: best.moves, equity: best.equity, notation: bestN },
      candidates, themes: [], headline: '', explanation: '', tip: '' });
    if (isBook) {
      out.headline = 'Book move';
      out.explanation = playedN + ' is ' + (best.key === pkey ? 'the book play' : 'an accepted book alternative (main line: ' + bestN + ')') + ' for an opening ' + Math.max(dice[0], dice[1]) + '-' + Math.min(dice[0], dice[1]) + ': it ' + describePlay(posBefore, moves, player) + '.';
      out.tip = '';
      return out;
    }
    if (best.key === pkey) {
      out.headline = 'Best play';
      out.explanation = 'You found the engine\'s top choice: ' + playedN + ' ' + describePlay(posBefore, moves, player) + '.';
      return out;
    }
    if (loss < SEVERITY.ok && !offBook) {
      out.headline = 'Good — close to the best';
      out.explanation = 'The engine marginally prefers ' + bestN + ' (by ' + loss.toFixed(3) + '), which is within its margin of error. Either play is reasonable.';
      return out;
    }
    const facts = compareFacts(posBefore, playedPos, best.pos, player, moves, best.moves);
    const ex = buildExplanation({ player, loss, bestN, playedN, facts, book: offBook });
    out.themes = ex.themes;
    out.explanation = ex.text;
    out.headline = (severity === 'ok' ? 'Off book' : SEVERITY.label[severity]) + ' — ' + ex.headlineBit;
    out.tip = (THEMES[ex.themes[0]] || THEMES.positional).lesson;
    return out;
  }

  /** The part of a game that changes what a result is worth (match score, cube, Crawford, Jacoby), or
   *  null for plain money play. `src`: an engine game, or a record turn with its `record`. */
  function scoreCtx(src, record) {
    if (!src) return null;
    const g = cubeGame(src, record);
    if (!(g.matchLen > 0) && !g.jacoby) return null;
    return { matchLen: g.matchLen, score: g.score, cube: g.cube, cubeOwner: g.cubeOwner, crawford: g.crawford, crawfordDone: g.crawfordDone, jacoby: g.jacoby };
  }
  /** opts.game (engine game or scoreCtx) → ranked at that score, the same way the computer plays it. */
  function withScore(opts) {
    const o = Object.assign({}, opts), game = scoreCtx(o.game);
    if (game) o.rank = Object.assign({}, o.rank, { game });
    return o;
  }
  /** "Match to 5, you 4, opponent 4" — needed to solve a drill whose answer depends on the score. */
  function scoreText(g) {
    if (!g || !(g.matchLen > 0)) return '';
    return 'Match to ' + g.matchLen + ', you ' + g.score[0] + ', opponent ' + g.score[1] + (g.crawford ? ' (Crawford game)' : '') + (g.cube > 1 ? ', cube on ' + g.cube : '');
  }

  /** Hint: best play + what it does. → { best:{moves,equity,notation}, candidates, text, book } */
  async function hint(pos, dice, ai, opts) {
    const o = withScore(opts), player = o.player || 0;
    const ranked = (await wrapAI(ai).rankTurns(pos, player, dice, Object.assign({ plies3: true }, o.rank))) || [];
    if (!ranked.length) return { best: null, candidates: [], text: 'No legal play with this roll.', book: false };
    const book = bookFor(pos, player, dice);
    let best = ranked[0];
    if (book) best = ranked.find(c => (c.key || BG.key(c.pos)) === book[0].key) || best;
    const n = fmtMoves(player, best.moves);
    let text = (book ? 'Book play: ' : 'Best: ') + n + ' — ' + describePlay(pos, best.moves, player) + '.';
    const second = ranked.find(c => c !== best);
    if (second && !book) {
      const gap = best.equity - second.equity;
      text += gap < SEVERITY.ok ? ' ' + fmtMoves(player, second.moves) + ' is almost as good.' : ' Next best is ' + fmtMoves(player, second.moves) + ' (' + gap.toFixed(3) + ' worse).';
    }
    return { best: { moves: best.moves, equity: best.equity, notation: n }, book: !!book, text,
      candidates: ranked.slice(0, 5).map(c => ({ moves: c.moves, equity: c.equity, notation: fmtMoves(player, c.moves) })) };
  }

  // =====================================================================================
  // Cube decisions
  // =====================================================================================
  /** Normalise a record turn / engine game into the game object analyzeCube expects (roller = doubler). */
  function cubeGame(src, record) {
    const pos = src.pos || src.posBefore;
    const turn = src.turn != null && src.pos ? src.turn : src.player;
    const r = record || {};
    return { pos, turn, dice: null, cube: src.cube || 1, cubeOwner: src.cubeOwner == null ? -1 : src.cubeOwner,
      matchLen: src.matchLen != null ? src.matchLen : (r.matchLen || 0),
      score: (src.score || r.scoreBefore || [0, 0]).slice(), crawford: !!(src.crawford != null ? src.crawford : r.crawford),
      crawfordDone: !!src.crawfordDone, jacoby: !!(src.jacoby != null ? src.jacoby : r.jacoby) };
  }
  function raceNotes(pos, roller, redouble) {
    const P = BG.pip(pos, roller), Q = BG.pip(pos, 1 - roller), lead = Q - P, p100 = P ? lead / P * 100 : 0;
    const kR0 = keithCount(pos, roller), kO = keithCount(pos, 1 - roller), kR = kR0 + Math.floor(kR0 / 7), kd = kR - kO;
    const dblAt = redouble ? 9 : 8;
    const ruleDouble = p100 >= dblAt, ruleTake = p100 <= 12;
    const keithDouble = kd <= (redouble ? 3 : 4), keithTake = kd >= 2;
    return { P, Q, lead, pct: p100, keithRoller: kR, keithOpp: kO, keithDiff: kd, ruleDouble, ruleTake, keithDouble, keithTake, short: P < 40 };
  }
  function raceText(rn, who, redouble) {
    // who: 'roller' → text addressed to the doubler; 'taker' → addressed to the player being doubled
    const me = who === 'roller';
    let s = ' Race maths: ' + (me ? 'you have ' + rn.P + ' pips to the opponent\'s ' + rn.Q : 'the doubler has ' + rn.P + ' pips to your ' + rn.Q) +
      ' — a lead of ' + rn.lead + ' (' + rn.pct.toFixed(1) + '% of the leader\'s count). The 8-9-12 rule: double with a lead of 8% or more (9% to redouble), take up to 12%. By that rule this is ' +
      (rn.ruleDouble ? (rn.ruleTake ? 'a double and a take' : 'a double and a pass') : 'not yet a ' + (redouble ? 'redouble' : 'double')) + '.';
    s += ' Keith count: ' + rn.keithRoller + ' (roller, including the 1/7 added) against ' + rn.keithOpp + ' — ' +
      (rn.keithDouble ? (rn.keithTake ? 'double, take' : 'double, pass') : 'no double') + '.';
    if (rn.short) s += ' In a race this short these pip rules get rough; counting rolls is more reliable.';
    return s;
  }

  /** Grade a cube action. `turnOrGame`: an engine game (pos, turn = player on roll, cube, …) or a record
   *  turn ({posBefore, player = the roller, cube, cubeOwner}); `action`: 'double' | 'no-double' (by the
   *  roller) or 'take' | 'pass' (by the roller's opponent). opts.record supplies match context. */
  async function gradeCube(turnOrGame, action, ai, opts) {
    const o = opts || {}, game = cubeGame(turnOrGame, o.record), roller = game.turn;
    const a = await wrapAI(ai).analyzeCube(game, roller);
    const nd = a.noDouble, dt = a.doubleTake, dp = a.doublePass != null ? a.doublePass : 1;
    const dbl = Math.min(dt, dp), takeRight = dt <= dp;
    const tooGood = a.tooGood != null ? a.tooGood : nd > dp;
    const redouble = game.cubeOwner === roller;
    const byRoller = action === 'double' || action === 'no-double';
    let loss, best;
    if (byRoller) { best = dbl > nd ? 'double' : 'no-double'; loss = action === 'double' ? Math.max(0, nd - dbl) : Math.max(0, dbl - nd); }
    else { best = takeRight ? 'take' : 'pass'; loss = action === 'take' ? Math.max(0, dt - dp) : Math.max(0, dp - dt); }
    // The engine's cube equities shift by roughly 0.05 from one ply to the next, so a smaller gap is a
    // close call, not an error: it is not counted against the player.
    const rawLoss = loss, closeCall = loss >= SEVERITY.ok && loss < CUBE_TOLERANCE;
    if (loss < CUBE_TOLERANCE) loss = 0;
    const severity = severityOf(loss);
    const race = BG.isRace(game.pos), rn = race ? raceNotes(game.pos, roller, redouble) : null;
    const W = a.pWin, G = a.pGammonWin || 0, GL = a.pGammonLoss || 0;
    const nums = byRoller
      ? 'You win about ' + pct(W) + (G >= 0.03 ? ' (' + pct(G) + ' gammons)' : '') + (GL >= 0.05 ? ' and lose a gammon ' + pct(GL) : '') + '.'
      : 'You win about ' + pct(1 - W) + (GL >= 0.03 ? ' (' + pct(GL) + ' gammons)' : '') + (G >= 0.05 ? ' and get gammoned ' + pct(G) + ' of the time' : '') + '.';
    const eqLine = ' Engine equities for the doubler: no double ' + eq(nd) + ', double/take ' + eq(dt) + ', double/pass ' + eq(dp) + '.';
    const D = redouble ? 'redouble' : 'double';
    const themes = [];
    let headline, explanation, tip = '';
    const sevWord = SEVERITY.label[severity];
    // In a match the 25% take point does not apply: compare the chance of winning the match each way.
    const one = v => (v * 100).toFixed(1) + '%';
    const mt = a.match ? ' At this score the usual 25% take point does not apply: passing leaves you ' + one(a.match.pass) + ' to win the match, taking ' + one(a.match.take) + '.' : '';
    if (closeCall) {
      const word = { double: D, 'no-double': 'not doubling', take: 'a take', pass: 'a pass' }[best];
      headline = 'Close decision — ' + word + ' is slightly better';
      explanation = nums + (byRoller ? '' : mt) + ' The engine prefers ' + (best === 'double' ? 'a ' + D : word) + ' by only ' + rawLoss.toFixed(3) + ', which is inside its margin of error, so this is not counted as a mistake.';
    } else if (byRoller) {
      if (action === 'no-double') {
        if (loss < SEVERITY.ok) {
          headline = tooGood ? 'Right to play on — too good to double' : 'Correct: no ' + D;
          explanation = nums + (tooGood ? ' You are far enough ahead that playing on for the gammon is worth more than cashing 1 point.' : best === 'double' ? ' Doubling was marginally better, but it is close.' : ' That is not yet enough to ' + D + '.');
        } else {
          themes.push('missed-double');
          headline = sevWord + ' — missed ' + D;
          explanation = nums + (takeRight
            ? ' That is a strong enough position to ' + D + ': the opponent can still take, but you would be playing for twice the stake as a solid favourite.'
            : ' The opponent should pass a ' + D + ', so you could have collected the point at once; by rolling on undoubled you gave them free chances to turn the game around.') +
            ' Not doubling cost about ' + loss.toFixed(3) + '.';
        }
      } else {
        if (loss < SEVERITY.ok) {
          headline = 'Good ' + D;
          explanation = nums + ' ' + (takeRight ? 'A sound ' + D + ' that the opponent can still take.' : 'The opponent should pass — nicely timed.');
        } else if (tooGood) {
          themes.push('too-good');
          headline = sevWord + ' — too good to ' + D;
          explanation = nums + ' With that many gammons, a ' + D + ' the opponent passes collects 1 point where playing on averages ' + nd.toFixed(2) + '. Doubling cost about ' + loss.toFixed(3) + '.';
        } else {
          themes.push('early-double');
          headline = sevWord + ' — premature ' + D;
          explanation = nums + ' That is not enough of an edge yet: the opponent has an easy take and now owns the cube, so only they can ' + 'redouble later. Doubling cost about ' + loss.toFixed(3) + '.';
        }
      }
    } else if (action === 'take') {
      if (loss < SEVERITY.ok) { headline = 'Correct take'; explanation = nums + (mt ? mt : 1 - W >= 0.25 ? ' That clears the roughly 25% you need to take.' : ' That is near the 25% line; with the cube on your side the engine takes.'); }
      else {
        themes.push('wrong-take');
        headline = sevWord + ' — should have passed';
        explanation = nums + (mt ? mt : 1 - W >= 0.25 && G >= 0.03
          ? ' On wins alone that would be enough (a take needs about 25%), but the gammons count double: each one costs 4 points on the doubled cube, and that pushes this to a pass.'
          : ' A take needs about 25% wins, because passing loses 1 point for certain while taking risks 2' + (G >= 0.08 ? ' — and every gammon you lose costs 4' : '') + '.') +
          ' Taking cost about ' + loss.toFixed(3) + ' (in units of the cube before the double).';
      }
    } else {
      if (loss < SEVERITY.ok) { headline = 'Correct pass'; explanation = nums + (mt ? mt : 1 - W >= 0.25 && G >= 0.03 ? ' The wins alone would allow a take, but the gammon losses (4 points each on the doubled cube) make passing right.' : ' That is below the roughly 25% needed to take' + (G >= 0.08 ? ', and the gammon risk makes it worse' : '') + '.'); }
      else {
        themes.push('wrong-pass');
        headline = sevWord + ' — should have taken';
        explanation = nums + (mt ? mt : 1 - W >= 0.25
          ? ' That is more than the roughly 25% break-even: passing loses 1 point every time, while taking (0.25 × +2 and 0.75 × −2 already averages −1) does better whenever you win more than a quarter of the games — and you would own the cube.'
          : ' That is a little under the textbook 25%, but owning the cube (only you can redouble) is worth a few percent, so the engine still takes.') + ' Passing cost about ' + loss.toFixed(3) + '.';
      }
    }
    explanation += eqLine;
    if (rn) {
      explanation += raceText(rn, byRoller ? 'roller' : 'taker', redouble);
      const ruleBest = byRoller ? (rn.ruleDouble ? 'double' : 'no-double') : (rn.ruleTake ? 'take' : 'pass');
      if (ruleBest !== best) explanation += ' The engine\'s verdict differs from the 8-9-12 rule here — rules of thumb are approximations, so trust the percentages.';
    }
    if (game.matchLen > 0) explanation += ' (Match to ' + game.matchLen + ', score ' + game.score[0] + '–' + game.score[1] + ': match score shifts cube decisions.)';
    if (themes.length) tip = THEMES[themes[0]].lesson;
    return { kind: 'cube', action, loss, severity, best, engineBest: a.best, headline, explanation, tip, themes, phase: 'cube',
      player: byRoller ? roller : 1 - roller, redouble, race: rn, gnuId: positionId(game.pos, roller),
      close: Math.abs(dbl - nd) < 0.15 || Math.abs(dt - dp) < 0.3,
      analysis: { pWin: W, pGammonWin: G, pGammonLoss: GL, noDouble: nd, doubleTake: dt, doublePass: dp, tooGood } };
  }

  // =====================================================================================
  // Game report
  // =====================================================================================
  const ROLLS = []; for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) ROLLS.push([a, b]);

  async function bestEquityFor(A, pos, player, dice) {
    const r = await A.rankTurns(pos, player, dice, { deep: false });
    if (r && r.length) return r[0].equity;
    return -(await A.evaluate(pos, 1 - player)).equity;   // no play: position unchanged, opponent on roll
  }
  /** Luck of one roll for the mover: equity after the best play of the actual roll − average over all rolls. */
  async function rollLuck(A, pos, player, dice) {
    let avg = 0, actual = null;
    const hi = Math.max(dice[0], dice[1]), lo = Math.min(dice[0], dice[1]);
    for (const r of ROLLS) {
      const e = await bestEquityFor(A, pos, player, r);
      avg += e * (r[0] === r[1] ? 1 : 2) / 36;
      if (r[0] === lo && r[1] === hi) actual = e;
    }
    return actual - avg;
  }

  /** opts: { luck: true|false (default true, time-boxed by luckBudgetMs = 10000), detail } */
  async function analyzeGame(record, ai, onProgress, opts) {
    const o = opts || {}, A = wrapAI(ai), turns = record.turns || [];
    const decisions = [], timeline = [];
    const mkDice = () => ({ rolls: 0, doubles: 0, pips: 0, avgPips: 0, noPlay: 0 });
    const diceStats = [mkDice(), mkDice()];
    const prog = (f, label) => { if (onProgress) { try { onProgress(f, label); } catch (e) { /* ignore */ } } };
    const wantLuck = o.luck !== false;
    let lastWp = 0.5, moveNo = 0;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      const ctx = { i, n: t.n != null ? t.n : i + 1, cube: t.cube || 1, cubeOwner: t.cubeOwner == null ? -1 : t.cubeOwner, posBefore: t.posBefore, at: scoreCtx(t, record) };
      if (t.type === 'move') {
        const ds = diceStats[t.player];
        ds.rolls++; if (t.dice[0] === t.dice[1]) ds.doubles++;
        ds.pips += t.dice[0] === t.dice[1] ? 4 * t.dice[0] : t.dice[0] + t.dice[1];
        if (!t.moves || !t.moves.length) ds.noPlay++;
        if (t.player === 0) {
          moveNo++;
          if (t.couldDouble) {
            const g = await gradeCube(t, 'no-double', A, { record });
            if (g.loss >= SEVERITY.ok || g.close) decisions.push(Object.assign({}, ctx, g, { counted: !t.cubeHint, hintUsed: !!t.cubeHint, tutorWarned: false }));
          }
          const g = await gradeMove(t.posBefore, t.dice, t.moves, A, { player: 0, moveNo, detail: o.detail, game: ctx.at });
          decisions.push(Object.assign({}, ctx, { kind: 'move', posAfter: t.posAfter, hintUsed: !!t.hintUsed, tutorWarned: !!t.tutorWarned }, g,
            { counted: !g.forced && !t.hintUsed }));
        }
        try { lastWp = await A.winProb(t.posAfter, 1 - t.player); } catch (e) { /* keep last */ }
        const res = BG.result(t.posAfter); if (res) lastWp = res.winner === 0 ? 1 : 0;
        timeline.push({ i, n: ctx.n, player: t.player, type: 'move', pWin: lastWp });
      } else if (t.type === 'double') {
        const action = t.player === 0 ? 'double' : t.response;
        if (action === 'double' || action === 'take' || action === 'pass') {
          const g = await gradeCube(t, action, A, { record });
          decisions.push(Object.assign({}, ctx, g, { counted: !t.cubeHint, response: t.response, hintUsed: !!t.cubeHint, tutorWarned: false }));
        }
        if (t.response === 'pass') lastWp = t.player === 0 ? 1 : 0;
        timeline.push({ i, n: ctx.n, player: t.player, type: 'double', response: t.response, pWin: lastWp });
      }
      prog((i + 1) / turns.length * (wantLuck ? 0.75 : 1), 'Analysing move ' + (i + 1) + ' of ' + turns.length);
    }

    // ---- luck (optional, time-boxed) ----
    let luck = null;
    if (wantLuck) {
      const budget = o.luckBudgetMs || 10000, t0 = Date.now(), sums = [0, 0];
      const moves = turns.filter(t => t.type === 'move');
      let ok = true;
      try {
        for (let k = 0; k < moves.length; k++) {
          const t = moves[k];
          const l = await rollLuck(A, t.posBefore, t.player, t.dice);
          sums[t.player] += l;
          const tl = timeline.find(x => x.i === turns.indexOf(t)); if (tl) tl.luck = l;
          prog(0.75 + 0.25 * (k + 1) / moves.length, 'Measuring dice luck');
          if (Date.now() - t0 > budget) { ok = false; break; }
        }
      } catch (e) { ok = false; }
      if (ok) {
        const net = sums[0] - sums[1];
        luck = { you: sums[0], opp: sums[1], net,
          verdict: Math.abs(net) < 0.5 ? 'The dice were roughly even.' : net > 0 ? 'The dice favoured you (net ' + eq(net) + ').' : 'The dice favoured your opponent (net ' + eq(net) + ').' };
      } else timeline.forEach(x => { delete x.luck; });
    }
    for (const ds of diceStats) ds.avgPips = ds.rolls ? ds.pips / ds.rolls : 0;
    prog(1, 'Done');
    return buildReport(record, decisions, timeline, diceStats, luck, A.raw);
  }

  function buildReport(record, decisions, timeline, diceStats, luck, rawAI) {
    const report = { version: VERSION, id: record.id, level: record.level, result: record.result || null,
      decisions, mistakes: [], timeline, luck, diceStats: { 0: diceStats[0], 1: diceStats[1] },
      evaluator: rawAI && rawAI.isStub ? 'stub heuristic' : 'engine', summaryText: '', claudeExport: '' };
    recomputeReport(record, report);
    report.engine = { pr: report.pr, errorRate: report.errorRate, rating: report.rating, totalLoss: report.totalLoss,
      blunders: report.counts.blunders, mistakes: report.counts.mistakes, inaccuracies: report.counts.inaccuracies };
    return report;
  }
  /** (Re)derive every aggregate of a report from its decisions — used after analysis and again
   *  whenever rollout verification adjusts a decision's loss. Mutates and returns the report. */
  function recomputeReport(record, report) {
    const decisions = report.decisions || [];
    const counted = decisions.filter(d => d.counted);
    const totalLoss = counted.reduce((s, d) => s + d.loss, 0);
    const avg = counted.length ? totalLoss / counted.length : null;
    const errorRate = avg == null ? null : avg * 1000, pr = avg == null ? null : avg * 500;
    const mistakes = decisions.filter(d => d.counted && d.loss >= SEVERITY.ok && !isUnconfirmed(d)).sort((a, b) => b.loss - a.loss);
    const counts = { decisions: decisions.length, unforced: counted.length, forced: decisions.filter(d => d.forced).length,
      hinted: decisions.filter(d => d.hintUsed).length, tutorWarned: decisions.filter(d => d.tutorWarned).length,
      inaccuracies: 0, mistakes: 0, blunders: 0, book: decisions.filter(d => d.headline === 'Book move').length };
    const themeMap = {}, phaseMap = {};
    Object.keys(PHASES).forEach(k => { phaseMap[k] = { id: k, name: PHASES[k].name, count: 0, decisions: 0, loss: 0 }; });
    for (const d of counted) { const ph = phaseMap[d.phase] || phaseMap.middle; ph.decisions++; ph.loss += d.loss; if (d.loss >= SEVERITY.ok) ph.count++; }
    for (const m of mistakes) {
      if (m.severity === 'inaccuracy') counts.inaccuracies++; else if (m.severity === 'mistake') counts.mistakes++; else if (m.severity === 'blunder') counts.blunders++;
      (m.themes || []).forEach((id, k) => {
        const th = themeMap[id] || (themeMap[id] = { id, name: (THEMES[id] || {}).name || id, count: 0, loss: 0, advice: (THEMES[id] || {}).advice || '', lesson: (THEMES[id] || {}).lesson || '' });
        th.count++; th.loss += k === 0 ? m.loss : m.loss * 0.5;   // secondary themes get half the blame
      });
    }
    const themes = Object.values(themeMap).sort((a, b) => b.loss - a.loss);
    const phases = Object.values(phaseMap).filter(p => p.decisions > 0).sort((a, b) => b.loss - a.loss);
    const focusTheme = themes.find(t => t.id !== 'positional') || themes[0] || null;
    const focus = focusTheme ? { theme: focusTheme.id, name: focusTheme.name, advice: focusTheme.advice, lesson: focusTheme.lesson, count: focusTheme.count, loss: focusTheme.loss } : null;
    Object.assign(report, { mistakes, errorRate, pr, rating: ratingFor(pr), totalLoss, counts, themes, phases, focus });
    const rolled = decisions.filter(d => d.rollout && d.rollout.verdict !== 'info');
    if (decisions.some(d => d.rollout)) {
      const prev = report.verified || {};
      report.verified = Object.assign({}, prev, { done: decisions.filter(d => d.rollout).length, judged: rolled.length,
        confirmed: rolled.filter(d => !isUnconfirmed(d)).length, unconfirmed: rolled.filter(isUnconfirmed).length,
        changed: rolled.filter(d => d.severity !== d.engineSeverity).length });
      report.verified.total = Math.max(prev.total || 0, report.verified.done);
    }
    report.summaryText = summaryText(record, report);
    report.claudeExport = claudeExport(record, report);
    return report;
  }

  const MULT = ['', 'a single game', 'a gammon', 'a backgammon'];
  function resultLine(record) {
    const r = record.result;
    if (!r) return 'Game not finished.';
    const how = r.dropped ? (r.winner === 0 ? 'your opponent passed your double' : 'you passed a double') : MULT[r.mult] || 'the game';
    return (r.winner === 0 ? 'You won' : 'You lost') + ' ' + plural(r.points, 'point') + ' (' + how + ')' + (record.level ? ' against the ' + record.level + ' level' : '') + '.';
  }
  function summaryText(record, rep) {
    const c = rep.counts, parts = [resultLine(record)];
    if (rep.pr == null) { parts.push('There were no unforced decisions to grade.'); return parts.join(' '); }
    parts.push('Estimated PR ' + rep.pr.toFixed(1) + ' (' + rep.rating + ' band) over ' + plural(c.unforced, 'unforced decision') + ': ' +
      plural(c.blunders, 'blunder') + ', ' + plural(c.mistakes, 'mistake') + ', ' + plural(c.inaccuracies, 'inaccuracy').replace('inaccuracys', 'inaccuracies') + '.');
    const won = record.result && record.result.winner === 0;
    if (c.blunders === 0 && c.mistakes === 0) parts.push('Clean game — nothing worse than an inaccuracy. That is how good players win: by not giving anything away.');
    else if (c.blunders === 0) parts.push('No blunders, which is the most important thing; the remaining errors are small and fixable.');
    else if (rep.mistakes.length) {
      const top = rep.mistakes.slice(0, Math.min(3, c.blunders)).reduce((s, m) => s + m.loss, 0);
      parts.push('Most of the damage came from ' + (c.blunders === 1 ? 'one play' : 'a few plays') + ': the ' + (c.blunders === 1 ? 'biggest error' : 'top ' + Math.min(3, c.blunders)) + ' cost ' + top.toFixed(2) + ' of the ' + rep.totalLoss.toFixed(2) + ' total equity lost.' + (top >= 0.6 * rep.totalLoss && rep.pr < 30 ? ' The rest of your game was sounder than the number suggests.' : ' Fixing those few positions is the fastest way to improve.'));
    }
    if (rep.luck) {
      if (won && rep.luck.net > 1 && rep.pr > 12.5) parts.push('The dice helped (net luck ' + eq(rep.luck.net) + '), so the win flatters the play a little.');
      else if (!won && rep.luck.net < -1) parts.push('The dice ran against you (net luck ' + eq(rep.luck.net) + ') — judge this game by the decisions, not the result.');
      else parts.push(rep.luck.verdict);
    }
    const ph = rep.phases[0];
    if (ph && rep.totalLoss > 0.05 && ph.loss / rep.totalLoss >= 0.5 && rep.phases.length > 1) parts.push('Most of your loss (' + pct(ph.loss / rep.totalLoss) + ') came in the ' + ph.name.toLowerCase() + ' phase.');
    if (rep.focus && rep.totalLoss >= 0.04) parts.push('Work on this next: ' + rep.focus.name + ' (' + plural(rep.focus.count, 'error') + ', ' + rep.focus.loss.toFixed(2) + ' lost). ' + rep.focus.advice);
    if (c.hinted) parts.push(plural(c.hinted, 'hinted move') + ' not counted.');
    const v = rep.verified;
    if (v && v.judged) parts.push('Rollout check: ' + v.confirmed + ' of ' + v.judged + ' flagged ' + (v.judged === 1 ? 'play' : 'plays') + ' confirmed' +
      (v.unconfirmed ? '; ' + v.unconfirmed + ' did not hold up and ' + (v.unconfirmed === 1 ? 'is' : 'are') + ' not counted' + (rep.engine && rep.engine.pr != null && Math.abs(rep.engine.pr - rep.pr) >= 0.05 ? ' (the engine\'s first estimate was PR ' + rep.engine.pr.toFixed(1) + ')' : '') : '') + '.');
    return parts.join(' ');
  }

  function turnLine(t) {
    const who = t.player === 0 ? 'You' : 'Opp';
    if (t.type === 'double') return who + ' doubles to ' + (t.cube * 2) + ' — ' + (t.player === 0 ? 'Opp' : 'You') + ' ' + (t.response === 'take' ? 'takes' : 'passes');
    return who + ' ' + t.dice[0] + '-' + t.dice[1] + ': ' + fmtMoves(t.player, t.moves);
  }
  function claudeExport(record, rep) {
    const L = [];
    L.push('BACKGAMMON GAME REVIEW — please coach me on this game.');
    L.push('I am "You" (moving from my 24-point to my 1-point). All point numbers are from my side. Equities are cubeless money equity from the game\'s built-in engine (weaker than XG/GNU — verify key positions if you can; GNU position IDs are given, player on roll first).');
    L.push('');
    L.push('Level: ' + (record.level || '?') + ' | ' + (record.matchLen ? 'Match to ' + record.matchLen + ', score before ' + (record.scoreBefore || [0, 0]).join('-') : 'Money game') + ' | ' + resultLine(record));
    if (rep.pr != null) L.push('Estimated PR ' + rep.pr.toFixed(1) + ' (' + rep.rating + '), error rate ' + rep.errorRate.toFixed(1) + ' millipoints/decision, ' + rep.counts.unforced + ' unforced decisions: ' + rep.counts.blunders + ' blunders, ' + rep.counts.mistakes + ' mistakes, ' + rep.counts.inaccuracies + ' inaccuracies.');
    if (rep.luck) L.push('Luck (sum of roll luck): me ' + eq(rep.luck.you) + ', opponent ' + eq(rep.luck.opp) + '.');
    if (rep.themes.length) L.push('Error themes: ' + rep.themes.map(t => t.name + ' ×' + t.count + ' (' + t.loss.toFixed(2) + ')').join('; '));
    if (rep.phases.length) L.push('Loss by phase: ' + rep.phases.map(p => p.name + ' ' + p.loss.toFixed(2)).join('; '));
    L.push(''); L.push('MY ERRORS (worst first)');
    rep.mistakes.slice(0, 12).forEach((m, k) => {
      L.push('');
      L.push((k + 1) + '. Turn ' + m.n + ' — ' + SEVERITY.label[m.severity] + ', lost ' + m.loss.toFixed(3) + ' [' + (PHASES[m.phase] || PHASES.middle).name + ']');
      L.push(positionText(m.posBefore, 0));
      L.push('Cube ' + m.cube + (m.cubeOwner === -1 ? ' (centred)' : m.cubeOwner === 0 ? ' (mine)' : ' (opponent\'s)') + ' | GNU ID ' + m.gnuId);
      if (m.kind === 'move') {
        L.push('Roll ' + m.dice[0] + '-' + m.dice[1] + '. I played ' + m.played.notation + ' (' + eq(m.played.equity) + '); engine best ' + m.best.notation + ' (' + eq(m.best.equity) + ').');
      } else {
        L.push('Cube decision: I chose ' + m.action + '; engine says ' + m.best + '. Win ' + pct(m.analysis.pWin) + ' / gammon ' + pct(m.analysis.pGammonWin) + ' for the player on roll.');
      }
      L.push('Coach: ' + m.explanation);
      if (m.rollout) L.push(m.rollout.text + (m.engineLoss != null && m.engineLoss !== m.loss ? ' (engine\'s first estimate: ' + m.engineLoss.toFixed(3) + ')' : ''));
    });
    if (!rep.mistakes.length) L.push('(none above the 0.02 threshold)');
    const unc = unconfirmedOf(rep);
    if (unc.length) {
      L.push(''); L.push('FLAGGED BY THE ENGINE BUT NOT UPHELD BY ROLLOUT (not counted as errors)');
      unc.forEach(m => {
        L.push('- Turn ' + m.n + (m.kind === 'move' ? ', roll ' + m.dice[0] + '-' + m.dice[1] + ': I played ' + m.played.notation + ', engine preferred ' + m.best.notation : ', cube: I chose ' + m.action) + ' (engine loss ' + m.engineLoss.toFixed(3) + '). ' + m.rollout.text + ' GNU ID ' + m.gnuId);
      });
    }
    if (rep.verified && rep.verified.judged) L.push('', 'Rollouts are short truncated rollouts (same dice for both plays, 1-ply play, about 10 plies deep), so treat ± as a guide.');
    L.push(''); L.push('FULL TRANSCRIPT');
    const byI = {}; rep.decisions.forEach(d => { if (d.kind === 'move') byI[d.i] = d; });
    (record.turns || []).forEach((t, i) => {
      const d = byI[i];
      L.push((i + 1) + '. ' + turnLine(t) + (d && d.loss >= SEVERITY.ok ? '   ?? ' + d.severity + ' −' + d.loss.toFixed(3) + ' (best ' + d.best.notation + ')' : ''));
    });
    L.push(''); L.push('Questions: What patterns do you see in my errors? What one concept should I study next, and how would you explain the top 3 positions?');
    return L.join('\n');
  }

  // =====================================================================================
  // Rollout verification of flagged decisions
  // =====================================================================================
  // A rollout plays the candidate positions out many times with the same dice (ai.rolloutBatch) and
  // averages the results; the paired difference played − best has a standard error, so we can say
  // whether the engine's verdict holds up. Verdicts: confirmed | smaller | larger | not-confirmed | overturned.
  const UNCONFIRMED = { 'not-confirmed': 1, overturned: 1 };
  const sevRank = s => SEVERITY.order.indexOf(s);
  const VERDICT_LABEL = { confirmed: 'Confirmed', smaller: 'Smaller than first thought', larger: 'Bigger than first thought',
    'not-confirmed': 'Not confirmed', overturned: 'Overturned', info: 'Inconclusive' };
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; }
  /** mean and standard error of the mean from n, Σx, Σx² */
  function meanSE(n, sum, sumSq) {
    if (!n) return { mean: 0, se: Infinity };
    const mean = sum / n;
    if (n < 2) return { mean, se: Infinity };
    const v = Math.max(0, (sumSq - n * mean * mean) / (n - 1));
    return { mean, se: Math.sqrt(v / n) };
  }
  /** Verdict for a rollout loss estimate (mean ± se) against the engine's loss. */
  function rolloutVerdict(mean, se, engineLoss) {
    if (mean < -2 * se) return 'overturned';
    // "cannot separate the plays" only counts against the engine when the rollout was precise enough
    // to have seen an error of the size the engine claimed; otherwise it is simply inconclusive
    if (Math.abs(mean) < 2 * se) return engineLoss > mean + 2 * se ? 'not-confirmed' : 'info';
    const rs = sevRank(severityOf(Math.max(0, mean))), es = sevRank(severityOf(engineLoss));
    if (rs === es || Math.abs(mean - engineLoss) <= 2 * se) return 'confirmed';
    return rs < es ? 'smaller' : 'larger';
  }
  const pm = (x, se) => Math.abs(x).toFixed(2) + ' ± ' + (1.96 * se).toFixed(2);
  const sevNoun = s => (s === 'ok' ? 'no real error' : SEVERITY.label[s].toLowerCase());

  /** Roll out the played position against the engine's best for one graded move.
   *  opts: { budgetMs: 6000, maxTrials: 360, minTrials: 108, batch: 12, plies: 10, seed, extend (continue
   *  d.rollout and ignore the early stop), onProgress({trials, fraction, loss, se}), isCancelled() }
   *  → null when there is nothing to roll out (forced, book, best = played, no rollout support). */
  async function verifyMove(d, ai, opts) {
    const o = opts || {}, A = wrapAI(ai);
    if (!A.rolloutBatch || !d || d.kind === 'cube' || d.forced || d.book || !d.played || !d.best) return null;
    const player = d.player || 0, opp = 1 - player;
    const pBest = BG.applyMoves(d.posBefore, player, d.best.moves), pPlayed = BG.applyMoves(d.posBefore, player, d.played.moves);
    if (BG.key(pBest) === BG.key(pPlayed)) return null;
    const positions = [pBest, pPlayed];
    // a second-best candidate within 0.03 of the best rides along, so a near-tie at the top is visible
    let alt = null;
    const second = (d.candidates || []).filter(c => !c.played && !c.best && c.equity != null && d.best.equity != null && d.best.equity - c.equity <= 0.03 && d.best.equity - c.equity >= -0.03)
      .sort((a, b) => b.equity - a.equity)[0];
    if (second) { alt = second; positions.push(BG.applyMoves(d.posBefore, player, second.moves)); }
    const engineLoss = d.engineLoss != null ? d.engineLoss : d.loss;
    const plies = o.plies != null ? o.plies : 10;
    const prev = o.extend && d.rollout && d.rollout.raw && d.rollout.kind === 'move' && d.rollout.plies === plies && !!d.rollout.raw.alt === !!alt ? d.rollout.raw : null;
    const raw = prev ? Object.assign({}, prev) : { n: 0, ds: 0, dss: 0, as: 0, ass: 0, ms: 0, alt: !!alt, seed: o.seed != null ? o.seed : hashStr(BG.key(d.posBefore) + d.dice.join('')) };
    const budget = o.budgetMs || 6000, minTrials = o.minTrials || 108, batch = o.batch || 12;
    const maxTrials = o.maxTrials || (o.extend ? Infinity : 360), start = raw.n, t0 = Date.now();
    let st = meanSE(raw.n, raw.ds, raw.dss);
    for (;;) {
      if (o.isCancelled && o.isCancelled()) break;
      const r = await A.rolloutBatch(positions, opp, { trials: Math.min(batch, maxTrials - raw.n), plies, seed: raw.seed, offset: raw.n, game: d.at || undefined });
      // equities are for the opponent (on roll); the mover's loss played − best is +(eq_played − eq_best)
      raw.n += r.trials; raw.ds += r.diffSum[1]; raw.dss += r.diffSumSq[1];
      if (alt) { raw.as += r.diffSum[2]; raw.ass += r.diffSumSq[2]; }
      st = meanSE(raw.n, raw.ds, raw.dss);
      const el = Date.now() - t0;
      if (o.onProgress) { try { o.onProgress({ trials: raw.n, fraction: Math.min(1, Math.max(el / budget, maxTrials === Infinity ? 0 : (raw.n - start) / (maxTrials - start))), loss: st.mean, se: st.se }); } catch (e) { /* ignore */ } }
      if (raw.n >= maxTrials || el >= budget) break;
      if (!o.extend && raw.n >= minTrials && Math.abs(st.mean) > 3 * st.se) break;
    }
    raw.ms += Date.now() - t0;
    if (!raw.n) return null;
    return moveRolloutResult(d, raw, plies, engineLoss, alt);
  }
  function moveRolloutResult(d, raw, plies, engineLoss, alt) {
    const st = meanSE(raw.n, raw.ds, raw.dss), n = raw.n, loss = st.mean, se = st.se;
    const enough = n >= 36 && isFinite(se);
    const verdict = enough ? rolloutVerdict(loss, se, engineLoss) : 'info';
    const severity = severityOf(Math.max(0, loss));
    const head = 'Rollout (' + n + ' trials, ' + plies + ' plies)';
    let text;
    if (verdict === 'info') text = head + ' is inconclusive: your play came out ' + (loss >= 0 ? 'worse' : 'better') + ' by ' + (isFinite(se) ? pm(loss, se) : Math.abs(loss).toFixed(2)) + ', too wide a margin to check an error of ' + engineLoss.toFixed(2) + '. The engine\'s verdict stands for now — roll it out longer to settle it.';
    else if (verdict === 'confirmed') text = head + ': your play loses ' + pm(loss, se) + ' — confirmed ' + sevNoun(severityOf(engineLoss)) + '.';
    else if (verdict === 'smaller') text = head + ': your play loses ' + pm(loss, se) + ' — ' + (severity === 'ok' ? 'much less than the engine\'s first estimate of ' + engineLoss.toFixed(2) + '; hardly an error.' : 'an error, but smaller than the engine\'s first estimate of ' + engineLoss.toFixed(2) + ' (now ' + (severity === 'inaccuracy' ? 'an inaccuracy' : 'a ' + sevNoun(severity)) + ').');
    else if (verdict === 'larger') text = head + ': your play loses ' + pm(loss, se) + ' — even costlier than the engine\'s first estimate of ' + engineLoss.toFixed(2) + ' (' + sevNoun(severity) + ').';
    else if (verdict === 'not-confirmed') text = head + ' does not confirm this: the two plays came out within ' + pm(loss, se) + ' of each other. Treat it as a close call.';
    else text = head + ' disagrees with the engine: your ' + d.played.notation + ' came out ' + pm(loss, se) + ' better than ' + d.best.notation + '. This is not counted as an error.';
    const out = { kind: 'move', trials: n, plies, loss, se, ci95: [loss - 1.96 * se, loss + 1.96 * se], verdict, severity, engineLoss,
      adjLoss: verdict === 'overturned' ? 0 : verdict === 'confirmed' || verdict === 'info' ? engineLoss : Math.max(0, loss), text, ms: raw.ms, raw };
    if (alt) {
      const a = meanSE(n, raw.as, raw.ass);   // mover's equity of alt − best = −(Σ diff)/n
      out.alt = { notation: alt.notation, moves: alt.moves, gain: -a.mean, se: a.se };
      if (enough && -a.mean > 2 * a.se) out.text += ' The rollout slightly prefers ' + alt.notation + ' to the engine\'s ' + d.best.notation + ' (by ' + pm(a.mean, a.se) + '), so either is a fine "best".';
    }
    return out;
  }

  function cubeLoss(action, nd, dt, dp) {
    const dbl = Math.min(dt, dp);
    if (action === 'double') return { loss: Math.max(0, nd - dbl), best: dbl > nd ? 'double' : 'no-double' };
    if (action === 'no-double') return { loss: Math.max(0, dbl - nd), best: dbl > nd ? 'double' : 'no-double' };
    if (action === 'take') return { loss: Math.max(0, dt - dp), best: dt <= dp ? 'take' : 'pass' };
    return { loss: Math.max(0, dp - dt), best: dt <= dp ? 'take' : 'pass' };
  }
  /** Roll out the pre-roll position of a graded cube decision and re-run the cube analysis on the
   *  rolled-out probabilities. opts as verifyMove, plus { record } for match context. */
  async function verifyCube(d, ai, opts) {
    const o = opts || {}, A = wrapAI(ai);
    if (!A.rolloutBatch || !d || d.kind !== 'cube') return null;
    const byRoller = d.action === 'double' || d.action === 'no-double', roller = byRoller ? d.player : 1 - d.player;
    const game = cubeGame({ posBefore: d.posBefore, player: roller, cube: d.cube, cubeOwner: d.cubeOwner }, o.record);
    const engineLoss = d.engineLoss != null ? d.engineLoss : d.loss;
    const plies = o.plies != null ? o.plies : 10;
    const prev = o.extend && d.rollout && d.rollout.raw && d.rollout.kind === 'cube' && d.rollout.plies === plies ? d.rollout.raw : null;
    const raw = prev ? JSON.parse(JSON.stringify(prev)) : { n: 0, s: 0, ss: 0, ms: 0, p: { pWin: 0, pGammonWin: 0, pBgWin: 0, pGammonLoss: 0, pBgLoss: 0 }, seed: o.seed != null ? o.seed : hashStr(BG.key(d.posBefore) + 'cube') };
    const budget = o.budgetMs || 6000, batch = o.batch || 12, maxTrials = o.maxTrials || (o.extend ? Infinity : 360), start = raw.n, t0 = Date.now();
    for (;;) {
      if (o.isCancelled && o.isCancelled()) break;
      const r = await A.rolloutBatch([d.posBefore], roller, { trials: Math.min(batch, maxTrials - raw.n), plies, seed: raw.seed, offset: raw.n });
      raw.n += r.trials; raw.s += r.sum[0]; raw.ss += r.sumSq[0];
      Object.keys(raw.p).forEach(k => { raw.p[k] += (r.probs[0] && r.probs[0][k]) || 0; });
      const el = Date.now() - t0;
      if (o.onProgress) { try { o.onProgress({ trials: raw.n, fraction: Math.min(1, Math.max(el / budget, maxTrials === Infinity ? 0 : (raw.n - start) / (maxTrials - start))) }); } catch (e) { /* ignore */ } }
      if (raw.n >= maxTrials || el >= budget) break;
    }
    raw.ms += Date.now() - t0;
    const n = raw.n;
    if (!n) return null;
    const probs = {}; Object.keys(raw.p).forEach(k => { probs[k] = raw.p[k] / n; });
    const e = meanSE(n, raw.s, raw.ss);
    const sePWin = Math.min(Math.sqrt(Math.max(1e-9, probs.pWin * (1 - probs.pWin)) / n), isFinite(e.se) ? e.se / 2 : 1);
    const shift = dp => {     // move pWin by dp, scaling the gammon shares with it
      const p = clamp(probs.pWin + dp, 0.001, 0.999), fw = probs.pWin > 1e-6 ? p / probs.pWin : 1, fl = probs.pWin < 1 - 1e-6 ? (1 - p) / (1 - probs.pWin) : 1;
      return { pWin: p, pGammonWin: probs.pGammonWin * fw, pBgWin: probs.pBgWin * fw, pGammonLoss: probs.pGammonLoss * fl, pBgLoss: probs.pBgLoss * fl };
    };
    const ask = async pr => { const a = await A.analyzeCube(game, roller, { probs: pr }); const r = a && a.rollout; return r && r.noDouble != null && r.doubleTake != null ? { nd: r.noDouble, dt: r.doubleTake, dp: r.doublePass != null ? r.doublePass : 1 } : null; };
    let eqs = null, lo = null, hi = null;
    try { eqs = await ask(probs); if (eqs) { lo = await ask(shift(-2 * sePWin)); hi = await ask(shift(2 * sePWin)); } } catch (err) { eqs = null; }
    const A0 = d.analysis || {};
    const head = 'Rollout (' + n + ' trials, ' + plies + ' plies)';
    const who = byRoller ? 'you win ' : 'the doubler wins ';
    const nums = who + pct(probs.pWin) + ' ± ' + Math.round(196 * sePWin) + ' (gammons ' + pct(probs.pGammonWin) + ', gammons lost ' + pct(probs.pGammonLoss) + '); the engine\'s first estimate was ' + pct(A0.pWin || 0) + ' (' + pct(A0.pGammonWin || 0) + ' / ' + pct(A0.pGammonLoss || 0) + ')';
    const out = { kind: 'cube', trials: n, plies, probs, se: sePWin, equitySe: e.se, engineLoss, ms: raw.ms, raw };
    if (!eqs || n < 36) {
      return Object.assign(out, { verdict: 'info', loss: null, severity: d.engineSeverity || d.severity, adjLoss: engineLoss, equities: null,
        text: head + ': ' + nums + '.' + (n < 36 ? ' Too few trials to judge.' : '') });
    }
    const c = cubeLoss(d.action, eqs.nd, eqs.dt, eqs.dp), all = [c.loss];
    if (lo) all.push(cubeLoss(d.action, lo.nd, lo.dt, lo.dp).loss);
    if (hi) all.push(cubeLoss(d.action, hi.nd, hi.dt, hi.dp).loss);
    const minL = Math.min.apply(null, all), maxL = Math.max.apply(null, all), se = (maxL - minL) / 4;
    let verdict;
    if (maxL < SEVERITY.ok) verdict = 'overturned';                       // right (or within noise) across the whole interval
    else if (minL < SEVERITY.ok) verdict = maxL >= engineLoss ? 'info' : 'not-confirmed';   // includes "no error"; inconclusive if it also still includes the engine's figure
    else { const rs = sevRank(severityOf(c.loss)), es = sevRank(severityOf(engineLoss)); verdict = rs === es || (engineLoss >= minL && engineLoss <= maxL) ? 'confirmed' : rs < es ? 'smaller' : 'larger'; }
    const severity = severityOf(c.loss), act = d.action.replace('-', ' ');
    let text = head + ': ' + nums + '. ';
    if (verdict === 'confirmed') text += 'On those numbers your ' + act + ' still costs about ' + c.loss.toFixed(2) + ' — confirmed ' + sevNoun(severityOf(engineLoss)) + '.';
    else if (verdict === 'smaller') text += 'On those numbers your ' + act + ' costs about ' + c.loss.toFixed(2) + ', less than the first estimate of ' + engineLoss.toFixed(2) + '.';
    else if (verdict === 'larger') text += 'On those numbers your ' + act + ' costs about ' + c.loss.toFixed(2) + ', more than the first estimate of ' + engineLoss.toFixed(2) + '.';
    else if (verdict === 'not-confirmed') text += 'That is too close to the line to call your ' + act + ' an error (cost between ' + minL.toFixed(2) + ' and ' + maxL.toFixed(2) + '). Treat it as a borderline cube.';
    else if (verdict === 'info') text += 'That margin is too wide to settle it (cost anywhere between ' + minL.toFixed(2) + ' and ' + maxL.toFixed(2) + '); the engine\'s verdict stands for now.';
    else text += 'On those numbers your ' + act + ' was right. This is not counted as an error.';
    return Object.assign(out, { verdict, loss: c.loss, lossRange: [minL, maxL], rolloutBest: c.best, severity, equities: { noDouble: eqs.nd, doubleTake: eqs.dt, doublePass: eqs.dp },
      adjLoss: verdict === 'overturned' ? 0 : verdict === 'confirmed' || verdict === 'info' ? engineLoss : verdict === 'not-confirmed' ? Math.min(c.loss, SEVERITY.ok / 2) : c.loss, text, lossSe: se });
  }

  /** Store a rollout result on a decision and adjust its loss / severity (engine numbers are kept
   *  as engineLoss / engineSeverity / engineHeadline). Call recomputeReport afterwards. */
  function applyRollout(d, res) {
    if (!res) return false;
    if (d.engineLoss == null) { d.engineLoss = d.loss; d.engineSeverity = d.severity; d.engineHeadline = d.headline; }
    d.rollout = res;
    const before = d.severity;
    if (res.verdict === 'info') { d.loss = d.engineLoss; d.severity = d.engineSeverity; }
    else if (res.verdict === 'confirmed') { d.loss = d.engineLoss; d.severity = d.engineSeverity; }
    else { d.loss = res.adjLoss; d.severity = severityOf(d.loss); }
    const rest = String(d.engineHeadline).replace(/^(Blunder|Mistake|Inaccuracy) — /, '');
    d.headline = isUnconfirmed(d) ? 'Not confirmed by rollout — ' + rest : d.severity === d.engineSeverity ? d.engineHeadline : (d.severity === 'ok' ? 'Minor' : SEVERITY.label[d.severity]) + ' — ' + rest;
    return d.severity !== before;
  }
  const isUnconfirmed = d => !!(d && d.rollout && UNCONFIRMED[d.rollout.verdict]);
  /** decisions the engine flagged but the rollout did not uphold (shown de-emphasised, never drilled) */
  const unconfirmedOf = report => (report.decisions || []).filter(isUnconfirmed).sort((a, b) => b.engineLoss - a.engineLoss);
  /** decisions verifyReport would roll out next */
  function verifyTargets(report, max) {
    return (report.decisions || []).filter(d => d.counted && !d.rollout && !d.book && !d.forced && sevRank(d.engineSeverity || d.severity) >= 2)
      .sort((a, b) => b.loss - a.loss).slice(0, max || 8);
  }

  /** Verify every mistake / blunder of a report by rollout (worst first, at most opts.max = 8), store
   *  the result on each decision (d.rollout) and recompute the report from the adjusted losses.
   *  opts: { onProgress({phase:'start'|'progress'|'result'|'done', i, decision, done, total, trials, fraction, result}),
   *          budgetMs (total, default 6 s per decision), perDecisionMs, max, isCancelled(), plus verifyMove options } */
  async function verifyReport(record, report, ai, opts) {
    const o = opts || {}, A = wrapAI(ai);
    const already = (report.decisions || []).filter(d => d.rollout).length;
    const targets = A.rolloutBatch ? verifyTargets(report, o.max) : [];
    const total = already + targets.length, t0 = Date.now();
    const per = o.perDecisionMs || 6000, budget = o.budgetMs || per * targets.length;
    const emit = info => { if (o.onProgress) { try { o.onProgress(info); } catch (e) { /* ignore */ } } };
    let done = already;
    report.verified = Object.assign({ done, total, changed: 0, confirmed: 0 }, report.verified || {}, { total, finished: false });
    for (let k = 0; k < targets.length; k++) {
      if (o.isCancelled && o.isCancelled()) break;
      const left = budget - (Date.now() - t0);
      if (left <= 0) break;
      const d = targets[k], ms = Math.max(500, Math.min(per, left / (targets.length - k) * 1.5));
      emit({ phase: 'start', i: d.i, decision: d, done, total, trials: 0, fraction: 0 });
      const vo = Object.assign({}, o, { record, budgetMs: ms, onProgress: p => emit({ phase: 'progress', i: d.i, decision: d, done, total, trials: p.trials, fraction: p.fraction }) });
      let res = null;
      try { res = d.kind === 'cube' ? await verifyCube(d, A, vo) : await verifyMove(d, A, vo); } catch (e) { res = null; }
      if (o.isCancelled && o.isCancelled() && (!res || res.trials < 36)) break;
      if (res) { applyRollout(d, res); done++; recomputeReport(record, report); report.verified.total = total; }
      emit({ phase: 'result', i: d.i, decision: d, done, total, result: res });
    }
    recomputeReport(record, report);
    report.verified.total = Math.max(total, report.verified.done);
    report.verified.finished = verifyTargets(report, o.max).length === 0;
    report.verified.ms = (report.verified.ms || 0) + (Date.now() - t0);
    emit({ phase: 'done', done: report.verified.done, total: report.verified.total });
    return report;
  }

  // =====================================================================================
  // Store (progress over time)
  // =====================================================================================
  const DAY = 86400000;
  const INTERVALS = [0, 1, 3, 7, 16, 35];     // days until next review after n correct answers in a row
  const RETRY_MS = 10 * 60000;                // a missed drill comes back after 10 minutes
  function memoryStorage() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _m: m }; }

  function makeStore(storage, nowFn) {
    const P = 'bg1.', K = { record: P + 'record', history: P + 'history', ids: P + 'gameIds', game: P + 'game.', drills: P + 'drills' };
    let st = storage || null;
    const now = () => (nowFn ? nowFn() : Date.now());
    const backend = () => {
      if (st) return st;
      try { if (root && root.localStorage) { root.localStorage.getItem(P + 'x'); st = root.localStorage; } } catch (e) { /* blocked */ }
      if (!st) st = memoryStorage();
      return st;
    };
    const get = (k, def) => { try { const v = backend().getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } };
    const set = (k, v) => { try { backend().setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
    const del = k => { try { backend().removeItem(k); } catch (e) { /* ignore */ } };
    const blankRec = () => ({ games: 0, wins: 0, losses: 0, byLevel: {}, streak: 0, bestStreak: 0, lossStreak: 0, matchesW: 0, matchesL: 0, gammonsW: 0, gammonsL: 0, points: 0 });

    function dehydrate(report) {
      if (!report) return null;
      const r = Object.assign({}, report);
      r.mistakeIdx = (report.mistakes || []).map(m => report.decisions.indexOf(m));
      delete r.mistakes;
      return r;
    }
    function hydrate(r) {
      if (!r) return null;
      if (!r.mistakes) r.mistakes = (r.mistakeIdx || []).map(i => r.decisions[i]).filter(Boolean);
      delete r.mistakeIdx;
      return r;
    }
    function histEntry(record, report, old) {
      const e = old || { id: record.id };
      e.date = record.endedAt || e.date || now(); e.level = record.level; e.result = record.result || null;
      e.won = !!(record.result && record.result.winner === 0); e.matchLen = record.matchLen || 0;
      if (report) {
        e.errorRate = report.errorRate; e.pr = report.pr; e.rating = report.rating;
        e.mistakes = report.counts.mistakes; e.blunders = report.counts.blunders; e.inaccuracies = report.counts.inaccuracies;
        e.decisions = report.counts.unforced; e.totalLoss = report.totalLoss;
        e.themes = report.themes.map(t => ({ id: t.id, count: t.count, loss: t.loss }));
        e.phases = report.phases.map(p => ({ id: p.id, count: p.count, loss: p.loss, decisions: p.decisions }));
        e.luck = report.luck ? report.luck.net : null;
      } else if (e.errorRate === undefined) { e.errorRate = null; e.pr = null; e.mistakes = null; e.blunders = null; }
      return e;
    }

    const api = {
      keys: K,
      /** Save a finished game (idempotent per record.id; call again with a report to attach the analysis). */
      saveGame(record, report) {
        if (!record || !record.id || !record.result) return false;
        const hist = get(K.history, []);
        let e = hist.find(h => h.id === record.id);
        if (!e) {
          const rec = Object.assign(blankRec(), get(K.record, {}));
          const r = record.result, won = r.winner === 0, lv = record.level || 'unknown';
          const bl = rec.byLevel[lv] || (rec.byLevel[lv] = { w: 0, l: 0, gammonsW: 0, gammonsL: 0, points: 0 });
          rec.games++;
          if (won) { rec.wins++; bl.w++; rec.streak++; rec.lossStreak = 0; if (rec.streak > rec.bestStreak) rec.bestStreak = rec.streak; }
          else { rec.losses++; bl.l++; rec.streak = 0; rec.lossStreak++; }
          if (r.mult >= 2 && !r.dropped) { if (won) { rec.gammonsW++; bl.gammonsW++; } else { rec.gammonsL++; bl.gammonsL++; } }
          const pts = (won ? 1 : -1) * (r.points || 0); rec.points += pts; bl.points += pts;
          if (record.matchOver && record.matchLen > 0) { if (record.matchWinner === 0) rec.matchesW++; else rec.matchesL++; }
          set(K.record, rec);
          e = histEntry(record, report); hist.push(e);
        } else histEntry(record, report, e);
        while (hist.length > 200) hist.shift();
        // full copies of the last 15
        let ids = get(K.ids, []).filter(id => id !== record.id); ids.push(record.id);
        const prev = get(K.game + record.id, null);
        const payload = { record, report: report ? dehydrate(report) : (prev ? prev.report : null) };
        while (ids.length > 15) del(K.game + ids.shift());
        let ok = set(K.game + record.id, payload);
        while (!ok && ids.length > 1) { del(K.game + ids.shift()); ok = set(K.game + record.id, payload); }
        if (!ok) ids = ids.filter(id => id !== record.id);
        set(K.ids, ids);
        hist.forEach(h => { h.hasFull = ids.indexOf(h.id) >= 0; });
        set(K.history, hist);
        if (report) api.addDrills(report);
        return true;
      },
      hasGame(id) { return get(K.history, []).some(h => h.id === id); },
      getRecord() { return Object.assign(blankRec(), get(K.record, {})); },
      getHistory() { return get(K.history, []).slice().reverse(); },   // newest first
      getGame(id) { const g = get(K.game + id, null); if (!g) return null; g.report = hydrate(g.report); return g; },
      /** Themes ranked by recency-weighted equity lost over the last `n` analysed games (default 20). */
      getWeaknesses(n) {
        const games = get(K.history, []).filter(h => h.themes).slice(-(n || 20));
        const map = {};
        games.forEach((h, k) => {
          const w = 0.5 + 0.5 * (k + 1) / games.length;
          h.themes.forEach(t => {
            const m = map[t.id] || (map[t.id] = { id: t.id, name: (THEMES[t.id] || {}).name || t.id, count: 0, loss: 0, games: 0, score: 0, advice: (THEMES[t.id] || {}).advice || '', lesson: (THEMES[t.id] || {}).lesson || '' });
            m.count += t.count; m.loss += t.loss; m.games++; m.score += t.loss * w;
          });
        });
        const out = Object.values(map).sort((a, b) => b.score - a.score);
        const tot = out.reduce((s, t) => s + t.loss, 0) || 1;
        const drills = get(K.drills, []);
        out.forEach(t => { t.share = t.loss / tot; t.drills = drills.filter(d => (d.themes || []).indexOf(t.id) >= 0).length; });
        return out;
      },
      /** Equity lost by game phase over the last `n` analysed games. */
      getPhaseLosses(n) {
        const games = get(K.history, []).filter(h => h.phases).slice(-(n || 20));
        const map = {};
        games.forEach(h => h.phases.forEach(p => {
          const m = map[p.id] || (map[p.id] = { id: p.id, name: (PHASES[p.id] || {}).name || p.id, count: 0, loss: 0, decisions: 0 });
          m.count += p.count; m.loss += p.loss; m.decisions += p.decisions || 0;
        }));
        const out = Object.values(map).sort((a, b) => b.loss - a.loss);
        const tot = out.reduce((s, t) => s + t.loss, 0) || 1;
        out.forEach(p => { p.share = p.loss / tot; p.pr = p.decisions ? p.loss / p.decisions * 500 : null; });
        return out;
      },
      /** Chronological [{id,date,errorRate,pr,avg (5-game rolling PR),level,won}] for analysed games. */
      getTrend() {
        const g = get(K.history, []).filter(h => h.errorRate != null);
        return g.map((h, i) => {
          const win = g.slice(Math.max(0, i - 4), i + 1);
          return { id: h.id, date: h.date, errorRate: h.errorRate, pr: h.pr != null ? h.pr : h.errorRate / 2, level: h.level, won: h.won,
            avg: win.reduce((s, x) => s + (x.pr != null ? x.pr : x.errorRate / 2), 0) / win.length };
        });
      },

      // ---- drills ----
      _deck() {
        let deck = get(K.drills, null);
        if (!deck) { deck = []; }
        if (!deck.some(d => d.source === 'opening') && !get(P + 'openingSeeded', false)) {
          const book = openingBook(), t = now();
          Object.keys(book).forEach(k => {
            const b = book[k], dice = [+k[0], +k[1]];
            deck.push({ id: 'open:' + k, source: 'opening', pos: BG.newPosition(), dice, player: 0, bestMoves: b[0].moves, bestNotation: b[0].notation,
              accept: b.map(x => x.moves), acceptNotation: b.map(x => x.notation), playedMoves: null, loss: 0, themes: ['opening'],
              headline: 'Opening ' + k[0] + '-' + k[1], explanation: 'Book play for an opening ' + k[0] + '-' + k[1] + ': ' + b[0].notation + (b.length > 1 ? ' (also accepted: ' + b.slice(1).map(x => x.notation).join(', ') + ')' : '') + '. It ' + describePlay(BG.newPosition(), b[0].moves, 0) + '.',
              tip: THEMES.opening.lesson, due: t, streak: 0, seen: 0, created: t });
          });
          set(P + 'openingSeeded', true); set(K.drills, deck);
        }
        return deck;
      },
      /** Add the mistakes and blunders of a report to the deck (idempotent). Returns the number added. */
      addDrills(report, opts) {
        const minLoss = (opts && opts.minLoss) || SEVERITY.inaccuracy;
        const deck = api._deck(); let added = 0;
        (report.mistakes || []).forEach(m => {
          if ((m.kind !== 'move' && m.kind !== 'cube') || m.hintUsed || m.loss < minLoss || isUnconfirmed(m)) return;
          const d = drillFrom(report, m, now());
          if (deck.some(x => x.id === d.id)) return;
          deck.push(d); added++;
        });
        // rollout verification: drop drills the rollout did not uphold, refresh the rest
        let touched = false;
        (report.decisions || report.mistakes || []).forEach(m => {
          if (!m.rollout) return;
          const id = drillId(report, m), k = deck.findIndex(x => x.id === id);
          if (k < 0) return;
          if (isUnconfirmed(m) || m.loss < SEVERITY.ok) { deck.splice(k, 1); touched = true; }
          else if (deck[k].loss !== m.loss) { deck[k].loss = m.loss; deck[k].severity = m.severity; deck[k].verified = m.rollout.verdict; touched = true; }
        });
        if (deck.length > 160) {   // drop mastered, then smallest-loss own drills
          deck.sort((a, b) => (a.source === 'opening' ? -1 : 0) - (b.source === 'opening' ? -1 : 0) || (a.streak >= 5 ? 1 : 0) - (b.streak >= 5 ? 1 : 0) || b.loss - a.loss);
          deck.length = 160;
        }
        if (added || touched) set(K.drills, deck);
        return added;
      },
      /** Whole deck, most urgent first (due date, then bigger loss). Each drill gets isDue.
       *  opts: { dueOnly, theme, source } */
      getDrills(opts) {
        const o = opts || {}, t = now();
        let deck = api._deck().map(d => Object.assign({}, d, { isDue: d.due <= t }));
        if (o.theme) deck = deck.filter(d => (d.themes || []).indexOf(o.theme) >= 0);
        if (o.source) deck = deck.filter(d => d.source === o.source);
        if (o.dueOnly) deck = deck.filter(d => d.isDue);
        deck.sort((a, b) => (b.isDue - a.isDue) || (a.isDue ? (b.loss - a.loss) || (a.due - b.due) : a.due - b.due));
        return deck;
      },
      dueCount() { const t = now(); return api._deck().filter(d => d.due <= t).length; },
      getDrill(id) { return api._deck().find(d => d.id === id) || null; },
      /** Record a drill attempt. Correct → longer interval (1, 3, 7, 16, 35 days); wrong → back in 10 minutes. */
      gradeDrill(id, correct) {
        const deck = api._deck(), d = deck.find(x => x.id === id);
        if (!d) return null;
        const t = now();
        d.seen = (d.seen || 0) + 1; d.last = t; d.lastCorrect = !!correct;
        if (correct) { d.streak = (d.streak || 0) + 1; d.due = t + INTERVALS[Math.min(d.streak, INTERVALS.length - 1)] * DAY; }
        else { d.streak = 0; d.lapses = (d.lapses || 0) + 1; d.due = t + RETRY_MS; }
        d.mastered = d.streak >= 5;
        set(K.drills, deck);
        return Object.assign({}, d, { isDue: d.due <= t });
      },
      removeDrill(id) { set(K.drills, api._deck().filter(d => d.id !== id)); },

      // ---- settings (coach-owned) ----
      getSettings() { return Object.assign({ autoVerify: true }, get(P + 'coachSettings', {})); },
      setSettings(patch) { const v = Object.assign(api.getSettings(), patch || {}); set(P + 'coachSettings', v); return v; },

      // ---- backup ----
      exportAll() {
        const data = {};
        [K.record, K.history, K.ids, K.drills, P + 'openingSeeded'].forEach(k => { const v = get(k, undefined); if (v !== undefined) data[k] = v; });
        get(K.ids, []).forEach(id => { const v = get(K.game + id, undefined); if (v !== undefined) data[K.game + id] = v; });
        return JSON.stringify({ app: 'bg-coach', version: VERSION, exportedAt: now(), data });
      },
      importAll(json) {
        try {
          const o = typeof json === 'string' ? JSON.parse(json) : json;
          if (!o || o.app !== 'bg-coach' || !o.data) return false;
          api.reset();
          Object.keys(o.data).forEach(k => { if (k.indexOf(P) === 0) set(k, o.data[k]); });
          return true;
        } catch (e) { return false; }
      },
      reset() {
        get(K.ids, []).forEach(id => del(K.game + id));
        [K.record, K.history, K.ids, K.drills, P + 'openingSeeded'].forEach(del);
      },
    };
    return api;
  }
  // a turn can hold both a cube decision and a checker play, so cube drills carry their own suffix
  const drillId = (report, m) => (report.id || 'g') + ':' + m.i + (m.kind === 'cube' ? ':cube' : '');
  const CUBE_WORD = { double: 'Double', 'no-double': 'No double', take: 'Take', pass: 'Pass' };
  /** The two answers of a cube drill, as [{ value, label }]. */
  function cubeChoices(d) { return (d.side === 'take' ? ['take', 'pass'] : ['double', 'no-double']).map(v => ({ value: v, label: CUBE_WORD[v] })); }
  function cubeQuestion(d) {
    const c = d.cube || 1, own = d.cubeOwner === -1 || d.cubeOwner == null ? 'in the middle' : d.cubeOwner === 0 ? 'yours' : 'the opponent\'s';
    return (scoreText(d.at) ? scoreText(d.at) + '. ' : '') + (d.side === 'take' ? 'The opponent doubles to ' + c * 2 + '. Take or pass?' : 'You are on roll, cube on ' + c + ' (' + own + '). Double or roll on?');
  }
  function drillFrom(report, m, t) {
    if (m.kind === 'cube') {
      return { id: drillId(report, m), kind: 'cube', source: 'game', gameId: report.id, turn: m.n, pos: m.posBefore, player: 0,
        side: m.action === 'take' || m.action === 'pass' ? 'take' : 'roll', best: m.best, played: m.action, loss: m.loss, severity: m.severity,
        themes: m.themes || [], phase: 'cube', headline: m.headline, explanation: m.explanation, tip: m.tip,
        cube: m.cube || 1, cubeOwner: m.cubeOwner == null ? -1 : m.cubeOwner, at: m.at || null, gnuId: m.gnuId, due: t, streak: 0, seen: 0, created: t };
    }
    return { id: drillId(report, m), source: 'game', gameId: report.id, turn: m.n, pos: m.posBefore, dice: m.dice, player: 0,
      bestMoves: m.best.moves, bestNotation: m.best.notation, cubeOwner: m.cubeOwner, playedMoves: m.played.moves, playedNotation: m.played.notation,
      loss: m.loss, severity: m.severity, themes: m.themes || [], phase: m.phase, headline: m.headline, explanation: m.explanation, tip: m.tip,
      choices: (m.candidates || []).slice(0, 5).map(c => ({ moves: c.moves, notation: c.notation, equity: c.equity })),
      cube: m.cube, at: m.at || null, gnuId: m.gnuId, due: t, streak: 0, seen: 0, created: t };
  }

  const api = {
    VERSION, SEVERITY, THEMES, PHASES, PR_BANDS, severityOf, ratingFor,
    features, shotCount, keithCount, positionId, positionText, fmtMoves, chains, describePlay, phaseOf,
    openingBook, bookFor, scoreCtx, scoreText, cubeChoices, cubeQuestion, CUBE_WORD, gradeMove, gradeCube, hint, analyzeGame, compareFacts,
    verifyMove, verifyCube, verifyReport, verifyTargets, applyRollout, recomputeReport, rolloutVerdict, unconfirmedOf, VERDICT_LABEL,
    makeStore, memoryStorage, store: makeStore(), ui: null, _internals: { wrapAI, drillFrom, meanSE, INTERVALS, RETRY_MS, DAY },
  };

  // =====================================================================================
  // DOM: miniBoard, review overlay, stats overlay, flashcards   (browser only)
  // =====================================================================================
  if (typeof document !== 'undefined') api.ui = (function () {
    const NS = 'http://www.w3.org/2000/svg';
    const COL = { you: '#ff7a6b', best: '#4fd08a', pick: '#e3b866', opp: '#d98a84' };
    let uid = 0, overlay = null, keyHandler = null, token = 0;
    function setAttrs(n, attrs) {
      for (const k in attrs || {}) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : v);
      }
    }
    function add(n, kids) { (Array.isArray(kids) ? kids : [kids]).forEach(c => { if (c == null || c === false) return; if (Array.isArray(c)) add(n, c); else n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); }); return n; }
    const el = (tag, attrs, kids) => { const n = document.createElement(tag); setAttrs(n, attrs); if (kids != null) add(n, kids); return n; };
    const sv = (tag, attrs, kids) => { const n = document.createElementNS(NS, tag); setAttrs(n, attrs); if (kids != null) add(n, kids); return n; };
    const fmtDate = t => { try { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
    const sevClass = s => 'bgc-sev-' + s;
    const levelName = id => { const L = root.BGAI && root.BGAI.LEVELS; const f = L && L.find(l => l.id === id); return f ? f.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : '—'); };
    function getAI(opts) { try { return wrapAI(opts && opts.ai); } catch (e) { return null; } }

    // ---------------------------------------------------------------- miniBoard
    /** Static SVG diagram, human (player 0) at the bottom, home board bottom-right.
     *  opts: { arrows:[{moves,color,player}], size (px width), dice:[a,b], dicePlayer, cube:{value,owner}, labels (default true) } */
    function miniBoard(pos, opts) {
      const o = opts || {}, PW = 24, BARW = 22, TRAY = 24, M = 6, LAB = o.labels === false ? 4 : 13, BH = 212;
      const W = M * 2 + 12 * PW + BARW + TRAY + 4, H = LAB * 2 + BH, top = LAB, bot = LAB + BH, mid = LAB + BH / 2, R = 10, STEP = 20.2;
      const id = 'bgcm' + (++uid);
      const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'bgc-board', role: 'img', 'aria-label': 'Board diagram' });
      if (o.size) { svg.setAttribute('width', o.size); svg.style.maxWidth = '100%'; }
      const colX = c => M + c * PW + (c >= 6 ? BARW : 0) + PW / 2;
      const isTop = i => i >= 12, colOf = i => (i >= 12 ? i - 12 : 11 - i);
      const slot = (i, k) => ({ x: colX(colOf(i)), y: isTop(i) ? top + R + 1 + Math.min(k, 4) * STEP : bot - R - 1 - Math.min(k, 4) * STEP });
      const barX = M + 6 * PW + BARW / 2, trayX = M + 12 * PW + BARW + 4 + TRAY / 2;
      const barPos = (p, k) => ({ x: barX, y: p === 0 ? mid - 18 - Math.min(k, 3) * 12 : mid + 18 + Math.min(k, 3) * 12 });
      const offPos = p => ({ x: trayX, y: p === 0 ? bot - 26 : top + 26 });
      const defs = sv('defs');
      defs.appendChild(sv('radialGradient', { id: id + 'i', cx: '35%', cy: '30%', r: '75%' }, [sv('stop', { offset: '0', 'stop-color': '#fffaf0' }), sv('stop', { offset: '.55', 'stop-color': 'var(--ivory,#f3ead7)' }), sv('stop', { offset: '1', 'stop-color': '#b9a886' })]));
      defs.appendChild(sv('radialGradient', { id: id + 'o', cx: '35%', cy: '30%', r: '75%' }, [sv('stop', { offset: '0', 'stop-color': '#c9534d' }), sv('stop', { offset: '.55', 'stop-color': 'var(--oxblood,#8d2b2b)' }), sv('stop', { offset: '1', 'stop-color': '#4c1010' })]));
      svg.appendChild(defs);
      svg.appendChild(sv('rect', { x: 1, y: top - 3, width: W - 2, height: BH + 6, rx: 9, fill: '#2a1c12', stroke: 'var(--gold,#e3b866)', 'stroke-opacity': '.55', 'stroke-width': 1 }));
      svg.appendChild(sv('rect', { x: M, y: top, width: 6 * PW, height: BH, fill: 'var(--felt,#0f3d3e)' }));
      svg.appendChild(sv('rect', { x: M + 6 * PW + BARW, y: top, width: 6 * PW, height: BH, fill: 'var(--felt,#0f3d3e)' }));
      svg.appendChild(sv('rect', { x: trayX - TRAY / 2, y: top, width: TRAY, height: BH, rx: 3, fill: 'var(--felt2,#0b2f33)' }));
      for (let i = 0; i < 24; i++) {
        const x = colX(colOf(i)), t = isTop(i), y0 = t ? top : bot, y1 = t ? top + 88 : bot - 88;
        svg.appendChild(sv('path', { d: 'M' + (x - PW / 2 + 1) + ' ' + y0 + 'L' + x + ' ' + y1 + 'L' + (x + PW / 2 - 1) + ' ' + y0 + 'Z', fill: i % 2 ? 'var(--pointA,#c9a45c)' : 'var(--pointB,#7a2e2e)', opacity: '.78' }));
        if (o.labels !== false) svg.appendChild(sv('text', { x, y: t ? top - 5 : bot + 11, class: 'bgc-bl', 'text-anchor': 'middle', text: i + 1 }));
      }
      const checker = (p, c) => svg.appendChild(sv('circle', { cx: c.x, cy: c.y, r: R, fill: 'url(#' + id + (p === 0 ? 'i' : 'o') + ')', stroke: p === 0 ? '#8a7a5c' : '#3d0d0d', 'stroke-width': 1 }));
      const num = (p, c, n) => svg.appendChild(sv('text', { x: c.x, y: c.y + 3.6, class: 'bgc-bn', 'text-anchor': 'middle', fill: p === 0 ? '#3a2f1c' : '#fbeaea', text: n }));
      for (let i = 0; i < 24; i++) {
        const v = pos.pts[i]; if (!v) continue;
        const p = v > 0 ? 0 : 1, n = Math.abs(v);
        for (let k = 0; k < Math.min(n, 5); k++) checker(p, slot(i, k));
        if (n > 5) num(p, slot(i, 4), n);
      }
      for (let p = 0; p < 2; p++) {
        for (let k = 0; k < Math.min(pos.bar[p], 4); k++) checker(p, barPos(p, k));
        if (pos.bar[p] > 4) num(p, barPos(p, 3), pos.bar[p]);
        if (pos.off[p]) {
          const c = offPos(p), n = pos.off[p];
          for (let k = 0; k < n; k++) svg.appendChild(sv('rect', { x: c.x - 8, y: p === 0 ? bot - 6 - k * 5.4 : top + 2 + k * 5.4, width: 16, height: 4, rx: 1.5, fill: p === 0 ? 'var(--ivory,#f3ead7)' : 'var(--oxblood,#8d2b2b)', stroke: 'rgba(0,0,0,.35)', 'stroke-width': .5 }));
        }
      }
      if (o.cube && o.cube.value) {
        const y = o.cube.owner === 0 ? bot - 100 : o.cube.owner === 1 ? top + 84 : mid - 8;
        svg.appendChild(sv('rect', { x: barX - 8, y, width: 16, height: 16, rx: 3, fill: '#f6f1e4', stroke: '#9b8a66' }));
        svg.appendChild(sv('text', { x: barX, y: y + 11.5, class: 'bgc-bn', 'text-anchor': 'middle', fill: '#2a2216', text: o.cube.value === 1 ? 64 : o.cube.value }));
      }
      if (o.dice) {
        const p = o.dicePlayer || 0, cx = p === 0 ? M + 6 * PW + BARW + 3 * PW : M + 3 * PW;
        o.dice.forEach((d, k) => {
          const x = cx - 23 + k * 25, y = mid - 10.5;
          svg.appendChild(sv('rect', { x, y, width: 21, height: 21, rx: 4.5, fill: p === 0 ? '#f6f1e4' : '#8d2b2b', stroke: 'rgba(0,0,0,.45)' }));
          const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[d] || [];
          P.forEach(q => svg.appendChild(sv('circle', { cx: x + 10.5 + q[0] * 5.6, cy: y + 10.5 + q[1] * 5.6, r: 1.9, fill: p === 0 ? '#22303f' : '#fbeaea' })));
        });
      }
      // arrows
      (o.arrows || []).forEach((set, si) => {
        if (!set || !set.moves || !set.moves.length) return;
        const p = set.player || 0, color = set.color || COL.pick, mk = id + 'a' + si, used = {}, added = {};
        defs.appendChild(sv('marker', { id: mk, markerUnits: 'userSpaceOnUse', markerWidth: 11, markerHeight: 11, refX: 8, refY: 5.5, orient: 'auto' }, sv('path', { d: 'M0 0L11 5.5L0 11L3 5.5Z', fill: color })));
        const g = sv('g', { class: 'bgc-arrows' });
        chains(set.moves).forEach(c => {
          let a, b;
          if (c.from === BG.BAR) a = barPos(p, 0);
          else { const k = BG.count(pos, p, c.from) - 1 - (used[c.from] || 0); used[c.from] = (used[c.from] || 0) + 1; a = slot(c.from, Math.max(0, k)); }
          if (c.to === BG.OFF) b = offPos(p);
          else { const base = BG.count(pos, p, c.to) + (added[c.to] || 0); added[c.to] = (added[c.to] || 0) + 1; b = slot(c.to, base); }
          const dx = b.x - a.x, dy = b.y - a.y, len = Math.sqrt(dx * dx + dy * dy) || 1, bend = Math.min(26, len * 0.16) * (si % 2 ? 1 : -1);
          const ex = b.x - dx / len * 5, ey = b.y - dy / len * 5;
          const cx = (a.x + ex) / 2 - dy / len * bend, cy = (a.y + ey) / 2 + dx / len * bend;
          const d = 'M' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) + 'Q' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1);
          g.appendChild(sv('path', { d, fill: 'none', stroke: 'rgba(5,12,20,.75)', 'stroke-width': 5.6, 'stroke-linecap': 'round' }));
          g.appendChild(sv('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.8, 'stroke-linecap': 'round', 'marker-end': 'url(#' + mk + ')' }));
          g.appendChild(sv('circle', { cx: a.x, cy: a.y, r: 3.4, fill: color, stroke: 'rgba(5,12,20,.75)', 'stroke-width': 1 }));
          if (c.hit && c.to !== BG.OFF) g.appendChild(sv('circle', { cx: b.x, cy: b.y, r: R + 2.5, fill: 'none', stroke: color, 'stroke-width': 1.6, 'stroke-dasharray': '3 2.5' }));
        });
        svg.appendChild(g);
      });
      return svg;
    }

    // ---------------------------------------------------------------- overlay shell
    function close() {
      token++;
      if (overlay) { overlay.remove(); overlay = null; }
      if (keyHandler) { document.removeEventListener('keydown', keyHandler, true); keyHandler = null; }
      document.documentElement.classList.remove('bgc-open');
    }
    function shell(title, sub) {
      close();
      const body = el('div', { class: 'bgc-body' });
      const tabs = el('nav', { class: 'bgc-tabs', role: 'tablist' });
      const subEl = el('div', { class: 'bgc-sub', text: sub || '' });
      const closeBtn = el('button', { class: 'bgc-x', 'aria-label': 'Close', onclick: close }, sv('svg', { viewBox: '0 0 24 24', width: 18, height: 18 }, sv('path', { d: 'M6 6l12 12M18 6L6 18', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' })));
      const panel = el('div', { class: 'bgc-panel' }, [el('header', { class: 'bgc-head' }, [el('div', { class: 'bgc-titles' }, [el('h2', { class: 'bgc-title', text: title }), subEl]), closeBtn]), tabs, body]);
      overlay = el('div', { class: 'bgc-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, panel);
      overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
      document.body.appendChild(overlay);
      document.documentElement.classList.add('bgc-open');
      const sh = { body, tabs, subEl, panel, onKey: null, my: token };
      keyHandler = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if (sh.onKey) sh.onKey(e); };
      document.addEventListener('keydown', keyHandler, true);
      closeBtn.focus();
      return sh;
    }
    function setTabs(sh, defs, active) {
      sh.tabs.textContent = '';
      const show = id => {
        sh.active = id;
        Array.from(sh.tabs.children).forEach(b => { const on = b.dataset.id === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
        sh.body.textContent = ''; sh.onKey = null; sh.body.scrollTop = 0;
        const d = defs.find(x => x.id === id); if (d) d.render(sh.body);
      };
      defs.forEach(d => { const b = el('button', { class: 'bgc-tab', role: 'tab', 'data-id': d.id, onclick: () => show(d.id) }, [d.label, d.badge != null ? el('span', { class: 'bgc-badge', text: d.badge }) : null]); sh.tabs.appendChild(b); });
      sh.show = show; show(active || defs[0].id);
    }
    function copyText(text, btn) {
      const done = ok => { if (!btn) return; const old = btn.textContent; btn.textContent = ok ? 'Copied' : 'Copy failed'; setTimeout(() => { btn.textContent = old; }, 1600); };
      const fallback = () => { try { const ta = el('textarea', { style: 'position:fixed;opacity:0;top:0;left:0' }); ta.value = text; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); done(ok); } catch (e) { done(false); } };
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), fallback); else fallback(); } catch (e) { fallback(); }
    }
    const card = (cls, kids) => el('section', { class: 'bgc-card ' + (cls || '') }, kids);
    const h3 = t => el('h3', { class: 'bgc-h3', text: t });
    function bars(items, fmt) {
      const max = Math.max.apply(null, items.map(i => i.value).concat([1e-9]));
      return el('div', { class: 'bgc-bars' }, items.map(i => el('div', { class: 'bgc-bar-row' }, [
        el('div', { class: 'bgc-bar-top' }, [el('span', { class: 'bgc-bar-name', text: i.name }), el('span', { class: 'bgc-bar-val', text: fmt(i) })]),
        el('div', { class: 'bgc-bar-track' }, el('div', { class: 'bgc-bar-fill', style: 'width:' + Math.max(3, i.value / max * 100).toFixed(1) + '%' })),
        i.note ? el('div', { class: 'bgc-bar-note', text: i.note }) : null, i.action || null])));
    }
    function bandTable(pr) {
      let lo = 0;
      return el('table', { class: 'bgc-table bgc-bands' }, [el('tbody', null, PR_BANDS.map(b => {
        const on = pr != null && pr >= lo && pr < b.max, range = b.max === Infinity ? lo + '+' : lo + ' – ' + b.max; lo = b.max;
        return el('tr', { class: on ? 'on' : '' }, [el('td', { text: range }), el('td', { text: b.label }), el('td', { text: on ? '← you, this game' : '' })]);
      }))]);
    }
    function startDrill(drill, opts, extra) {
      const o = opts || {};
      if (o.onDrill) { close(); o.onDrill(drill, extra); }
      else openFlashcards({ drills: extra && extra.queue ? extra.queue : [drill], ai: o.ai, onDrill: o.onDrill });
    }

    // ---------------------------------------------------------------- candidate table + mistake card
    function candTable(d, onPick) {
      const hasPct = d.candidates.some(c => c.pWin != null);
      const rows = d.candidates.map(c => {
        const tr = el('tr', { class: (c.best ? 'best ' : '') + (c.played ? 'you' : ''), tabindex: 0, onclick: () => pick(c, tr), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(c, tr); } } }, [
          el('td', { class: 'r', text: c.rank }),
          el('td', { class: 'mv' }, [c.notation, c.best ? el('span', { class: 'bgc-tag best', text: c.book ? 'book' : 'best' }) : (c.book ? el('span', { class: 'bgc-tag', text: 'book' }) : null), c.played ? el('span', { class: 'bgc-tag you', text: 'you' }) : null]),
          el('td', { class: 'n', text: eq(c.equity) }), el('td', { class: 'n dim', text: c.diff > -0.0005 ? '—' : '−' + Math.abs(c.diff).toFixed(3) }),
          hasPct ? el('td', { class: 'n dim', text: c.pWin != null ? pct(c.pWin) : '' }) : null, hasPct ? el('td', { class: 'n dim', text: c.pGammonWin != null ? pct(c.pGammonWin) : '' }) : null]);
        return tr;
      });
      function pick(c, tr) { const was = tr.classList.contains('sel'); rows.forEach(r => r.classList.remove('sel')); if (!was) tr.classList.add('sel'); onPick(was ? null : c); }
      return el('div', { class: 'bgc-tablewrap' }, el('table', { class: 'bgc-table bgc-cands' }, [
        el('thead', null, el('tr', null, [el('th', { text: '#' }), el('th', { text: 'Play' }), el('th', { class: 'n', text: 'Equity' }), el('th', { class: 'n', text: 'Diff' }), hasPct ? el('th', { class: 'n', text: 'Win' }) : null, hasPct ? el('th', { class: 'n', text: 'Gammon' }) : null])),
        el('tbody', null, rows)]));
    }
    function boardFor(d, mode, preview) {
      const arrows = [];
      if (d.kind === 'move') {
        if (preview) arrows.push({ moves: preview.moves, color: COL.pick });
        else { if (mode !== 'best') arrows.push({ moves: d.played.moves, color: COL.you }); if (mode !== 'you') arrows.push({ moves: d.best.moves, color: COL.best }); }
      }
      return miniBoard(d.posBefore, { arrows, dice: d.kind === 'move' ? d.dice : null, cube: { value: d.cube || 1, owner: d.cubeOwner } });
    }
    function mistakeCard(d, ctx) {
      const boardBox = el('div', { class: 'bgc-boardbox' });
      let mode = 'both', preview = null;
      const legend = el('div', { class: 'bgc-legend' });
      const draw = () => {
        boardBox.textContent = ''; boardBox.appendChild(boardFor(d, mode, preview));
        legend.textContent = '';
        if (d.kind !== 'move') return;
        if (preview) add(legend, [el('span', { class: 'bgc-key pick', text: 'Previewing ' + preview.notation }), el('button', { class: 'bgc-link', text: 'back to comparison', onclick: () => { preview = null; card.querySelectorAll('tr.sel').forEach(r => r.classList.remove('sel')); draw(); } })]);
        else [['both', 'Both'], ['you', 'Yours'], ['best', 'Best']].forEach(m => legend.appendChild(el('button', { class: 'bgc-seg' + (mode === m[0] ? ' on' : '') + ' ' + m[0], text: m[1], onclick: () => { mode = m[0]; draw(); } })));
      };
      const meta = 'Turn ' + d.n + (d.kind === 'move' ? ' · rolled ' + d.dice[0] + '-' + d.dice[1] : ' · cube decision') + ' · ' + (PHASES[d.phase] || PHASES.middle).name;
      const info = el('div', { class: 'bgc-info' });
      if (d.kind === 'move') {
        add(info, [el('div', { class: 'bgc-vs' }, [
          el('div', { class: 'you' }, [el('small', { text: 'You played' }), el('b', { text: d.played.notation }), el('span', { text: eq(d.played.equity) })]),
          el('div', { class: 'best' }, [el('small', { text: d.book ? 'Book play' : 'Engine\'s best' }), el('b', { text: d.best.notation }), el('span', { text: eq(d.best.equity) })])]),
        el('p', { class: 'bgc-explain', text: d.explanation }),
        d.tip ? el('div', { class: 'bgc-tip' }, [el('b', { text: 'Remember' }), el('span', { text: d.tip })]) : null,
        el('details', { class: 'bgc-details', open: ctx.openTables ? true : null }, [el('summary', { text: 'All candidate plays (tap a row to preview)' }), candTable(d, c => { preview = c; draw(); })])]);
      } else {
        const a = d.analysis;
        add(info, [el('div', { class: 'bgc-vs' }, [
          el('div', { class: 'you' }, [el('small', { text: 'You chose' }), el('b', { text: d.action.replace('-', ' ') })]),
          el('div', { class: 'best' }, [el('small', { text: 'Engine says' }), el('b', { text: d.best.replace('-', ' ') })])]),
        el('p', { class: 'bgc-explain', text: d.explanation }),
        d.tip ? el('div', { class: 'bgc-tip' }, [el('b', { text: 'Remember' }), el('span', { text: d.tip })]) : null,
        el('div', { class: 'bgc-tablewrap' }, el('table', { class: 'bgc-table' }, [el('thead', null, el('tr', null, ['No double', 'Double / take', 'Double / pass', 'Roller wins', 'Gammons'].map(t => el('th', { class: 'n', text: t })))),
          el('tbody', null, el('tr', null, [eq(a.noDouble), eq(a.doubleTake), eq(a.doublePass), pct(a.pWin), pct(a.pGammonWin)].map(t => el('td', { class: 'n', text: t }))))]))]);
      }
      const drillBtn = d.kind === 'move' || d.kind === 'cube' ? el('button', { class: 'bgc-btn primary', text: 'Drill this', onclick: () => ctx.drill(d) }) : null;
      const actions = el('div', { class: 'bgc-actions' }, [
        drillBtn,
        ctx.replay ? el('button', { class: 'bgc-btn', text: 'See in replay', onclick: () => ctx.replay(d.i) }) : null,
        el('button', { class: 'bgc-idbtn', title: 'GNU Backgammon position ID — tap to copy', onclick: e => copyText(d.gnuId, e.currentTarget) }, 'GNU ID ' + d.gnuId)]);
      const pill = el('span', { class: 'bgc-pill' }), lossEl = el('span', { class: 'bgc-loss' }), strip = el('div', { class: 'bgc-ro' });
      const drawStrip = () => {
        const V = ctx.V || {}, cur = V.cur && V.cur.decision === d ? V.cur : null, r = d.rollout, unc = isUnconfirmed(d);
        card.className = 'bgc-card bgc-mistake ' + sevClass(unc ? 'ok' : d.severity) + (unc ? ' bgc-unconfirmed' : '');
        pill.className = 'bgc-pill ' + sevClass(unc ? 'ok' : d.severity);
        pill.textContent = unc ? 'Not an error' : d.severity === 'ok' ? 'Minor' : SEVERITY.label[d.severity];
        lossEl.textContent = '';
        if (drillBtn) drillBtn.hidden = unc;
        add(lossEl, unc ? [el('s', { text: '−' + d.engineLoss.toFixed(3), title: 'The engine\'s first estimate' }), ' not counted'] :
          d.engineLoss != null && Math.abs(d.engineLoss - d.loss) > 0.0005 ? [el('s', { text: '−' + d.engineLoss.toFixed(3), title: 'The engine\'s first estimate' }), ' −' + d.loss.toFixed(3)] : '−' + d.loss.toFixed(3));
        strip.textContent = ''; strip.className = 'bgc-ro' + (cur ? ' running' : r ? ' v-' + r.verdict : '');
        if (cur) {
          add(strip, [el('div', { class: 'bgc-ro-line' }, [el('span', { class: 'bgc-ro-badge run', text: 'Verifying by rollout…' }), el('span', { class: 'bgc-ro-n', text: plural(cur.trials || 0, 'trial') })]),
            el('div', { class: 'bgc-progress', role: 'progressbar' }, el('div', { class: 'bgc-progress-fill', style: 'width:' + ((cur.fraction || 0) * 100).toFixed(0) + '%' }))]);
        } else if (r) {
          add(strip, [el('div', { class: 'bgc-ro-line' }, [el('span', { class: 'bgc-ro-badge v-' + r.verdict, text: VERDICT_LABEL[r.verdict] || 'Rolled out' }),
            r.kind === 'move' && isFinite(r.se) ? el('span', { class: 'bgc-ro-n', text: (r.loss >= 0 ? '−' : '+') + pm(r.loss, r.se) + ' · ' + r.trials + ' trials' }) : el('span', { class: 'bgc-ro-n', text: r.trials + ' trials' }),
            ctx.rollLonger && !V.running ? el('button', { class: 'bgc-btn small bgc-ro-more', text: 'Roll out longer', title: 'Runs about ten more seconds of rollout for this position', onclick: () => ctx.rollLonger(d) }) : null]),
            el('p', { class: 'bgc-ro-text', text: r.text })]);
        } else if (V.queue && V.queue.indexOf(d) >= 0) {
          add(strip, el('div', { class: 'bgc-ro-line' }, [el('span', { class: 'bgc-ro-badge', text: 'Queued for a rollout check' })]));
        } else if (ctx.rollLonger && !V.running && !d.book && !d.forced) {
          add(strip, el('div', { class: 'bgc-ro-line' }, [el('span', { class: 'bgc-ro-n', text: 'Engine verdict, not yet checked by rollout.' }), el('button', { class: 'bgc-btn small bgc-ro-more', text: 'Verify by rollout', onclick: () => ctx.rollLonger(d) })]));
        }
      };
      const card = el('article', { class: 'bgc-card bgc-mistake ' + sevClass(d.severity) }, [
        el('header', { class: 'bgc-mhead' }, [pill, el('span', { class: 'bgc-meta', text: meta }), lossEl]),
        el('h4', { class: 'bgc-headline', text: (d.engineHeadline || d.headline).replace(/^[A-Za-z]+ — /, '').replace(/^./, c => c.toUpperCase()) }),
        el('div', { class: 'bgc-mgrid' }, [el('div', { class: 'bgc-boardcol' }, [boardBox, legend]), info]),
        strip,
        (d.themes || []).length ? el('div', { class: 'bgc-chips' }, d.themes.map(t => el('span', { class: 'bgc-chip', text: (THEMES[t] || {}).name || t }))) : null,
        actions]);
      draw(); drawStrip();
      if (ctx.watch) ctx.watch(drawStrip);
      return card;
    }

    // ---------------------------------------------------------------- charts
    function winChart(report, onPick) {
      const tl = report.timeline, W = 640, H = 180, L = 30, Rr = 8, T = 10, B = 30, n = tl.length;
      const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'bgc-chart', role: 'img', 'aria-label': 'Your winning chances through the game' });
      if (!n) return svg;
      const x = k => L + (W - L - Rr) * (n === 1 ? 0.5 : k / (n - 1)), y = p => T + (H - T - B) * (1 - p);
      [0, 0.25, 0.5, 0.75, 1].forEach(p => { svg.appendChild(sv('line', { x1: L, x2: W - Rr, y1: y(p), y2: y(p), class: p === 0.5 ? 'bgc-ax mid' : 'bgc-ax' })); svg.appendChild(sv('text', { x: L - 5, y: y(p) + 3.5, class: 'bgc-axl', 'text-anchor': 'end', text: Math.round(p * 100) })); });
      const pts = tl.map((t, k) => x(k).toFixed(1) + ' ' + y(t.pWin).toFixed(1));
      svg.appendChild(sv('path', { d: 'M' + x(0) + ' ' + y(0.5) + 'L' + pts.join('L') + 'L' + x(n - 1) + ' ' + y(0.5) + 'Z', class: 'bgc-area' }));
      svg.appendChild(sv('path', { d: 'M' + pts.join('L'), class: 'bgc-line' }));
      svg.appendChild(sv('text', { x: W - Rr, y: H - 5, class: 'bgc-axl', 'text-anchor': 'end', text: 'turn ' + tl[n - 1].n }));
      svg.appendChild(sv('text', { x: L, y: H - 5, class: 'bgc-axl', text: 'your win %' }));
      report.mistakes.filter(m => m.severity !== 'inaccuracy').forEach(m => {
        const k = tl.findIndex(t => t.i === m.i); if (k < 0) return;
        const c = sv('circle', { cx: x(k), cy: y(tl[k].pWin), r: m.severity === 'blunder' ? 5.5 : 4.5, class: 'bgc-dot ' + sevClass(m.severity), tabindex: 0, role: 'button', 'aria-label': SEVERITY.label[m.severity] + ' at turn ' + m.n }, sv('title', { text: 'Turn ' + m.n + ': ' + m.headline }));
        c.addEventListener('click', () => onPick(m.i)); svg.appendChild(c);
      });
      return svg;
    }
    function trendChart(trend) {
      const W = 640, H = 200, L = 30, Rr = 10, T = 10, B = 32, n = trend.length;
      const svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'bgc-chart', role: 'img', 'aria-label': 'Estimated PR by game' });
      const max = Math.max(20, Math.ceil(Math.max.apply(null, trend.map(t => t.pr)) / 5) * 5);
      const x = k => L + (W - L - Rr) * (n === 1 ? 0.5 : k / (n - 1)), y = v => T + (H - T - B) * (Math.min(v, max) / max);   // lower PR (better) at the top
      for (let v = 0; v <= max; v += max > 40 ? 10 : 5) { svg.appendChild(sv('line', { x1: L, x2: W - Rr, y1: y(v), y2: y(v), class: 'bgc-ax' })); svg.appendChild(sv('text', { x: L - 5, y: y(v) + 3.5, class: 'bgc-axl', 'text-anchor': 'end', text: v })); }
      if (n > 1) svg.appendChild(sv('path', { d: 'M' + trend.map((t, k) => x(k).toFixed(1) + ' ' + y(t.avg).toFixed(1)).join('L'), class: 'bgc-line' }));
      trend.forEach((t, k) => svg.appendChild(sv('circle', { cx: x(k), cy: y(t.pr), r: 3.6, class: 'bgc-tdot ' + (t.won ? 'won' : 'lost') }, sv('title', { text: fmtDate(t.date) + ' — PR ' + t.pr.toFixed(1) + (t.won ? ' (won)' : ' (lost)') }))));
      svg.appendChild(sv('text', { x: L, y: H - 5, class: 'bgc-axl', text: 'estimated PR per game (lower is better, top = best) · line = 5-game average' }));
      return svg;
    }

    // ---------------------------------------------------------------- review
    function openReview(record, report, opts) {
      const o = opts || {};
      const r = record.result;
      const sub = (r ? (r.winner === 0 ? 'Won ' : 'Lost ') + plural(r.points, 'point') : 'Unfinished') + ' · ' + levelName(record.level) + (record.endedAt ? ' · ' + fmtDate(record.endedAt) : '');
      const sh = shell('Game review', sub), my = token;
      if (!report) { try { const g = api.store.getGame(record.id); if (g && g.report && g.report.version === VERSION) report = g.report; } catch (e) { /* ignore */ } }
      if (report) return renderReview(sh, record, report, o);
      const ai = getAI(o);
      const fill = el('div', { class: 'bgc-progress-fill' }), label = el('div', { class: 'bgc-progress-label', text: 'Starting analysis…' });
      add(sh.body, el('div', { class: 'bgc-loading' }, [el('div', { class: 'bgc-loading-title', text: 'Going through your game move by move' }), el('div', { class: 'bgc-progress', role: 'progressbar' }, fill), label]));
      if (!ai) { label.textContent = 'The analysis engine is not available.'; return; }
      analyzeGame(record, ai, (f, txt) => { if (my !== token) return; fill.style.width = (f * 100).toFixed(1) + '%'; if (txt) label.textContent = txt; }, o.analyze)
        .then(rep => { try { if (api.store.hasGame(record.id)) api.store.saveGame(record, rep); } catch (e) { /* ignore */ } if (o.onReport) { try { o.onReport(rep); } catch (e) { /* ignore */ } } if (my === token) renderReview(sh, record, rep, o); })
        .catch(e => { if (my === token) { label.textContent = 'Analysis failed: ' + (e && e.message ? e.message : e); } });
    }
    function renderReview(sh, record, report, o) {
      const my = token, ai = getAI(o), canRoll = !!(ai && ai.rolloutBatch);
      const drill = d => {
        let dr = null;
        try { api.store.addDrills({ id: report.id, mistakes: [d] }, { minLoss: 0 }); dr = api.store.getDrill(drillId(report, d)); } catch (e) { /* ignore */ }
        startDrill(dr || drillFrom(report, d, Date.now()), o);
      };
      // ---- rollout verification state (runs in the background, never blocks the tabs) ----
      const V = { running: false, cur: null, queue: [], watchers: [], auto: true, canRoll };
      try { V.auto = o.verify !== false && api.store.getSettings().autoVerify !== false; } catch (e) { V.auto = o.verify !== false; }
      const notify = () => { V.watchers.forEach(f => { try { f(); } catch (e) { /* ignore */ } }); };
      const persist = () => { try { if (api.store.hasGame(record.id)) api.store.saveGame(record, report); } catch (e) { /* ignore */ } if (o.onReport) { try { o.onReport(report); } catch (e) { /* ignore */ } } };
      const settle = () => {
        V.running = false; V.cur = null; V.queue = [];
        const badge = sh.tabs.querySelector('[data-id="mistakes"] .bgc-badge'); if (badge) badge.textContent = report.mistakes.length;
        if (sh.active === 'summary') { const top = sh.body.scrollTop; sh.show('summary'); sh.body.scrollTop = top; } else notify();
      };
      const startVerify = () => {
        if (!canRoll || V.running || my !== token) return;
        V.queue = verifyTargets(report, o.verifyMax);
        if (!V.queue.length) return;
        V.running = true; notify();
        verifyReport(record, report, ai, { max: o.verifyMax, perDecisionMs: o.verifyMs, isCancelled: () => my !== token || !V.auto,
          onProgress: e => {
            if (my !== token) return;
            if (e.phase === 'start' || e.phase === 'progress') V.cur = { decision: e.decision, trials: e.trials, fraction: e.fraction };
            if (e.phase === 'result') { V.cur = null; V.queue = V.queue.filter(d => d !== e.decision); }
            notify();
          } })
          .then(() => { if (report.verified && report.verified.done) persist(); if (my === token) settle(); })
          .catch(() => { if (my === token) settle(); });
      };
      const rollLonger = d => {
        if (!canRoll || V.running || my !== token) return;
        V.running = true; V.cur = { decision: d, trials: d.rollout ? d.rollout.trials : 0, fraction: 0 }; notify();
        const vo = { record, extend: !!d.rollout, budgetMs: o.longerMs || 10000, isCancelled: () => my !== token,
          onProgress: p => { if (my !== token) return; V.cur = { decision: d, trials: p.trials, fraction: p.fraction }; notify(); } };
        (d.kind === 'cube' ? verifyCube(d, ai, vo) : verifyMove(d, ai, vo))
          .then(res => { if (res) { applyRollout(d, res); recomputeReport(record, report); persist(); } if (my === token) settle(); })
          .catch(() => { if (my === token) settle(); });
      };
      let replayAt = 0;
      const goReplay = i => { replayAt = i; sh.show('replay'); };
      const ctx = { drill, replay: goReplay, V, rollLonger: canRoll ? rollLonger : null, watch: f => V.watchers.push(f) };
      const rolloutNote = 'A rollout plays both positions out a few hundred times with the same dice and averages the results; ± is the 95% margin. It double-checks the engine before you learn from a position.';
      setTabs(sh, [
        { id: 'summary', label: 'Summary', render: b => { V.watchers = []; renderSummary(b, record, report, o, sh, goReplay, ctx); } },
        { id: 'mistakes', label: 'Mistakes', badge: report.mistakes.length, render: b => {
          V.watchers = [];
          const unc = unconfirmedOf(report);
          if (!report.mistakes.length && !unc.length) return add(b, el('div', { class: 'bgc-empty' }, [el('b', { text: 'Nothing to fix here.' }), el('span', { text: ' Every unforced decision was within 0.02 of the engine\'s choice.' })]));
          add(b, el('p', { class: 'bgc-lead', text: 'Worst first. Red arrows are your play, green the engine\'s best. Equity is in points per game at the current cube.' }));
          if (canRoll) add(b, el('div', { class: 'bgc-ro-note' }, [el('span', { text: rolloutNote }),
            el('label', { class: 'bgc-check' }, [el('input', { type: 'checkbox', checked: V.auto ? true : null, onchange: e => { V.auto = e.target.checked; try { api.store.setSettings({ autoVerify: V.auto }); } catch (err) { /* ignore */ } if (V.auto) startVerify(); } }), 'Check mistakes and blunders by rollout automatically'])]));
          if (!report.mistakes.length) add(b, el('div', { class: 'bgc-empty small', text: 'No confirmed errors — everything the engine flagged is listed below as not confirmed.' }));
          report.mistakes.forEach(m => b.appendChild(mistakeCard(m, ctx)));
          if (unc.length) {
            add(b, el('h3', { class: 'bgc-h3 bgc-unc-head', text: 'Flagged by the engine, not upheld by rollout (' + unc.length + ')' }));
            add(b, el('p', { class: 'bgc-lead', text: 'These are not counted as errors and will not be drilled. Close decisions like these are where engines disagree.' }));
            unc.forEach(m => b.appendChild(mistakeCard(m, ctx)));
          }
        } },
        { id: 'replay', label: 'Replay', render: b => { V.watchers = []; renderReplay(b, record, report, sh, replayAt, ctx); } },
      ], 'summary');
      if (V.auto) setTimeout(startVerify, 350);
    }
    function renderSummary(b, record, report, o, sh, goReplay, ctx) {
      const c = report.counts, V = (ctx && ctx.V) || {}, vline = el('div', { class: 'bgc-vline' });
      const drawV = () => {
        const v = report.verified, pending = V.running ? (V.queue || []).length : 0;
        vline.textContent = ''; vline.className = 'bgc-vline' + (V.running ? ' running' : '');
        if (V.running) add(vline, [el('span', { class: 'bgc-spin' }), 'Checking flagged plays by rollout… ' + (v ? v.done : 0) + ' of ' + ((v ? v.done : 0) + pending) + ' done' + (V.cur && V.cur.trials ? ' (' + V.cur.trials + ' trials on the current one)' : '')]);
        else if (v && v.judged) add(vline, [el('b', { text: v.confirmed + ' of ' + v.judged }), ' flagged ' + (v.judged === 1 ? 'play' : 'plays') + ' confirmed by rollout' + (v.unconfirmed ? ' · ' + v.unconfirmed + ' not upheld and not counted' : '') +
          (report.engine && report.engine.pr != null && report.pr != null && Math.abs(report.engine.pr - report.pr) >= 0.05 ? ' · engine\'s first estimate: PR ' + report.engine.pr.toFixed(1) : '')]);
        else if (V.canRoll && verifyTargets(report).length) add(vline, 'Flagged plays have not been checked by rollout yet.');
      };
      drawV(); if (ctx && ctx.watch) ctx.watch(drawV);
      add(b, card('bgc-hero', [
        el('div', { class: 'bgc-score' }, [el('div', { class: 'bgc-pr', text: report.pr == null ? '—' : report.pr.toFixed(1) }), el('div', { class: 'bgc-pr-cap', text: report.verified && report.verified.changed ? 'estimated PR, rollout-adjusted' : 'estimated PR' })]),
        el('div', { class: 'bgc-hero-main' }, [
          el('div', { class: 'bgc-rating', text: report.rating }),
          el('div', { class: 'bgc-counts' }, [['blunder', c.blunders, 'blunder'], ['mistake', c.mistakes, 'mistake'], ['inaccuracy', c.inaccuracies, 'inaccuracy']].map(x => el('span', { class: 'bgc-pill ' + sevClass(x[0]), text: x[1] + ' ' + (x[1] === 1 ? x[2] : x[2] === 'inaccuracy' ? 'inaccuracies' : x[2] + 's') }))),
          el('div', { class: 'bgc-hero-sub', text: plural(c.unforced, 'unforced decision') + (report.errorRate != null ? ' · error rate ' + report.errorRate.toFixed(1) + ' mp' : '') + (report.evaluator === 'stub heuristic' ? ' · stub evaluator' : '') })])]));
      add(b, vline);
      add(b, el('p', { class: 'bgc-summary', text: report.summaryText }));
      if (report.focus && report.mistakes.length) {
        let queue = []; try { queue = api.store.getDrills({ theme: report.focus.theme }); } catch (e) { /* ignore */ }
        add(b, card('bgc-focus', [el('div', { class: 'bgc-eyebrow', text: 'Work on this next' }), el('h3', { class: 'bgc-focus-name', text: report.focus.name }),
          el('p', { text: report.focus.lesson }),
          el('div', { class: 'bgc-actions' }, [queue.length ? el('button', { class: 'bgc-btn primary', text: 'Drill this theme (' + queue.length + ')', onclick: () => startDrill(queue[0], o, { theme: report.focus.theme, queue }) }) : null,
            el('button', { class: 'bgc-btn', text: 'See the ' + plural(report.focus.count, 'position'), onclick: () => sh.show('mistakes') })])]));
      }
      if (report.timeline.length > 1) add(b, card('', [h3('How the game swung'), winChart(report, goReplay), el('div', { class: 'bgc-note', text: 'Your winning chances after each turn. Dots mark your mistakes and blunders — tap one to replay it.' })]));
      if (report.themes.length) add(b, card('', [h3('Where the equity went'), bars(report.themes.map(t => ({ name: t.name, value: t.loss, count: t.count, note: t.advice })), i => '−' + i.value.toFixed(2) + ' · ' + i.count + '×')]));
      if (report.phases.length) add(b, card('', [h3('By phase of the game'), bars(report.phases.map(p => ({ name: p.name, value: p.loss, d: p.decisions, count: p.count })), i => '−' + i.value.toFixed(2) + ' · ' + plural(i.count, 'error') + ' in ' + i.d)]));
      const ds = report.diceStats, row = (name, f) => el('tr', null, [el('td', { text: name }), el('td', { class: 'n', text: f(ds[0]) }), el('td', { class: 'n', text: f(ds[1]) })]);
      add(b, card('', [h3('Dice'), el('div', { class: 'bgc-tablewrap' }, el('table', { class: 'bgc-table' }, [el('thead', null, el('tr', null, [el('th'), el('th', { class: 'n', text: 'You' }), el('th', { class: 'n', text: 'Computer' })])),
        el('tbody', null, [row('Rolls', d => d.rolls), row('Doubles', d => d.doubles + (d.rolls ? ' (' + pct(d.doubles / d.rolls) + ')' : '')), row('Average pips per roll', d => d.avgPips.toFixed(2)), row('Rolls with no play', d => d.noPlay),
          report.luck ? el('tr', null, [el('td', { text: 'Luck (equity gained from dice)' }), el('td', { class: 'n', text: eq(report.luck.you) }), el('td', { class: 'n', text: eq(report.luck.opp) })]) : null])])),
        el('div', { class: 'bgc-note', text: (report.luck ? report.luck.verdict + ' ' : '') + 'Expected: 16.7% doubles and 8.17 pips per roll, a touch less in a short game because the opening roll can\'t be a double. Both sides use the same fair dice.' })]));
      add(b, card('', [el('details', { class: 'bgc-details' }, [el('summary', { text: 'What the PR number means' }),
        el('p', { class: 'bgc-note', text: 'PR (performance rating) is the average equity you gave up per unforced decision × 500 — the convention used by eXtreme Gammon. This is an estimate: the analysis engine (wildbg, 2-ply) is weaker than XG, so treat the band as a guide and watch the trend.' }), bandTable(report.pr)])]));
      add(b, el('div', { class: 'bgc-actions end' }, [el('button', { class: 'bgc-btn', text: 'Copy for Claude', title: 'Copies the transcript and your mistakes as text you can paste into Claude for deeper coaching', onclick: e => copyText(report.claudeExport, e.currentTarget) })]));
    }
    function renderReplay(b, record, report, sh, startI, ctx) {
      const turns = record.turns || [], N = turns.length;
      if (!N) return add(b, el('div', { class: 'bgc-empty', text: 'No moves recorded.' }));
      const dec = {}; report.decisions.forEach(d => { (dec[d.i] || (dec[d.i] = [])).push(d); });
      const tlAt = {}; report.timeline.forEach(t => { tlAt[t.i] = t; });
      let k = clamp(startI || 0, 0, N);
      const boardBox = el('div', { class: 'bgc-boardbox big' }), cap = el('div', { class: 'bgc-rcap' }), note = el('div', { class: 'bgc-rnote' });
      const meter = el('div', { class: 'bgc-meter-fill' }), meterLabel = el('div', { class: 'bgc-meter-label' });
      const slider = el('input', { type: 'range', min: 0, max: N, value: k, class: 'bgc-slider', 'aria-label': 'Turn', oninput: e => { k = +e.target.value; draw(); } });
      const errIdx = report.mistakes.map(m => m.i).sort((a, c) => a - c);
      const go = v => { k = clamp(v, 0, N); slider.value = k; draw(); };
      const btn = (t, title, fn) => el('button', { class: 'bgc-btn icon', title, 'aria-label': title, onclick: fn, text: t });
      function draw() {
        boardBox.textContent = ''; note.textContent = '';
        if (k >= N) {
          const last = turns[N - 1];
          boardBox.appendChild(miniBoard(last.posAfter || last.posBefore, {}));
          cap.textContent = 'Final position — ' + resultLine(record);
        } else {
          const t = turns[k], ds = dec[k] || [], mv = ds.find(d => d.kind === 'move'), cu = ds.find(d => d.kind === 'cube');
          const arrows = [];
          if (t.type === 'move') {
            if (mv && mv.counted && mv.loss >= SEVERITY.ok) { arrows.push({ moves: t.moves, color: COL.you }); arrows.push({ moves: mv.best.moves, color: COL.best }); }
            else arrows.push({ moves: t.moves, color: t.player === 0 ? COL.pick : COL.opp, player: t.player });
          }
          boardBox.appendChild(miniBoard(t.posBefore, { arrows, dice: t.type === 'move' ? t.dice : null, dicePlayer: t.player, cube: { value: t.cube || 1, owner: t.cubeOwner } }));
          cap.textContent = (k + 1) + ' / ' + N + ' · ' + turnLine(t);
          [cu, mv].forEach(d => {
            if (!d || d.forced) return;
            if (d.loss >= SEVERITY.ok && d.counted) add(note, el('div', { class: 'bgc-rerr ' + sevClass(d.severity) }, [el('span', { class: 'bgc-pill ' + sevClass(d.severity), text: SEVERITY.label[d.severity] + ' −' + d.loss.toFixed(3) }), el('p', { text: d.explanation }), d.rollout ? el('p', { class: 'bgc-ro-text', text: d.rollout.text }) : null, d.kind === 'move' ? el('button', { class: 'bgc-btn small', text: 'Drill this', onclick: () => ctx.drill(d) }) : null]));
            else add(note, el('div', { class: 'bgc-rok', text: d.headline + (d.hintUsed ? ' (hint used)' : '') + (isUnconfirmed(d) ? '. ' + d.rollout.text : '') }));
          });
        }
        const tl = tlAt[Math.min(k, N - 1)], prev = k > 0 ? tlAt[Math.min(k, N - 1) - 1] : null;
        const p = k >= N ? report.timeline[report.timeline.length - 1].pWin : tl ? tl.pWin : 0.5;
        meter.style.width = (p * 100).toFixed(1) + '%';
        const swing = tl && k < N ? p - (prev ? prev.pWin : 0.5) : 0;
        meterLabel.textContent = 'Your winning chances after this turn: ' + pct(p) + (k < N && Math.abs(swing) >= 0.005 ? ' (' + (swing > 0 ? '+' : '−') + Math.abs(swing * 100).toFixed(0) + ')' : '') + (tl && tl.luck != null && k < N ? ' · roll luck ' + eq(tl.luck) : '');
      }
      add(b, [el('div', { class: 'bgc-replay' }, [boardBox, el('div', { class: 'bgc-rside' }, [cap,
        el('div', { class: 'bgc-meter', role: 'img' }, meter), meterLabel,
        el('div', { class: 'bgc-rctl' }, [btn('⏮', 'First turn', () => go(0)), btn('◀', 'Previous turn (←)', () => go(k - 1)), btn('▶', 'Next turn (→)', () => go(k + 1)), btn('⏭', 'Final position', () => go(N)),
          errIdx.length ? el('button', { class: 'bgc-btn', text: 'Next error', onclick: () => { const nx = errIdx.find(i => i > k); go(nx != null ? nx : errIdx[0]); } }) : null]),
        slider, note])])]);
      sh.onKey = e => { if (e.key === 'ArrowLeft') { e.preventDefault(); go(k - 1); } else if (e.key === 'ArrowRight') { e.preventDefault(); go(k + 1); } };
      draw();
    }

    // ---------------------------------------------------------------- flashcards (multiple-choice drills)
    /** opts: { drills?: [...], theme?, ai, onDrill } — quick quiz on the drill deck without the main board. */
    function openFlashcards(opts) {
      const o = opts || {}, S = api.store;
      let queue = (o.drills && o.drills.length ? o.drills : S.getDrills({ theme: o.theme, dueOnly: true })).slice(0, 20);
      if (!queue.length) queue = S.getDrills({ theme: o.theme }).slice(0, 10);
      const sh = shell('Quick quiz', o.theme && THEMES[o.theme] ? THEMES[o.theme].name : 'Your own positions, multiple choice'), my = token;
      const ai = getAI(o);
      let at = 0, right = 0;
      const sameMoves = (a, c, pos) => BG.key(BG.applyMoves(pos, 0, a || [])) === BG.key(BG.applyMoves(pos, 0, c || []));
      async function choicesFor(d) {
        if (d.kind === 'cube') return cubeChoices(d).map(c => ({ notation: c.label, correct: c.value === d.best, yours: c.value === d.played, moves: null }));
        const accept = (d.accept || [d.bestMoves]).map(m => BG.key(BG.applyMoves(d.pos, 0, m)));
        let pool = [];
        if (ai) { try { pool = (await ai.rankTurns(d.pos, 0, d.dice, { deep: false, game: d.at || undefined })).map(c => ({ moves: c.moves, equity: c.equity })); } catch (e) { pool = []; } }
        if (!pool.length) pool = (d.choices && d.choices.length ? d.choices : BG.legalTurns(d.pos, 0, d.dice).map(t => ({ moves: t.moves, equity: null })));
        const keyOf = c => BG.key(BG.applyMoves(d.pos, 0, c.moves));
        const out = [{ moves: d.bestMoves, correct: true, equity: (pool.find(c => keyOf(c) === accept[0]) || {}).equity }];
        if (d.playedMoves && !accept.includes(keyOf({ moves: d.playedMoves }))) out.push({ moves: d.playedMoves, correct: false, yours: true, equity: (pool.find(c => sameMoves(c.moves, d.playedMoves, d.pos)) || {}).equity });
        for (const c of pool) { if (out.length >= 4) break; const kk = keyOf(c); if (accept.includes(kk) || out.some(x => keyOf(x) === kk)) continue; out.push({ moves: c.moves, correct: false, equity: c.equity }); }
        out.forEach(c => { c.notation = fmtMoves(0, c.moves); });
        for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
        return out;
      }
      async function show() {
        sh.body.textContent = '';
        if (at >= queue.length) {
          return add(sh.body, el('div', { class: 'bgc-empty' }, [el('b', { text: right + ' of ' + queue.length + ' correct.' }), el('span', { text: ' Missed positions come back in ten minutes; solved ones after 1, 3, 7, 16 and 35 days.' }),
            el('div', { class: 'bgc-actions' }, [el('button', { class: 'bgc-btn primary', text: 'Done', onclick: close })])]));
        }
        const d = queue[at], choices = await choicesFor(d);
        if (my !== token) return;
        let sel = null, done = false;
        const boardBox = el('div', { class: 'bgc-boardbox' }), list = el('div', { class: 'bgc-choices' }), out = el('div', { class: 'bgc-fc-out' });
        const cubeD = d.kind === 'cube';
        const drawBoard = () => { boardBox.textContent = ''; const arrows = []; if (cubeD) { /* nothing to point at */ } else if (done) { arrows.push({ moves: d.bestMoves, color: COL.best }); if (sel && !sel.correct) arrows.push({ moves: sel.moves, color: COL.you }); } else if (sel) arrows.push({ moves: sel.moves, color: COL.pick }); boardBox.appendChild(miniBoard(d.pos, { arrows, dice: d.dice, cube: d.cube ? { value: d.cube, owner: d.cubeOwner == null ? -1 : d.cubeOwner } : null })); };
        const check = el('button', { class: 'bgc-btn primary', text: 'Check', disabled: true, onclick: () => {
          if (!sel || done) return; done = true;
          const okk = !!sel.correct || d.kind !== 'cube' && (d.accept || []).some(m => sameMoves(m, sel.moves, d.pos));
          if (okk) right++;
          try { S.gradeDrill(d.id, okk); } catch (e) { /* ignore */ }
          Array.from(list.children).forEach((bn, i) => { bn.disabled = true; bn.classList.toggle('right', !!choices[i].correct); bn.classList.toggle('wrong', choices[i] === sel && !okk); if (choices[i].equity != null) bn.appendChild(el('span', { class: 'bgc-ch-eq', text: eq(choices[i].equity) })); });
          add(out, [el('div', { class: 'bgc-verdict ' + (okk ? 'good' : 'bad'), text: okk ? 'Correct.' : 'Not this time — the best ' + (cubeD ? 'call is ' + CUBE_WORD[d.best].toLowerCase() : 'play is ' + (d.bestNotation || fmtMoves(0, d.bestMoves))) + '.' }), el('p', { class: 'bgc-explain', text: d.explanation || '' }), d.tip ? el('div', { class: 'bgc-tip' }, [el('b', { text: 'Remember' }), el('span', { text: d.tip })]) : null,
            el('div', { class: 'bgc-actions' }, [el('button', { class: 'bgc-btn primary', text: at + 1 < queue.length ? 'Next' : 'Finish', onclick: () => { at++; show(); } }), o.onDrill ? el('button', { class: 'bgc-btn', text: 'Play it on the board', onclick: () => { close(); o.onDrill(d); } }) : null])]);
          check.remove(); drawBoard();
        } });
        choices.forEach(c => list.appendChild(el('button', { class: 'bgc-choice', onclick: e => { if (done) return; sel = c; Array.from(list.children).forEach(x => x.classList.remove('sel')); e.currentTarget.classList.add('sel'); check.disabled = false; drawBoard(); } }, [el('span', { text: c.notation })])));
        add(sh.body, [el('div', { class: 'bgc-fc-head' }, [el('span', { class: 'bgc-meta', text: 'Position ' + (at + 1) + ' of ' + queue.length + (d.source === 'opening' ? ' · opening roll' : d.themes && d.themes[0] && THEMES[d.themes[0]] ? ' · ' + THEMES[d.themes[0]].name : '') }), el('span', { class: 'bgc-meta', text: right + ' correct' })]),
          el('div', { class: 'bgc-mgrid' }, [el('div', { class: 'bgc-boardcol' }, boardBox), el('div', { class: 'bgc-info' }, [el('h4', { class: 'bgc-headline', text: cubeD ? cubeQuestion(d) : (scoreText(d.at) ? scoreText(d.at) + '. ' : '') + 'You rolled ' + d.dice[0] + '-' + d.dice[1] + '. What is the best play?' }), list, check, out])])]);
        drawBoard();
      }
      show();
    }

    // ---------------------------------------------------------------- stats
    function openStats(opts) {
      const o = opts || {}, S = api.store;
      const sh = shell('Your progress', 'Record, trend, weaknesses and drills');
      const render = b => {
        const rec = S.getRecord(), hist = S.getHistory(), trend = S.getTrend(), weak = S.getWeaknesses(), phases = S.getPhaseLosses(), deck = S.getDrills(), due = deck.filter(d => d.isDue);
        const stat = (v, l) => el('div', { class: 'bgc-stat' }, [el('b', { text: v }), el('small', { text: l })]);
        const last = trend.length ? trend[trend.length - 1].avg : null;
        add(b, card('bgc-statrow', [stat(rec.wins + '–' + rec.losses, 'won – lost'), stat(rec.games ? pct(rec.wins / rec.games) : '—', 'win rate'), stat(rec.streak, 'current streak'), stat(rec.bestStreak, 'best streak'),
          stat(last != null ? last.toFixed(1) : '—', 'PR, last 5 games'), stat((rec.points > 0 ? '+' : '') + rec.points, 'net points')]));
        // drills
        add(b, card('bgc-focus', [el('div', { class: 'bgc-eyebrow', text: 'Drills' }), el('h3', { class: 'bgc-focus-name', text: due.length ? plural(due.length, 'position') + ' due' : 'Nothing due right now' }),
          el('p', { text: 'A deck of ' + deck.length + ' positions: the 15 opening rolls plus every mistake and blunder from your own games. Solve one and it returns after 1, 3, 7, 16 and 35 days; miss it and it is back in ten minutes.' }),
          el('div', { class: 'bgc-actions' }, [o.onDrill && deck.length ? el('button', { class: 'bgc-btn primary', text: 'Practise on the board', onclick: () => startDrill((due[0] || deck[0]), o, { queue: due.length ? due : deck }) }) : null,
            deck.length ? el('button', { class: 'bgc-btn' + (o.onDrill ? '' : ' primary'), text: 'Quick quiz', onclick: () => openFlashcards({ ai: o.ai, onDrill: o.onDrill }) }) : null])]));
        // trend
        add(b, card('', [h3('Trend'), trend.length ? trendChart(trend) : el('div', { class: 'bgc-empty small', text: 'Review a finished game and your estimated PR will be plotted here.' }),
          trend.length >= 6 ? el('div', { class: 'bgc-note', text: (() => { const a = trend.slice(0, Math.floor(trend.length / 2)), c = trend.slice(Math.floor(trend.length / 2)); const m = x => x.reduce((s, t) => s + t.pr, 0) / x.length; const d = m(a) - m(c); return Math.abs(d) < 0.75 ? 'Holding steady: recent games average PR ' + m(c).toFixed(1) + '.' : d > 0 ? 'Improving: your recent games average PR ' + m(c).toFixed(1) + ', down from ' + m(a).toFixed(1) + '.' : 'Recent games average PR ' + m(c).toFixed(1) + ', up from ' + m(a).toFixed(1) + ' — time for some drills.'; })() }) : null]));
        // weaknesses
        if (weak.length) {
          const top = weak.find(w => w.id !== 'positional') || weak[0];
          add(b, card('', [h3('Weaknesses (last 20 reviewed games)'),
            el('p', { class: 'bgc-lead', text: 'Biggest leak: ' + top.name + '. ' + top.advice + ' Work on one theme at a time.' }),
            bars(weak.slice(0, 7).map(w => ({ name: w.name, value: w.score, loss: w.loss, count: w.count, note: w === top ? w.lesson : null,
              action: w.drills ? el('button', { class: 'bgc-btn small', text: 'Drill this theme (' + w.drills + ')', onclick: () => { const q = S.getDrills({ theme: w.id }); if (o.onDrill) startDrill(q[0], o, { theme: w.id, queue: q }); else openFlashcards({ drills: q, theme: w.id, ai: o.ai }); } }) : null })), i => '−' + i.loss.toFixed(2) + ' · ' + i.count + '×')]));
        }
        if (phases.length) {
          const tp = phases[0];
          add(b, card('', [h3('Loss by phase'), tp.share >= 0.4 && phases.length > 1 ? el('p', { class: 'bgc-lead', text: 'Most of your loss (' + pct(tp.share) + ') is in the ' + tp.name.toLowerCase() + ' phase.' }) : null,
            bars(phases.map(p => ({ name: p.name, value: p.loss, pr: p.pr, count: p.count })), i => '−' + i.value.toFixed(2) + (i.pr != null ? ' · PR ' + i.pr.toFixed(1) : ''))]));
        }
        // by level
        const lv = Object.keys(rec.byLevel);
        if (lv.length) {
          const order = (root.BGAI && root.BGAI.LEVELS ? root.BGAI.LEVELS.map(l => l.id) : []);
          lv.sort((a, c) => order.indexOf(a) - order.indexOf(c));
          add(b, card('', [h3('Record by level'), el('div', { class: 'bgc-tablewrap' }, el('table', { class: 'bgc-table' }, [el('thead', null, el('tr', null, [el('th', { text: 'Level' }), el('th', { class: 'n', text: 'Won' }), el('th', { class: 'n', text: 'Lost' }), el('th', { class: 'n', text: 'Gammons +/−' }), el('th', { class: 'n', text: 'Points' })])),
            el('tbody', null, lv.map(id => { const x = rec.byLevel[id]; return el('tr', null, [el('td', { text: levelName(id) }), el('td', { class: 'n', text: x.w }), el('td', { class: 'n', text: x.l }), el('td', { class: 'n', text: x.gammonsW + ' / ' + x.gammonsL }), el('td', { class: 'n', text: (x.points > 0 ? '+' : '') + x.points })]); }))])),
            rec.matchesW + rec.matchesL ? el('div', { class: 'bgc-note', text: 'Matches: won ' + rec.matchesW + ', lost ' + rec.matchesL + '.' }) : null]));
        }
        // history
        add(b, card('', [h3('Games'), hist.length ? el('div', { class: 'bgc-hist' }, hist.slice(0, 60).map(g => {
          const r = g.result || {};
          return el('button', { class: 'bgc-hrow', disabled: g.hasFull ? null : true, title: g.hasFull ? 'Open review' : 'Only the last 15 games are kept in full', onclick: () => { const full = S.getGame(g.id); if (full) openReview(full.record, full.report, o); } }, [
            el('span', { class: 'bgc-hres ' + (g.won ? 'won' : 'lost'), text: (g.won ? 'W' : 'L') + ' ' + (r.points || '') }), el('span', { class: 'bgc-hmain' }, [el('b', { text: levelName(g.level) }), el('small', { text: fmtDate(g.date) + (g.matchLen ? ' · match to ' + g.matchLen : '') })]),
            el('span', { class: 'bgc-hpr' }, g.pr != null ? [el('b', { text: g.pr.toFixed(1) }), el('small', { text: (g.blunders || 0) + ' bl · ' + (g.mistakes || 0) + ' mi' })] : [el('small', { text: g.hasFull ? 'review →' : 'not reviewed' })])]);
        })) : el('div', { class: 'bgc-empty small', text: 'No finished games yet.' })]));
        // backup
        const file = el('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: e => { const f = e.target.files && e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { const ok = S.importAll(String(rd.result)); msg.textContent = ok ? 'Backup restored.' : 'That file is not a coach backup.'; if (ok) { b.textContent = ''; render(b); } }; rd.readAsText(f); } });
        const msg = el('span', { class: 'bgc-note' });
        let armed = 0;
        add(b, el('div', { class: 'bgc-actions end' }, [msg, file,
          el('button', { class: 'bgc-btn small', text: 'Export backup', onclick: () => { try { const url = URL.createObjectURL(new Blob([S.exportAll()], { type: 'application/json' })); const a = el('a', { href: url, download: 'backgammon-coach-backup.json' }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); } catch (e) { msg.textContent = 'Export failed.'; } } }),
          el('button', { class: 'bgc-btn small', text: 'Import', onclick: () => file.click() }),
          el('button', { class: 'bgc-btn small danger', text: 'Reset', onclick: e => { const bn = e.currentTarget; if (Date.now() - armed < 4000) { S.reset(); b.textContent = ''; render(b); } else { armed = Date.now(); bn.textContent = 'Tap again to erase everything'; setTimeout(() => { if (bn.isConnected) bn.textContent = 'Reset'; }, 4000); } } })]));
      };
      render(sh.body);
    }

    return { miniBoard, openReview, openStats, openFlashcards, close, isOpen: () => !!overlay };
  })();

  return api;
});
