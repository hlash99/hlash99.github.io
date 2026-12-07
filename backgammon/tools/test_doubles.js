// Doubles fuzz: checks the engine's turn generation against an independent brute force, and that
// interactive play (nextMoves / destinations, as the board uses them) always lets the player use
// exactly the number of dice the rules require. Run: node tools/test_doubles.js [games]
const BG = require('../engine.js');
const N = +process.argv[2] || 400;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const sign = p => (p === 0 ? 1 : -1);

// independent rules: plain recursive search, no dedupe, written separately from engine.js
function bfSingles(pos, p, die) {
  const s = sign(p), out = [];
  const open = t => pos.pts[t] * s >= -1;
  if (pos.bar[p] > 0) { const t = p === 0 ? 24 - die : die - 1; if (open(t)) out.push({ from: BG.BAR, to: t }); return out; }
  let home = true;
  for (let i = 0; i < 24; i++) if (pos.pts[i] * s > 0 && (p === 0 ? i > 5 : i < 18)) home = false;
  for (let i = 0; i < 24; i++) {
    if (pos.pts[i] * s <= 0) continue;
    const t = p === 0 ? i - die : i + die;
    if (t >= 0 && t <= 23) { if (open(t)) out.push({ from: i, to: t }); continue; }
    if (!home) continue;
    const dist = p === 0 ? i + 1 : 24 - i;
    if (dist === die) { out.push({ from: i, to: BG.OFF }); continue; }
    let behind = false;
    for (let j = 0; j < 24; j++) if (pos.pts[j] * s > 0 && (p === 0 ? j > i : j < i)) behind = true;
    if (!behind) out.push({ from: i, to: BG.OFF });
  }
  return out;
}
function bfApply(pos, p, m) {
  const n = { pts: pos.pts.slice(), bar: pos.bar.slice(), off: pos.off.slice() }, s = sign(p);
  if (m.from === BG.BAR) n.bar[p]--; else n.pts[m.from] -= s;
  if (m.to === BG.OFF) { n.off[p]++; return n; }
  if (n.pts[m.to] * s === -1) { n.pts[m.to] = 0; n.bar[1 - p]++; }
  n.pts[m.to] += s; return n;
}
const sig = pos => pos.pts.join(',') + '|' + pos.bar + '|' + pos.off;
function bfTurns(pos, p, dice) {
  const left0 = dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice();
  const all = [];
  (function rec(cur, left, n, first) {
    let any = false;
    for (let k = 0; k < left.length; k++) {
      const rest = left.slice(); rest.splice(k, 1);
      for (const m of bfSingles(cur, p, left[k])) { any = true; rec(bfApply(cur, p, m), rest, n + 1, first == null ? left[k] : first); }
    }
    if (!any) all.push({ n, s: sig(cur), first });
  })(pos, left0, 0, null);
  let max = 0; for (const a of all) if (a.n > max) max = a.n;
  let keep = all.filter(a => a.n === max);
  if (max === 1 && dice[0] !== dice[1]) { const hi = Math.max(dice[0], dice[1]); if (keep.some(a => a.first === hi)) keep = keep.filter(a => a.first === hi); }
  return { max, set: new Set(max ? keep.map(a => a.s) : []) };
}

let checked = 0, dbl = 0, short = 0, fails = 0;
const fail = (msg, pos, p, dice) => { if (fails++ < 5) console.log('FAIL', msg, JSON.stringify({ pos, p, dice })); };
function check(pos, p, dice) {
  checked++; const isD = dice[0] === dice[1]; if (isD) dbl++;
  const bf = bfTurns(pos, p, dice), turns = BG.legalTurns(pos, p, dice), len = BG.turnLength(pos, p, dice);
  if (len !== bf.max) fail('turnLength ' + len + ' vs ' + bf.max, pos, p, dice);
  if (isD && bf.max < 4) short++;
  const got = new Set(turns.map(t => sig(t.pos)));
  if (got.size !== bf.set.size || [...bf.set].some(s => !got.has(s))) fail('legalTurns set ' + got.size + ' vs ' + bf.set.size, pos, p, dice);
  for (const t of turns) if (t.moves.length !== bf.max) fail('turn with wrong length', pos, p, dice);
  // interactive walk exactly as the board does it: random picks, single steps and multi-hop paths
  for (let rep = 0; rep < 3; rep++) {
    const prefix = [];
    for (let guard = 0; guard < 9; guard++) {
      const nm = BG.nextMoves(pos, p, dice, prefix);
      if (!nm.length) break;
      const src = nm[(rnd() * nm.length) | 0].from;
      const ds = BG.destinations(pos, p, dice, prefix, src);
      if (!ds.length) { fail('source with no destination', pos, p, dice); break; }
      const d = ds[(rnd() * ds.length) | 0];
      for (const m of d.path) prefix.push(m);
    }
    if (prefix.length !== bf.max) fail('interactive play used ' + prefix.length + ' of ' + bf.max, pos, p, dice);
    else if (bf.max && !bf.set.has(sig(BG.applyMoves(pos, p, prefix)))) fail('interactive play reached an illegal position', pos, p, dice);
  }
  return turns;
}
for (let g = 0; g < N; g++) {
  let pos = BG.newGame ? BG.newGame().pos : null, p = g & 1;
  for (let ply = 0; ply < 400 && !BG.result(pos); ply++) {
    // half the rolls are forced to doubles so they get heavy coverage
    const a = 1 + ((rnd() * 6) | 0), dice = rnd() < 0.5 ? [a, a] : [a, 1 + ((rnd() * 6) | 0)];
    const turns = check(pos, p, dice);
    if (turns.length) pos = turns[(rnd() * turns.length) | 0].pos;
    p = 1 - p;
  }
}
console.log('positions', checked, 'doubles', dbl, 'doubles playable <4', short, '(' + (100 * short / dbl).toFixed(1) + '%)', 'failures', fails);
process.exit(fails ? 1 : 0);
