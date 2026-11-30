// Web worker around the WebAssembly build of the engine (a patched
// Fairy-Stockfish, see SOURCE.md). The engine is single-threaded and every
// command runs to completion, so a search simply blocks this worker until the
// best move is known. Requests are answered in the order they arrive.
//
// Request:  { id, variant, position, movetime, depth, multipv, searchmoves, hash, skill }
//   variant      a variant from variants.ini, e.g. "selfcapture"
//   position     what follows "position" in UCI, e.g. "fen <fen>" or "startpos moves e2e4"
//   expect       optional: the FEN that 'position' must lead to, when it is
//                given as a start and moves; used instead if the two differ
//   movetime     thinking time in milliseconds
//   depth        optional search depth limit (with or instead of movetime)
//   multipv      optional number of lines to report (default 1)
//   searchmoves  optional list of moves to restrict the search to
//   hash         optional hash table size in MB (default 64)
//   skill        optional playing strength, the engine's "Skill Level" from
//                -20 (weakest) to 20 (full strength, the default). Below 20
//                the engine sometimes picks a weaker move on purpose.
// Reply:    { id, best, score, depth, pv, lines } or { id, error }
//   best      the move in UCI notation (e2e4, e7e8q), or null if there is none
//   score     { cp } or { mate } from the side to move's point of view
//   pv        the expected continuation, starting with the move played
//   lines     one { move, pv, score, depth } per reported line, best first

importScripts("fairy-stockfish.js");

let output = [];
let currentVariant = null;
let currentMultiPv = 1;
let currentHash = 64;
let currentSkill = 20;

const engineReady = (async () => {
  const [module, variants] = await Promise.all([
    FairyStockfish({ print: (line) => output.push(line), printErr: (line) => output.push(line) }),
    // Numbered with the page's files (tools/set-version.js): it holds piece
    // values as well as rules, so it changes more often than the engine
    fetch("variants.ini?v=11").then((r) => {
      if (!r.ok) throw new Error("variants.ini: HTTP " + r.status);
      return r.text();
    }),
  ]);
  module.FS.writeFile("/variants.ini", variants);
  const send = (cmd) => module.ccall("uci_command", null, ["string"], [cmd]);
  send("uci");
  send("setoption name VariantPath value /variants.ini");
  send("setoption name Hash value " + currentHash);
  return send;
})();

// Reads the engine's "info" and "bestmove" lines into a reply
function readOutput(lines) {
  const reply = { best: null, score: null, depth: 0, pv: [], lines: [] };
  const byRank = new Map();
  for (const line of lines) {
    let m;
    if ((m = /^info depth (\d+) .*?score (cp|mate) (-?\d+)( (?:upper|lower)bound)?(?:.*? pv (.*))?$/.exec(line))) {
      const rank = +(/ multipv (\d+)/.exec(line) || [0, 1])[1];
      const entry = { depth: +m[1], score: { [m[2]]: +m[3] }, pv: m[5] ? m[5].trim().split(/\s+/) : [], bound: !!m[4] };
      // Later lines replace earlier ones, but a score that is only a bound (the
      // search ran out of time inside an iteration) or a line without moves
      // never replaces a complete one
      if (!byRank.has(rank) || (!entry.bound && entry.pv.length)) byRank.set(rank, entry);
    } else if ((m = /^bestmove (\S+)/.exec(line))) {
      reply.best = m[1] === "(none)" ? null : m[1];
    }
  }
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  for (const rank of ranks) {
    const entry = byRank.get(rank);
    reply.lines.push({ move: entry.pv[0] || null, pv: entry.pv, score: entry.score, depth: entry.depth });
  }
  // Below full strength the move played need not be the engine's first line,
  // and it can even be a move the engine reported no line for. The reply's
  // 'pv' always starts with the move played.
  const first = reply.lines[0];
  const chosen = reply.lines.find((l) => l.move && l.move === reply.best);
  if (chosen) {
    reply.score = chosen.score;
    reply.depth = chosen.depth;
    reply.pv = chosen.pv;
  } else if (first) {
    reply.score = first.score;
    reply.depth = first.depth;
    reply.pv = reply.best ? [reply.best] : first.pv;
  }
  reply.lines = reply.lines.filter((l) => l.move);
  return reply;
}

onmessage = async (event) => {
  const { id, variant, position, expect, movetime, depth, multipv, searchmoves, hash, skill } = event.data;
  try {
    const send = await engineReady;
    const wantedSkill = Number.isFinite(skill) ? Math.max(-20, Math.min(20, Math.round(skill))) : 20;
    if (wantedSkill !== currentSkill) {
      send("setoption name Skill Level value " + wantedSkill);
      currentSkill = wantedSkill;
    }
    if (hash && hash !== currentHash) {
      send("setoption name Hash value " + hash);
      currentHash = hash;
    }
    if (variant !== currentVariant) {
      send("setoption name UCI_Variant value " + variant);
      send("ucinewgame");
      currentVariant = variant;
    }
    const wanted = Math.max(1, multipv | 0);
    if (wanted !== currentMultiPv) {
      send("setoption name MultiPV value " + wanted);
      currentMultiPv = wanted;
    }
    output = [];
    send("position " + position);
    if (expect) {
      // The position came as a game (a start and its moves), so that the
      // engine knows which positions have already occurred. The board it
      // arrives at must be the page's own; if not, the page's position is
      // used as it is.
      send("d");
      const shown = output.find((line) => line.startsWith("Fen: "));
      const board = (fen) => fen.trim().split(/\s+/).slice(0, 2).join(" ");
      if (!shown || board(shown.slice(5)) !== board(expect)) send("position fen " + expect);
      output = [];
    }
    let go = "go";
    if (depth) go += " depth " + (depth | 0);
    if (movetime || !depth) go += " movetime " + Math.max(10, movetime | 0);
    if (searchmoves && searchmoves.length) go += " searchmoves " + searchmoves.join(" ");
    send(go);

    postMessage({ id, ...readOutput(output) });
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};
