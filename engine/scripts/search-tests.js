// Tactical tests: positions where the outcome depends on the search seeing
// the variant's special moves. Each position is searched under the variant's
// rules and, for contrast, under a second rule set with the same binary.
//
//   node engine/scripts/search-tests.js [depth]

const { Fsf } = require("./lib");

const fmt = (s) => (!s ? "-" : "mate" in s ? `mate ${s.mate}` : `cp ${s.cp}`);
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const TESTS = [
  // ---- self-capture
  {
    name: "smothered mate is not mate: the king takes its own piece",
    fen: "6rk/5Npp/8/8/8/8/8/K7 b - - 0 1",
    rules: ["selfcapture", "chess"],
    expect: (r) => ["h8g8", "h8g7", "h8h7"].includes(r.best),
    contrast: (r) => r.best === "(none)" && r.score.mate === 0,
  },
  {
    name: "back-rank mate is not mate: the king takes its own pawn",
    fen: "6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1",
    rules: ["selfcapture", "chess"],
    expect: (r) => !("mate" in r.score),
    contrast: (r) => r.score.mate === 1 && r.best === "d1d8",
  },
  {
    name: "mate in 1 by capturing the own knight that blocks the rook",
    fen: "4N2k/6pp/8/8/8/3B4/1B6/4R1K1 w - - 0 1",
    rules: ["selfcapture", "chess"],
    expect: (r) => r.score.mate === 1 && r.best === "e1e8",
    contrast: (r) => r.score.mate !== 1,
  },
  {
    name: "promotion by capturing the own bishop",
    fen: "1nB5/1P4k1/8/8/8/8/1r4PP/6K1 w - - 0 1",
    rules: ["selfcapture", "chess"],
    expect: (r) => r.best === "b7c8q",
    contrast: (r) => r.best !== "b7c8q",
  },
  {
    name: "start position, self-capture: no nonsense",
    fen: START,
    rules: ["selfcapture", "chess"],
    expect: (r) => "cp" in r.score && Math.abs(r.score.cp) < 150,
    contrast: (r) => "cp" in r.score && Math.abs(r.score.cp) < 150,
  },
  // ---- free pawns (on top of self-capture)
  {
    // White to move has lost the opposition, a textbook draw. A free pawn can
    // always step sideways or backwards to pass the move, which wins.
    name: "king and pawn ending: spare pawn steps turn a textbook draw into a win",
    fen: "8/3k4/8/3K4/3P4/8/8/8 w - - 0 1",
    rules: ["selfcapture-freepawns", "selfcapture"],
    expect: (r) => ("mate" in r.score ? r.score.mate > 0 : r.score.cp > 300),
    contrast: (r) => "cp" in r.score && Math.abs(r.score.cp) < 50,
  },
  {
    name: "a pawn blocked by an enemy pawn is not stuck: both sides can sidestep",
    fen: "4k3/8/8/3p4/3P4/8/8/4K3 w - - 0 1",
    rules: ["selfcapture-freepawns", "selfcapture"],
    expect: (r) => "cp" in r.score && Math.abs(r.score.cp) < 200,
    contrast: (r) => "cp" in r.score && Math.abs(r.score.cp) < 200,
  },
  {
    name: "start position, both rules: no nonsense",
    fen: START,
    rules: ["selfcapture-freepawns", "freepawns"],
    expect: (r) => "cp" in r.score && Math.abs(r.score.cp) < 150,
    contrast: (r) => "cp" in r.score && Math.abs(r.score.cp) < 150,
  },
];

async function main() {
  const depth = +(process.argv[2] || 16);
  const fsf = new Fsf();
  await fsf.init("selfcapture", { Threads: 1, Hash: 64 });
  let failures = 0;

  // Rule check: free pawn steps are reversible and must not reset the
  // 50-move counter, captures still do.
  await fsf.variant("selfcapture-freepawns");
  const quiet = await fsf.state("startpos moves e2e3 e7e6 e3e2 e6e7 e2e4 a7a6 e4e5 d7d5");
  const capture = await fsf.state("startpos moves e2e3 e7e6 e3e2 e6e7 e2e4 d7d5 e4d5");
  const clock = (s) => +s.fen.split(" ")[4];
  const okClock = clock(quiet) === 8 && clock(capture) === 0;
  if (!okClock) failures++;
  console.log(`${okClock ? "PASS" : "FAIL"}  50-move counter: ${clock(quiet)} after 8 pawn steps, ${clock(capture)} after a capture`);

  for (const t of TESTS) {
    await fsf.variant(t.rules[0]);
    const a = await fsf.go("fen " + t.fen, "depth " + depth);
    await fsf.variant(t.rules[1]);
    const b = await fsf.go("fen " + t.fen, "depth " + depth);
    const okA = t.expect(a);
    const okB = t.contrast(b);
    if (!okA || !okB) failures++;
    const line = (rules, r, ok) =>
      `      ${(rules + ":").padEnd(23)} ${r.best.padEnd(7)} ${fmt(r.score).padEnd(9)} pv ${r.pv.slice(0, 6).join(" ")}${ok ? "" : "   <-- unexpected"}`;
    console.log(`${okA && okB ? "PASS" : "FAIL"}  ${t.name}`);
    console.log(line(t.rules[0], a, okA));
    console.log(line(t.rules[1], b, okB));
  }
  fsf.quit();
  console.log(`${TESTS.length + 1 - failures}/${TESTS.length + 1} passed at depth ${depth}`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
