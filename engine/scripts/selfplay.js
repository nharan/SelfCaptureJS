// Self-play of the patched Fairy-Stockfish build under any variant it knows
// (chess, selfcapture, freepawns, selfcapture-freepawns). The engine itself is
// the referee, so the script needs no rules of its own. Reports results, game
// length and how often the variant's special moves are actually played.
//
//   node engine/scripts/selfplay.js <variant> [games] [movetimeMs] [parallel] [seed]

const { Fsf, mulberry32 } = require("./lib");

function pieceAt(fen, sq) {
  const row = fen.split(" ")[0].split("/")[8 - +sq[1]];
  let file = 0;
  for (const ch of row) {
    if (/\d/.test(ch)) file += +ch;
    else if (file++ === sq.charCodeAt(0) - 97) return ch;
  }
  return null;
}
const isWhite = (p) => p === p.toUpperCase();

// What kind of special move, if any, is this?
function classify(fen, uci) {
  const mover = pieceAt(fen, uci.slice(0, 2));
  const target = pieceAt(fen, uci.slice(2, 4));
  const out = { mover: mover.toLowerCase() };
  if (target && isWhite(target) === isWhite(mover)) {
    out.self = target.toLowerCase();
  } else if (out.mover === "p" && !target) {
    const df = uci.charCodeAt(2) - uci.charCodeAt(0);
    const dr = (+uci[3] - +uci[1]) * (isWhite(mover) ? 1 : -1);
    if (df !== 0 && dr === 0) out.sideways = true;
    if (dr < 0) out.backward = true;
  }
  return out;
}

function insufficient(fen) {
  const pieces = fen.split(" ")[0].replace(/[\d/kK]/g, "");
  return pieces.length === 0 || (pieces.length === 1 && /[nNbB]/.test(pieces));
}

async function playGame(fsf, variant, movetime, rnd) {
  await fsf.variant(variant);
  const moves = [];
  const seen = new Map();
  const stats = { self: 0, kingEscapes: 0, sideways: 0, backward: 0, victims: {}, movers: {} };
  for (;;) {
    const pos = "startpos" + (moves.length ? " moves " + moves.join(" ") : "");
    const s = await fsf.state(pos);
    const f = s.fen.split(" ");
    const whiteToMove = f[1] === "w";
    const key = f.slice(0, 4).join(" ");
    seen.set(key, (seen.get(key) || 0) + 1);
    let end = null;
    if (!s.legal.length) end = s.inCheck ? [whiteToMove ? "black" : "white", "checkmate"] : ["draw", "stalemate"];
    else if (seen.get(key) >= 3) end = ["draw", "repetition"];
    else if (+f[4] >= 100) end = ["draw", "50 moves"];
    else if (insufficient(s.fen)) end = ["draw", "insufficient material"];
    else if (moves.length >= 600) end = ["draw", "300 moves played"];
    if (end) return { result: end[0], why: end[1], plies: moves.length, stats };

    if (moves.length < 4) {
      // Random opening, without self-captures
      const pool = s.legal.filter((m) => !classify(s.fen, m).self);
      moves.push(pool[Math.floor(rnd() * pool.length)]);
      continue;
    }
    const r = await fsf.go(pos, "movetime " + movetime);
    const c = classify(s.fen, r.best);
    if (c.self) {
      stats.self++;
      stats.victims[c.self] = (stats.victims[c.self] || 0) + 1;
      stats.movers[c.mover] = (stats.movers[c.mover] || 0) + 1;
      if (c.mover === "k" && s.inCheck) stats.kingEscapes++;
    }
    if (c.sideways) stats.sideways++;
    if (c.backward) stats.backward++;
    moves.push(r.best);
  }
}

async function main() {
  const variant = process.argv[2] || "selfcapture";
  const games = +(process.argv[3] || 20);
  const movetime = +(process.argv[4] || 50);
  const parallel = +(process.argv[5] || 4);
  const seed = +(process.argv[6] || 5);

  const done = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallel, games) }, async () => {
      const fsf = new Fsf();
      await fsf.init(variant, { Threads: 1, Hash: 32 });
      while (next < games) {
        const g = next++;
        done.push(await playGame(fsf, variant, movetime, mulberry32(seed * 1000 + g)));
      }
      fsf.quit();
    })
  );

  const count = (f) => done.filter(f).length;
  const sum = (f) => done.reduce((a, g) => a + f(g), 0);
  const merge = (k) => done.reduce((a, g) => (Object.entries(g.stats[k]).forEach(([p, n]) => (a[p] = (a[p] || 0) + n)), a), {});
  const ends = done.reduce((a, g) => ((a[g.why] = (a[g.why] || 0) + 1), a), {});
  const pct = (n) => Math.round((100 * n) / games) + "%";
  const lengths = done.map((g) => g.plies / 2).sort((a, b) => a - b);

  console.log(`${variant}: ${games} games at ${movetime} ms/move`);
  console.log(`  white wins ${pct(count((g) => g.result === "white"))}, black wins ${pct(count((g) => g.result === "black"))}, draws ${pct(count((g) => g.result === "draw"))}`);
  console.log(`  how games ended: ${JSON.stringify(ends)}`);
  console.log(`  length in moves: median ${Math.round(lengths[Math.floor(games / 2)])}, longest ${Math.round(lengths[games - 1])}`);
  const self = sum((g) => g.stats.self);
  if (self) {
    console.log(`  self-captures: ${(self / games).toFixed(1)} per game, in ${pct(count((g) => g.stats.self > 0))} of games`);
    console.log(`    capturing piece ${JSON.stringify(merge("movers"))}, captured piece ${JSON.stringify(merge("victims"))}`);
    console.log(`    king takes own piece to get out of check: ${sum((g) => g.stats.kingEscapes)}`);
  }
  const side = sum((g) => g.stats.sideways), back = sum((g) => g.stats.backward);
  if (side || back)
    console.log(`  pawn steps per game: ${(side / games).toFixed(1)} sideways, ${(back / games).toFixed(1)} backward`);
}

main().catch((e) => { console.error(e); process.exit(1); });
