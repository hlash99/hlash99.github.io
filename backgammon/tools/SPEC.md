# Backgammon trainer — build spec (shared by all build agents)

Static web game, no build step for the game itself served from GitHub Pages at `hlash99.github.io/backgammon/`.
Plain ES2020 scripts loaded with `<script>` tags (no modules, no bundler, no CDN, no network calls).
**The owner's goal: become a better backgammon player.** Human vs computer, selectable difficulty,
persistent record, post-game mistake review with coaching tips, real rules incl. doubling cube,
visual flair, minimal sound. Coaching accuracy and clarity matter more than anything else.

Directory: `/Users/hassanlashkari/Downloads/hlash99.github.io/backgammon/`

## Files and owners — write ONLY the files you own
| file | owner | global |
|---|---|---|
| `engine.js` (done, tested, read it first) | lead | `BG` |
| `ai.js`, `ai-worker.js`, `tools/bench.js`, `tools/test_ai.js` | AI agent | `BGAI` |
| `net.js`, `tools/train*.js` | NET agent | `BGNet` |
| `coach.js`, `coach.css`, `tools/test_coach.js`, `tools/coach_demo.html` | COACH agent | `BGCoach` |
| `index.html`, `ui.js`, `ui.css`, `sound.js` | UI agent | `BGUI`, `BGSound` |

Other agents are writing their files in the same directory at the same time. Code against the
contracts below. If you need another module before it exists, make a throwaway stub under
`tools/stubs/<yourname>/` — never create or edit a file you don't own. If you find an engine bug,
do not edit `engine.js`: work around it and report it in your final message with a repro.
Do not run git commands. Do not commit or push.

Load order in index.html: `engine.js, net.js, ai.js, coach.js, sound.js, ui.js`. Every module must
also load in Node via `require` (UMD wrapper like engine.js) except the DOM parts, which must be
guarded so `require('./coach.js')` works headless for the logic.

Conventions: the human is always **player 0** (moves idx 23→0, home idx 0..5), the computer is
player 1. "Equity" is always cubeless money equity in points (−3..+3) unless stated.

## Contract: `BGNet` (NET agent)
```
BGNet.evaluate(pos, onRoll) -> { pWin, pGammonWin, pGammonLoss, equity }   // sync, fast (<0.1 ms)
```
All from the point of view of player `onRoll`, who is about to roll in `pos`. pGammonWin/Loss
include backgammons. `equity = (2*pWin-1) + pGammonWin - pGammonLoss` (add bg terms if you model them).
`BGNet.meta = { games, hidden, note }`. Weights embedded in net.js (base64 Float32 is fine; keep < 400 KB).
Must be correct for terminal-ish and pure-race positions too (handle game-over positions exactly).

## Contract: `BGAI` (AI agent)
A hand-written heuristic evaluator is always available; when global `BGNet` exists (or
`BGAI.setNet(net)` is called) the strong levels and all analysis use the net.
```
BGAI.LEVELS  = [{ id, name, blurb }]   // exactly: beginner, casual, intermediate, advanced, expert
BGAI.evaluate(pos, onRoll)             -> { pWin, pGammonWin, pGammonLoss, equity }  // best evaluator, 0-ply
BGAI.winProb(pos, onRoll)              -> number  // P(player 0 wins), for a live meter
BGAI.chooseTurn(pos, player, dice, levelId, game?) -> TURN | null (null = forced pass)
BGAI.rankTurns(pos, player, dice, opts?) -> [{ moves, pos, key, equity, plies }]  // best first, FULL strength
      // equity = mover's equity after the play. opts: { deep: true (default) → re-rank the top
      // candidates with a 2-ply lookahead (opponent's 21 rolls, best reply), maxDeep: 8 }
BGAI.shouldDouble(game, player, levelId) -> boolean      // computer's own cube play (level-dependent)
BGAI.shouldTake(game, taker, levelId)    -> boolean
BGAI.analyzeCube(game, player) -> { pWin, pGammonWin, pGammonLoss, noDouble, doubleTake, doublePass,
      best: 'no-double'|'double-take'|'double-pass', shouldDouble, shouldTake, tooGood }
      // FULL strength; equities for `player` (on roll, before rolling), normalised to the current cube.
      // Match-score aware at least for the obvious cases (dead cube, match point, post-Crawford free drop not required).
BGAI.client(opts?) -> { chooseTurn, rankTurns, shouldDouble, shouldTake, analyzeCube, evaluate, winProb, terminate }
      // same signatures but every method returns a Promise; runs in ai-worker.js (Web Worker,
      // importScripts engine/net/ai, tolerate a missing net.js) and falls back to the main thread
      // (setTimeout-chunked) when Workers are unavailable. UI and coach always go through a client.
```
`game` is the engine's game object (`BG.newGame`): `{pos, turn, dice, cube, cubeOwner, matchLen, score, crawford, jacoby}`.
Levels must be clearly ordered in strength and feel human at the low end (plausible errors, not
random nonsense): beginner/casual/intermediate = heuristic with decreasing noise; advanced = best
evaluator 1-ply; expert = best evaluator with 2-ply. A computer move must return in < 1.5 s on a laptop.
`tools/bench.js` plays N games evaluator-vs-evaluator / level-vs-level headless and prints ppg.

## Contract: game record (UI agent produces, COACH agent consumes)
```
record = {
  id, startedAt, endedAt, level,                 // level id
  matchLen, scoreBefore:[h,c], scoreAfter:[h,c], crawford, firstPlayer,
  turns: [
    { n, type:'move',   player, posBefore, dice:[a,b], moves:[MOVE], posAfter,
      cube, cubeOwner, couldDouble: bool,        // couldDouble: mover was allowed to double before this roll
      hintUsed: bool, tutorWarned: bool },
    { n, type:'double', player, posBefore, cube, cubeOwner, response:'take'|'pass' },
  ],
  result: { winner, mult, points, dropped: bool },   // null if abandoned (don't save abandoned games)
  matchOver: bool, matchWinner,
}
```
Forced passes are recorded as a move turn with `moves: []`. Positions are engine POS objects.

## Contract: `BGCoach` (COACH agent)
```
// --- logic (Node-safe) ---
BGCoach.SEVERITY = thresholds on equity loss: ok < .02, inaccuracy < .06, mistake < .12, blunder >= .12
BGCoach.features(pos, player) -> { pip, blots, shots (of 36 rolls that hit one of my blots), pointsMade,
      homePoints, longestPrime, anchors, onBar, backCheckers, ... }
BGCoach.gradeMove(posBefore, dice, moves, ai) -> Promise<{ loss, severity, rank, nLegal, forced,
      played:{moves,equity}, best:{moves,equity}, candidates:[top 5 {moves,equity}],
      themes:[ids], headline, explanation, tip }>
      // explanation = plain-English WHY, built from feature differences between the played and the
      // best position (e.g. "Your play leaves a blot on your 9-point that 17 of 36 rolls hit; the
      // best play makes your 5-point instead"). tip = the general principle to remember.
BGCoach.gradeCube(turnOrGame, action, ai) -> Promise<{ loss, severity, best, headline, explanation, tip }>
      // action: 'double' | 'no-double' | 'take' | 'pass'
BGCoach.analyzeGame(record, ai, onProgress?) -> Promise<report>
      // report = { decisions:[per human decision incl. missed doubles], mistakes:[sorted worst first],
      //   errorRate (avg equity loss per unforced decision ×1000, lower = better), rating label,
      //   luck (sum of roll luck for each side if cheap to compute, else omit), themes:[{id,name,count,loss,advice}],
      //   diceStats:{ per player: rolls, doubles, avgPips }, summaryText, claudeExport (plain-text
      //   transcript + mistakes the owner can paste to Claude for deeper coaching) }
BGCoach.THEMES = taxonomy of error themes with a short lesson each (e.g. unnecessary blot, missed hit,
      missed point-making, broke anchor/prime too early, wrong race/contact plan, stacking,
      missed double, wrong take/pass, bear-in/bear-off safety, ...)
BGCoach.store = localStorage-backed (try/catch everything; key prefix `bg1.`; inject a storage for Node tests):
      .saveGame(record, report)  .getRecord() -> { byLevel:{id:{w,l,gammonsW,gammonsL,points}}, streak, bestStreak, games, matchesW, matchesL }
      .getHistory() -> [{id,date,level,result,errorRate,mistakes,blunders}] (last 200)
      .getGame(id) -> {record, report} (keep the last 15 in full)
      .getWeaknesses() -> themes ranked across recent games   .getTrend() -> error rate over time
      .addDrills(report) / .getDrills() / .gradeDrill(id, correct)  // deck of the owner's own mistakes
            // drill = { id, pos, dice, bestMoves, playedMoves, loss, themes, explanation, due, streak } (simple spaced repetition)
      .exportAll() / .importAll(json) / .reset()
// --- DOM (browser only) ---
BGCoach.ui.miniBoard(pos, { arrows:[{moves, color}], size }) -> SVGElement   // static diagram, human at bottom, same orientation as the main board
BGCoach.ui.openReview(record, report?, { ai, onDrill(drill) })   // full-screen overlay: summary, error rate, themes,
      // mistake cards (diagram with your move vs best move arrows, equity loss, explanation, tip), step-through
      // replay of the whole game, dice stats, "Copy for Claude" button. Runs analyzeGame with a progress bar if no report.
BGCoach.ui.openStats({ onDrill })    // record by level, streaks, error-rate trend chart, weaknesses, history list (reopen reviews), export/reset
BGCoach.ui.close()
```
Main-board orientation (both the UI board and miniBoard): player 0's home board is bottom-right:
bottom row left→right = idx 11..6 | bar | idx 5..0; top row left→right = idx 12..17 | bar | idx 18..23.

## UI agent scope (`index.html`, `ui.js`, `ui.css`, `sound.js`)
- Start screen: difficulty picker (BGAI.LEVELS), match length (single game / 3 / 5 / 7 / money session),
  toggles (tutor mode, pip counts, win-probability meter, auto-roll when no cube decision, sound), record summary, "Stats & review", "Drills (n due)", resume unfinished game.
- Board: gorgeous, responsive (desktop + phone portrait), 60 fps. Opening roll ceremony (one die each),
  animated tumbling dice, checkers that glide along arcs, hit animation, bear-off tray, doubling cube
  that physically moves/turns, win celebration (confetti/particles), gammon/backgammon call-outs.
- Input: tap-tap and drag; highlight legal sources/destinations via `BG.nextMoves`/`BG.destinations`
  (multi-die hops), undo within the turn, confirm/end-turn button, forced pass notice, keyboard shortcuts
  (space = roll/confirm, Z undo, D double, H hint). Never allow an illegal play.
- Rules flow: opening roll, cube offers both ways (`BG.canDouble`, computer via ai client), take/pass dialog,
  resign option, gammon/backgammon scoring, match play with Crawford rule (`BG.scoreGame`), Jacoby toggle for money.
- Trainer features: **Hint** (best play shown as arrows + coach explanation; marks `hintUsed`);
  **Tutor mode** (on confirm, `BGCoach.gradeMove`; if mistake/blunder, offer "Reconsider / Show me / Keep it" — marks `tutorWarned`);
  cube tutor likewise; optional live win-probability meter; pip counts.
- End of game: result modal with points/match score, record update via `BGCoach.store.saveGame`, big
  **"Review my mistakes"** button → `BGCoach.ui.openReview`. Autosave in-progress game to localStorage (`bg1.current`) and offer resume.
- **Drill mode**: `BGUI` loads a drill position on the real board (`BGCoach.store.getDrills()`), the owner plays the
  roll, `BGCoach.gradeMove` grades it, show explanation, `gradeDrill`, next. Expose `BGUI.startDrill(drill?)` for the coach overlay's onDrill.
- Sound (`sound.js`, WebAudio-synthesised, no audio files, tasteful and quiet): dice rattle, checker click, hit thud,
  cube turn, win/lose stinger; mute toggle persisted; no sound before first user gesture.
- "← Dashboard" link to `../`. `<meta name="viewport">`, theme-color, inline SVG favicon. Fair-dice note:
  dice come from `BG.rollDice` (crypto RNG) for both sides — say so in an About/Rules panel with a short rules primer.

## Shared look (UI + coach overlay must feel like one product)
"Midnight lounge": the hub's dark navy with a teal-felt board, brass/gold trim, ivory vs oxblood checkers.
```
:root{ --bg:#0a141f; --surface:#121f30; --surface2:#16273c; --line:rgba(255,255,255,.08);
  --ink:#eaf2fc; --muted:#8fa6bd; --accent:#3ec9c4; --gold:#e3b866; --good:#4fd08a; --warn:#f0b54a; --bad:#ff6b6b;
  --felt:#0f3d3e; --felt2:#0b2f33; --pointA:#c9a45c; --pointB:#7a2e2e; --ivory:#f3ead7; --oxblood:#8d2b2b;
  --radius:16px; --font: -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
  --display: "Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif; }
```
ui.css defines these on `:root`; coach.css only consumes them (with the same values as fallbacks).
Human = ivory checkers, computer = oxblood. Respect `prefers-reduced-motion`. No emoji-as-UI clutter.

## Verification
Logic: Node tests under `tools/`. Browser: the lead will run the integrated page; if you use the Browser
pane, start the `dashboard` preview (port 8644 → `http://localhost:8644/backgammon/...`), work in your own tab, and never close other tabs.
Final message: what you built, what you verified and how, known gaps, anything the lead must wire up.


## 3D board (2026-12-17)
- `board3d.js` is a BUILT file (three.js 0.187 + cannon-es 0.20, MIT). Source: `tools/board3d/` (`main.js` scene, pieces, moves; `surfaces.js` GPU-painted materials; `physics.js` dice). Rebuild: `tools/board3d/build.sh <folder with node_modules>`.
- `ui.js` loads it after the plain board is up (`load3D` / `Board.set3D`). The plain SVG/DOM board stays as fallback: no WebGL2, context lost, or the "Realistic 3D board" setting off.
- The dice result is always drawn by the game first. `findThrow` simulates throws until one lands flat and clear of the checkers; the die is then turned inside its body so the drawn number ends on top. Physics never influences the result.
- Positions, taps and highlights use the same geometry as the plain board (`computeGeo`); the canvas only draws.
- Nothing is rendered at rest. If the browser stops giving frames, a timer finishes the running move.
- Keep the scene under ~100k triangles: at 320k, Macs short of memory dropped the 3D context about one load in five.
- Looks per design: the `LOOK` table in `main.js`.
