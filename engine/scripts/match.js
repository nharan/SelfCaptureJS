// Plays the patched Fairy-Stockfish build against the reference JS engine
// (js/selfcapture.js, fixed depth 4 as on the website) under self-capture
// rules. Every random opening is played twice with colours swapped.
//
//   node engine/scripts/match.js [openings] [fsfMovetimeMs] [seed]
//
// FSF_OPTIONS='{"Skill Level":-10}' sets engine options, e.g. to measure how
// strong a difficulty level of the website is against the old opponent.

const { loadJsEngine, Fsf, mulberry32 } = require("./lib");

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

async function main() {
  const openings = +(process.argv[2] || 6);
  const movetime = +(process.argv[3] || 100);
  const rnd = mulberry32(+(process.argv[4] || 99));
  const js = loadJsEngine();
  const fsf = new Fsf();
  const extra = process.env.FSF_OPTIONS ? JSON.parse(process.env.FSF_OPTIONS) : {};
  await fsf.init("selfcapture", { Threads: 1, Hash: 64, ...extra });
  if (process.env.FSF_OPTIONS) console.log("engine options: " + process.env.FSF_OPTIONS);

  const score = { fsf: 0, js: 0, draw: 0 };
  const selfCaps = { fsf: 0, js: 0 };
  let jsMs = 0, jsMoves = 0, game = 0;

  for (let o = 0; o < openings; ++o) {
    // Random 4-ply opening without self-captures
    js.setFEN(START);
    const opening = [];
    for (let i = 0; i < 4; ++i) {
      const legal = js.__t.legal().filter((x) => !x.self);
      const pick = legal[Math.floor(rnd() * legal.length)];
      opening.push(pick.uci);
      js.__t.make(pick.m);
    }

    for (const fsfWhite of [true, false]) {
      game++;
      await fsf.variant("selfcapture");
      js.setFEN(START);
      const moves = [];
      const seen = new Map();
      let halfmove = 0, result = null, why = "";

      const play = (uci, who) => {
        const mv = js.__t.legal().find((x) => x.uci === uci);
        if (!mv) throw new Error(`${who} played ${uci}, which the JS rules reject: ${js.__t.fen()}`);
        if (mv.self && who) selfCaps[who]++;
        halfmove = mv.zeroing ? 0 : halfmove + 1;
        js.__t.make(mv.m);
        moves.push(uci);
      };
      for (const m of opening) play(m, null);

      while (!result) {
        const whiteToMove = moves.length % 2 === 0;
        const status = js.gameStatus();
        const key = js.__t.fen().split(" ").slice(0, 4).join(" ");
        seen.set(key, (seen.get(key) || 0) + 1);
        if (!js.__t.legal().length) {
          if (status.check) { result = whiteToMove === fsfWhite ? "js" : "fsf"; why = "checkmate"; }
          else { result = "draw"; why = "stalemate"; }
        } else if (seen.get(key) >= 3) { result = "draw"; why = "repetition"; }
        else if (halfmove >= 100) { result = "draw"; why = "50 moves"; }
        else if (moves.length >= 400) { result = "draw"; why = "length"; }
        if (result) break;

        if (whiteToMove === fsfWhite) {
          const r = await fsf.go("startpos moves " + moves.join(" "), "movetime " + movetime);
          play(r.best, "fsf");
        } else {
          const t0 = Date.now();
          const best = js.__t.best();
          jsMs += Date.now() - t0;
          jsMoves++;
          play(best, "js");
        }
      }
      score[result]++;
      console.log(
        `game ${game}: ${opening.join(" ")} | FSF ${fsfWhite ? "white" : "black"} | ` +
          `${result === "draw" ? "draw" : result.toUpperCase() + " wins"} by ${why} in ${Math.ceil(moves.length / 2)} moves`
      );
    }
  }
  fsf.quit();
  console.log(
    `\nFairy-Stockfish (${movetime} ms/move, 1 thread) ${score.fsf} - ${score.js} JS engine (depth 4, ` +
      `${Math.round(jsMs / Math.max(jsMoves, 1))} ms/move avg), ${score.draw} draws`
  );
  console.log(`self-captures played: Fairy-Stockfish ${selfCaps.fsf}, JS engine ${selfCaps.js}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
