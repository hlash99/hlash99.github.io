#!/usr/bin/env node
/* Headless tournaments: level-vs-level or evaluator-vs-evaluator, cubeless money play (1/2/3 points).
 *
 *   node tools/bench.js --a expert --b advanced --games 400
 *   node tools/bench.js --ladder --games 400            # every adjacent pair of levels
 *   node tools/bench.js --a net:1 --b heuristic:1 --games 2000     # needs ../net.js (or --net path)
 *   node tools/bench.js --a net:2 --b heuristic:2 --games 400 --net /path/to/other-net.js
 *
 * Player specs:  beginner | casual | intermediate | advanced | expert   (BGAI levels, as shipped)
 *                heuristic[:plies] | net[:plies] | best[:plies]          (fixed evaluator, plies 1, 2 or 3 = 2-ply + selective 3-ply, no noise, no book)
 * Options: --games N (rounded up to pairs)  --seed S  --threads T (default: cores-2)  --no-net (ignore net.js)
 *          --net file (plug this module in as BGNet)  --no-bearoff (disable the bear-off database)
 *          --unpaired (independent dice instead of duplicate pairs)  --json
 * Cube tournaments (money play, live cube, no Jacoby/beavers, identical checker play on both sides):
 *   node tools/bench.js --cube v2:v1 --games 4000        # A uses cube model v2, B uses v1
 *   options: --checker best:1 (checker player for both sides)  --level expert (level id used for shouldDouble/shouldTake)
 *   prints ppg for A, the distribution of the final cube value, the share of games ending in a pass, ms per cube call.
 * Games are played in duplicate pairs: both games of a pair use the same dice with sides swapped,
 * which removes most of the dice luck. ppg = points per game for A; ± is one standard error.
 * s/g/bg = games won as single / gammon / backgammon by each side.
 */
'use strict';
const path = require('path');
const os = require('os');
const { fork } = require('child_process');

function parseArgs(argv) {
  const o = { games: 200, seed: 1, threads: Math.max(1, Math.min(os.cpus().length - 2, 10)), paired: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--a') o.a = argv[++i];
    else if (a === '--b') o.b = argv[++i];
    else if (a === '--games') o.games = +argv[++i];
    else if (a === '--seed') o.seed = +argv[++i];
    else if (a === '--threads') o.threads = +argv[++i];
    else if (a === '--net') o.net = path.resolve(argv[++i]);
    else if (a === '--no-net') o.noNet = true;
    else if (a === '--no-bearoff') o.noBearoff = true;
    else if (a === '--unpaired') o.paired = false;
    else if (a === '--ladder') o.ladder = true;
    else if (a === '--cube') o.cube = argv[++i];
    else if (a === '--checker') o.checker = argv[++i];
    else if (a === '--level') o.level = argv[++i];
    else if (a === '--json') o.json = true;
    else if (a === '--child') o.child = JSON.parse(argv[++i]);
    else if (a === '-h' || a === '--help') o.help = true;
  }
  return o;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function loadAI(o) {
  if (o.noNet) process.env.BGAI_NO_NET = '1';
  const BG = require('../engine.js');
  const AI = require('../ai.js');
  if (o.net) {
    const n = require(o.net);
    if (!AI.setNet(n)) throw new Error('net module rejected (no evaluate() or bad output): ' + o.net);
  }
  if (o.noBearoff) AI.config.bearoffDB = false;
  return { BG, AI };
}
function makeSide(AI, spec) {
  const ids = AI.LEVELS.map(l => l.id);
  if (ids.includes(spec)) return { name: spec, choose: (pos, p, dice) => AI.chooseTurn(pos, p, dice, spec) };
  const m = /^(heuristic|net|best)(?::([123]))?$/.exec(spec);
  if (!m) throw new Error('unknown player spec "' + spec + '"');
  const pl = AI.makePlayer({ evaluator: m[1], plies: +(m[2] || 1) });
  return { name: spec, choose: (pos, p, dice) => pl.chooseTurn(pos, p, dice) };
}

/** Plays one game; sides[0] is player 0. Returns { winner, mult, plies }. */
function playGame(BG, sides, rng, stats) {
  const die = () => 1 + Math.floor(rng() * 6);
  let pos = BG.newPosition(), a, b;
  do { a = die(); b = die(); } while (a === b);
  let turn = a > b ? 0 : 1, dice = [a, b], n = 0;
  for (;;) {
    const t0 = process.hrtime.bigint();
    const t = sides[turn].choose(pos, turn, dice);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const st = stats[sides[turn].slot];
    st.moves++; st.ms += ms; if (ms > st.max) st.max = ms;
    if (t) pos = t.pos;
    const r = BG.result(pos);
    if (r) return { winner: r.winner, mult: r.mult, plies: n };
    if (++n > 4000) throw new Error('game did not finish');
    turn = 1 - turn; dice = [die(), die()];
  }
}

/** Money game with a live cube. sides[i] = { choose, model, slot }. Returns { winner, points, cube, dropped }. */
function playCubeGame(BG, AI, sides, rng, level, cst, apply) {
  const die = () => 1 + Math.floor(rng() * 6);
  const game = BG.newGame({});
  let a, b;
  do { a = die(); b = die(); } while (a === b);
  game.turn = a > b ? 0 : 1; game.dice = [a, b];
  for (let n = 0; n < 4000; n++) {
    const p = game.turn;
    if (!game.dice) {
      if (BG.canDouble(game, p)) {
        apply(sides[p].model);
        let t0 = process.hrtime.bigint();
        const dbl = AI.shouldDouble(game, p, level);
        let ms = Number(process.hrtime.bigint() - t0) / 1e6; cst.dN++; cst.dMs += ms; if (ms > cst.dMax) cst.dMax = ms;
        if (dbl) {
          apply(sides[1 - p].model);
          t0 = process.hrtime.bigint();
          const take = AI.shouldTake(game, 1 - p, level);
          ms = Number(process.hrtime.bigint() - t0) / 1e6; cst.tN++; cst.tMs += ms; if (ms > cst.tMax) cst.tMax = ms;
          if (!take) return { winner: p, points: game.cube, cube: game.cube, dropped: true };
          BG.acceptDouble(game, p);
        }
      }
      game.dice = [die(), die()];
    }
    const t = sides[p].choose(game.pos, p, game.dice);
    if (t) game.pos = t.pos;
    const r = BG.result(game.pos);
    if (r) return { winner: r.winner, points: game.cube * r.mult, cube: game.cube, dropped: false };
    game.turn = 1 - p; game.dice = null;
  }
  throw new Error('game did not finish');
}
function runCubeChunk(o) {
  const { BG, AI } = loadAI(o);
  AI.warmup();
  const models = o.cube.split(':');
  const ck = makeSide(AI, o.checker || 'best:1');
  const defaults = JSON.parse(JSON.stringify(AI.config));
  // model spec: v1 | v2 | v2,key=value,...  (extra keys override BGAI.config for that side, e.g. v2,cubeBlend=0.5)
  const mk = spec => { const parts = spec.split(','); const cfg = { cubeModel: parts[0] }; for (const kv of parts.slice(1)) { const [k, v] = kv.split('='); cfg[k] = JSON.parse(v); } return { choose: ck.choose, model: cfg }; };
  const A = mk(models[0]), B = mk(models[1]);
  const apply = cfg => { Object.assign(AI.config, JSON.parse(JSON.stringify(defaults)), cfg); };
  const res = { games: 0, pts: 0, wins: 0, sum2: 0, units: 0, cubes: {}, dropped: 0, cst: { dN: 0, dMs: 0, dMax: 0, tN: 0, tMs: 0, tMax: 0 } };
  AI.setRandom(mulberry32(o.seed * 7919 + 13));
  for (let k = 0; k < o.pairs; k++) {
    const seed = (o.seed * 1000003 + k * 2 + 1) | 0;
    let unit = 0;
    for (let g = 0; g < 2; g++) {
      const aIs0 = g === 0;
      const r = playCubeGame(BG, AI, aIs0 ? [A, B] : [B, A], mulberry32(seed), o.level || 'expert', res.cst, apply);
      const aWon = (r.winner === 0) === aIs0, pts = aWon ? r.points : -r.points;
      res.games++; res.pts += pts; unit += pts; if (aWon) res.wins++;
      res.cubes[r.cube] = (res.cubes[r.cube] || 0) + 1; if (r.dropped) res.dropped++;
    }
    unit /= 2; res.sum2 += unit * unit; res.units++;
  }
  return res;
}
function runCubeMatch(o) {
  const pairsTotal = Math.ceil(o.games / 2), T = Math.max(1, Math.min(o.threads, pairsTotal));
  const jobs = [], t0 = Date.now();
  for (let t = 0; t < T; t++) {
    const pairs = Math.floor(pairsTotal / T) + (t < pairsTotal % T ? 1 : 0);
    if (!pairs) continue;
    const child = { cubeChild: true, cube: o.cube, checker: o.checker, level: o.level, pairs, seed: o.seed * 100 + t, net: o.net, noNet: o.noNet };
    jobs.push(new Promise((resolve, reject) => {
      const cp = fork(__filename, ['--child', JSON.stringify(child)]);
      let got = null;
      cp.on('message', m => { got = m; });
      cp.on('exit', code => (got ? resolve(got) : reject(new Error('bench worker exited with code ' + code))));
    }));
  }
  return Promise.all(jobs).then(parts => {
    const tot = { games: 0, pts: 0, wins: 0, sum2: 0, units: 0, dropped: 0 }, cubes = {}, c = { dN: 0, dMs: 0, dMax: 0, tN: 0, tMs: 0, tMax: 0 };
    for (const p of parts) {
      for (const k in tot) tot[k] += p[k];
      for (const k in p.cubes) cubes[k] = (cubes[k] || 0) + p.cubes[k];
      c.dN += p.cst.dN; c.dMs += p.cst.dMs; c.tN += p.cst.tN; c.tMs += p.cst.tMs; c.dMax = Math.max(c.dMax, p.cst.dMax); c.tMax = Math.max(c.tMax, p.cst.tMax);
    }
    const mean = tot.pts / tot.games, varU = Math.max(0, tot.sum2 / tot.units - mean * mean);
    const pct = v => (100 * v / tot.games).toFixed(1) + '%';
    let c16 = 0; for (const k in cubes) if (+k >= 16) c16 += cubes[k];
    console.log('cube ' + o.cube + ' (checker ' + (o.checker || 'best:1') + ', level ' + (o.level || 'expert') + '): ' + tot.games + ' games  ppg ' + (mean >= 0 ? '+' : '') + mean.toFixed(3) + ' ±' + Math.sqrt(varU / tot.units).toFixed(3) +
      '  win ' + pct(tot.wins) + '  [' + ((Date.now() - t0) / 1000).toFixed(0) + 's]');
    console.log('  final cube: 1 ' + pct(cubes[1] || 0) + '  2 ' + pct(cubes[2] || 0) + '  4 ' + pct(cubes[4] || 0) + '  8 ' + pct(cubes[8] || 0) + '  16+ ' + pct(c16) + '   ended by pass: ' + pct(tot.dropped));
    console.log('  shouldDouble: ' + c.dN + ' calls, avg ' + (c.dMs / Math.max(1, c.dN)).toFixed(1) + ' ms, max ' + c.dMax.toFixed(0) + ' ms   shouldTake: ' + c.tN + ' calls, avg ' + (c.tMs / Math.max(1, c.tN)).toFixed(1) + ' ms, max ' + c.tMax.toFixed(0) + ' ms');
  });
}

function runChunk(o) {
  const { BG, AI } = loadAI(o);
  const A = Object.assign(makeSide(AI, o.a), { slot: 0 }), B = Object.assign(makeSide(AI, o.b), { slot: 1 });
  const stats = [{ moves: 0, ms: 0, max: 0 }, { moves: 0, ms: 0, max: 0 }];
  const res = { games: 0, pts: 0, wins: 0, gamW: 0, gamL: 0, bgW: 0, bgL: 0, sum2: 0, units: 0, stats };
  AI.warmup();
  const noise = mulberry32(o.seed * 7919 + 13);
  AI.setRandom(noise);
  for (let k = 0; k < o.pairs; k++) {
    const seed = (o.seed * 1000003 + k * 2 + 1) | 0;
    let unit = 0;
    const reps = o.paired ? 2 : 1;
    for (let g = 0; g < reps; g++) {
      const aIs0 = o.paired ? g === 0 : k % 2 === 0;
      const rng = mulberry32(o.paired ? seed : seed + g * 77);
      const r = playGame(BG, aIs0 ? [A, B] : [B, A], rng, stats);
      const aWon = (r.winner === 0) === aIs0;
      const pts = aWon ? r.mult : -r.mult;
      res.games++; res.pts += pts; unit += pts;
      if (aWon) { res.wins++; if (r.mult === 2) res.gamW++; if (r.mult === 3) res.bgW++; } else { if (r.mult === 2) res.gamL++; if (r.mult === 3) res.bgL++; }
    }
    unit /= reps;
    res.sum2 += unit * unit; res.units++;
  }
  return res;
}

function runMatch(o) {
  const pairsTotal = o.paired ? Math.ceil(o.games / 2) : o.games;
  const T = Math.max(1, Math.min(o.threads, pairsTotal));
  const jobs = [];
  for (let t = 0; t < T; t++) {
    const pairs = Math.floor(pairsTotal / T) + (t < pairsTotal % T ? 1 : 0);
    if (!pairs) continue;
    const child = { a: o.a, b: o.b, pairs, seed: o.seed * 100 + t, paired: o.paired, net: o.net, noNet: o.noNet, noBearoff: o.noBearoff };
    jobs.push(new Promise((resolve, reject) => {
      const cp = fork(__filename, ['--child', JSON.stringify(child)]);
      let got = null;
      cp.on('message', m => { got = m; });
      cp.on('exit', code => (got ? resolve(got) : reject(new Error('bench worker exited with code ' + code))));
    }));
  }
  const t0 = Date.now();
  return Promise.all(jobs).then(parts => {
    const tot = { games: 0, pts: 0, wins: 0, gamW: 0, gamL: 0, bgW: 0, bgL: 0, sum2: 0, units: 0, stats: [{ moves: 0, ms: 0, max: 0 }, { moves: 0, ms: 0, max: 0 }] };
    for (const p of parts) {
      for (const k of ['games', 'pts', 'wins', 'gamW', 'gamL', 'bgW', 'bgL', 'sum2', 'units']) tot[k] += p[k];
      for (let s = 0; s < 2; s++) { tot.stats[s].moves += p.stats[s].moves; tot.stats[s].ms += p.stats[s].ms; tot.stats[s].max = Math.max(tot.stats[s].max, p.stats[s].max); }
    }
    const ppg = tot.pts / tot.games, mean = tot.pts / tot.games;
    const varU = Math.max(0, tot.sum2 / tot.units - mean * mean);
    return {
      a: o.a, b: o.b, games: tot.games, ppg, se: Math.sqrt(varU / tot.units),
      winPct: 100 * tot.wins / tot.games, gammonsA: tot.gamW, gammonsB: tot.gamL, backgammonsA: tot.bgW, backgammonsB: tot.bgL,
      singlesA: tot.wins - tot.gamW - tot.bgW, singlesB: tot.games - tot.wins - tot.gamL - tot.bgL,
      msA: tot.stats[0].ms / Math.max(1, tot.stats[0].moves), maxA: tot.stats[0].max,
      msB: tot.stats[1].ms / Math.max(1, tot.stats[1].moves), maxB: tot.stats[1].max,
      seconds: (Date.now() - t0) / 1000,
    };
  });
}
function fmt(r) {
  const pad = (s, n) => String(s).padEnd(n);
  return pad(r.a + ' vs ' + r.b, 30) + pad(r.games + ' games', 12) +
    pad('ppg ' + (r.ppg >= 0 ? '+' : '') + r.ppg.toFixed(3) + ' ±' + r.se.toFixed(3), 22) +
    pad('win ' + r.winPct.toFixed(1) + '%', 12) +
    pad('A s/g/bg ' + r.singlesA + '/' + r.gammonsA + '/' + r.backgammonsA + '  B ' + r.singlesB + '/' + r.gammonsB + '/' + r.backgammonsB, 40) +
    'ms/move ' + r.msA.toFixed(2) + ' (max ' + r.maxA.toFixed(0) + ') / ' + r.msB.toFixed(2) + ' (max ' + r.maxB.toFixed(0) + ')  [' + r.seconds.toFixed(0) + 's]';
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.child) { process.send(o.child.cubeChild ? runCubeChunk(o.child) : runChunk(o.child), () => process.exit(0)); return; }
  if (o.cube) { loadAI(o); await runCubeMatch(o); return; }
  if (o.help || (!o.ladder && !(o.a && o.b))) {
    console.log(require('fs').readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n/, '') + '*/');
    return;
  }
  const { AI } = loadAI(o);
  console.log('evaluator for "best": ' + (AI.hasNet() ? 'neural net ' + JSON.stringify(AI.getNet().meta || {}) : 'heuristic (no net loaded)'));
  const out = [];
  if (o.ladder) {
    const ids = AI.LEVELS.map(l => l.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const r = await runMatch(Object.assign({}, o, { a: ids[i], b: ids[i - 1] }));
      out.push(r); if (!o.json) console.log(fmt(r));
    }
  } else {
    const r = await runMatch(o);
    out.push(r); if (!o.json) console.log(fmt(r));
  }
  if (o.json) console.log(JSON.stringify(out, null, 1));
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { playGame, mulberry32, makeSide };
