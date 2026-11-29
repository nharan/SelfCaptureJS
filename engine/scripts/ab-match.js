// Plays two builds of the engine (from engine/bin) against each other under
// one variant. Every random opening is played twice with colours swapped.
//
//   node engine/scripts/ab-match.js <binA> <binB> <variant> [openings] [movetimeMs] [parallel] [seed]

const { Fsf, mulberry32 } = require("./lib");

function insufficient(fen) {
  const pieces = fen.split(" ")[0].replace(/[\d/kK]/g, "");
  return pieces.length === 0 || (pieces.length === 1 && /[nNbB]/.test(pieces));
}

// Returns "white", "black" or "draw"
async function playGame(white, black, variant, movetime, opening) {
  await white.variant(variant);
  await black.variant(variant);
  const moves = opening.slice();
  const seen = new Map();
  for (;;) {
    const pos = "startpos" + (moves.length ? " moves " + moves.join(" ") : "");
    const toMove = moves.length % 2 === 0 ? white : black;
    const s = await toMove.state(pos);
    const f = s.fen.split(" ");
    const key = f.slice(0, 4).join(" ");
    seen.set(key, (seen.get(key) || 0) + 1);
    if (!s.legal.length) return s.inCheck ? (f[1] === "w" ? "black" : "white") : "draw";
    if (seen.get(key) >= 3 || +f[4] >= 100 || insufficient(s.fen) || moves.length >= 600) return "draw";
    moves.push((await toMove.go(pos, "movetime " + movetime)).best);
  }
}

async function main() {
  const [binA, binB, variant] = process.argv.slice(2, 5);
  const openings = +(process.argv[5] || 20);
  const movetime = +(process.argv[6] || 50);
  const parallel = +(process.argv[7] || 6);
  const seed = +(process.argv[8] || 3);
  const score = { a: 0, b: 0, draw: 0 };
  let next = 0;

  await Promise.all(
    Array.from({ length: Math.min(parallel, openings) }, async () => {
      const a = new Fsf(binA), b = new Fsf(binB);
      await a.init(variant, { Threads: 1, Hash: 32 });
      await b.init(variant, { Threads: 1, Hash: 32 });
      while (next < openings) {
        const rnd = mulberry32(seed * 1000 + next++);
        // Random 4-ply opening
        const opening = [];
        for (let i = 0; i < 4; ++i) {
          const s = await a.state("startpos" + (opening.length ? " moves " + opening.join(" ") : ""));
          opening.push(s.legal[Math.floor(rnd() * s.legal.length)]);
        }
        for (const aWhite of [true, false]) {
          const r = await playGame(aWhite ? a : b, aWhite ? b : a, variant, movetime, opening);
          if (r === "draw") score.draw++;
          else if ((r === "white") === aWhite) score.a++;
          else score.b++;
        }
      }
      a.quit();
      b.quit();
    })
  );
  const n = score.a + score.b + score.draw;
  console.log(`${variant}, ${n} games at ${movetime} ms/move: ${binA} ${score.a} - ${score.b} ${binB}, ${score.draw} draws ` +
    `(${binA} scored ${((100 * (score.a + score.draw / 2)) / n).toFixed(0)}%)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
