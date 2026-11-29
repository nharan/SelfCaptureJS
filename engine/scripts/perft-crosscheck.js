// Cross-checks the rules of the patched Fairy-Stockfish build against the
// reference JS engine (js/selfcapture.js) by comparing perft (legal move tree)
// counts, move by move, on many positions.
//
//   node engine/scripts/perft-crosscheck.js [randomPositions] [seed] [variant]
//
// variant: selfcapture (default) or selfcapture-freepawns. For the latter the
// free pawn rule is added to the JS engine in memory (see lib.js).
// FSF_BIN=fsf-selfcapture-debug selects another binary from engine/bin.

const { loadJsEngine, Fsf, mulberry32 } = require("./lib");

const NAMED = [
  ["startpos", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 4],
  ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 3],
  ["cpw-3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5],
  ["cpw-4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4],
  ["cpw-5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 3],
  ["cpw-6", "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 3],
  // smothered king: the only way out of check is to capture an own piece
  ["smothered", "6rk/6pp/8/8/8/8/5n2/7K w - - 0 1", 4],
  ["smothered-2", "6rk/5Npp/8/8/8/8/8/K7 b - - 0 1", 4],
  // promotions that capture own pieces
  ["self-promo", "1N1R4/2P3k1/8/8/8/8/K4p2/4r1b1 w - - 0 1", 4],
  ["self-promo-b", "1N1R4/2P3k1/8/8/8/8/K4p2/4r1b1 b - - 0 1", 4],
  // en passant, castling rights lost by capturing the own rook
  ["ep", "rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 2", 4],
  ["castle-rook", "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1", 4],
  ["castle-pieces", "r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R b KQkq - 0 1", 4],
  // pins through own pieces
  ["pins", "4k3/8/8/8/1b6/2N5/3P4/R3K2r w Q - 0 1", 4],
  // capturing the own piece that would otherwise give a discovered check
  ["discovered-pawn", "8/8/8/8/8/B7/1P6/2k4K w - - 0 1", 5],
  ["discovered-king", "7k/8/8/8/8/8/1K6/Q7 w - - 0 1", 5],
];

// Positions aimed at the free pawn rule
const NAMED_FREEPAWNS = [
  // pawns standing on their own back rank
  ["pawn-back-rank", "4k1p1/8/8/8/8/8/8/1P2K3 w - - 0 1", 5],
  // a pawn pinned along a rank may still step sideways along the pin
  ["pawn-rank-pin", "4k3/8/8/8/K1P4r/8/8/8 w - - 0 1", 5],
  // a sideways pawn step that discovers a check
  ["pawn-discovers", "4k3/8/8/8/4P3/8/8/4R1K1 w - - 0 1", 5],
  // double step, en passant, and stepping back to double step again
  ["pawn-ep", "4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1", 6],
  // promotions next to sideways steps on the seventh rank
  ["pawn-promo", "1r2k3/P7/8/8/8/8/7p/4K3 w - - 0 1", 5],
];

function randomPositions(js, count, seed) {
  const rnd = mulberry32(seed);
  const fens = new Set();
  const played = { self: 0, freeStep: 0 };
  while (fens.size < count) {
    js.reset();
    const plies = 4 + Math.floor(rnd() * 90);
    for (let i = 0; i < plies; ++i) {
      const legal = js.__t.legal();
      if (!legal.length) break;
      // Bias the walk towards the variant's special moves so that they are well covered
      let pool = legal;
      const r = rnd();
      const self = legal.filter((x) => x.self);
      const free = legal.filter((x) => x.freeStep);
      if (r < 0.3 && self.length) pool = self;
      else if (r < 0.55 && free.length) pool = free;
      const pick = pool[Math.floor(rnd() * pool.length)];
      if (pick.self) played.self++;
      if (pick.freeStep) played.freeStep++;
      js.__t.make(pick.m);
    }
    if (js.__t.legal().length) fens.add(js.__t.fen());
  }
  return { fens: [...fens], played };
}

async function main() {
  const count = +(process.argv[2] || 300);
  const seed = +(process.argv[3] || 20261129);
  const variant = process.argv[4] || "selfcapture";
  const freePawns = variant === "selfcapture-freepawns";
  if (!freePawns && variant !== "selfcapture") throw new Error("no JS reference for variant " + variant);
  const js = loadJsEngine({ freePawns });
  const fsf = new Fsf();
  await fsf.init(variant);

  const { fens, played } = randomPositions(js, count, seed);
  const named = freePawns ? NAMED.concat(NAMED_FREEPAWNS) : NAMED;
  const tests = named.map(([name, fen, depth]) => ({ name, fen, depth })).concat(
    fens.map((fen, i) => ({ name: "random-" + i, fen, depth: 3 }))
  );

  let failures = 0;
  let nodes = 0;
  const roots = { self: 0, freeStep: 0 };
  for (const t of tests) {
    js.setFEN(t.fen);
    const legal = js.__t.legal();
    if (legal.some((x) => x.self)) roots.self++;
    if (legal.some((x) => x.freeStep)) roots.freeStep++;
    const a = js.__t.divide(t.depth);
    const b = await fsf.divide(t.fen, t.depth);
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const diff = [...keys].filter((k) => a[k] !== b[k]);
    nodes += Object.values(a).reduce((x, y) => x + y, 0);
    if (diff.length) {
      failures++;
      console.log(`MISMATCH ${t.name}  depth ${t.depth}\n  ${t.fen}`);
      for (const k of diff.slice(0, 12)) console.log(`    ${k}: js=${a[k]} fsf=${b[k]}`);
    }
  }
  fsf.quit();
  console.log(
    `${variant}: ${tests.length} positions, ${nodes} nodes compared, ${failures} mismatches\n` +
      `  positions with a legal self-capture at the root: ${roots.self}` +
      (freePawns ? `, with a sideways or backward pawn step: ${roots.freeStep}` : "") +
      `\n  played while generating them: ${played.self} self-captures` +
      (freePawns ? `, ${played.freeStep} sideways or backward pawn steps` : "")
  );
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
