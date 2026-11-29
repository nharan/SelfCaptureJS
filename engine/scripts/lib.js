// Shared helpers for the engine test scripts: a UCI driver for the patched
// Fairy-Stockfish build (run through WSL) and a loader for the reference JS
// engine (js/selfcapture.js).

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const readline = require("readline");

const ROOT = path.join(__dirname, "..", "..");
const toWsl = (p) => "/mnt/" + p[0].toLowerCase() + p.slice(2).replace(/\\/g, "/");
const VARIANTS = toWsl(path.join(ROOT, "engine", "selfcapture.ini"));

// The free pawn rule (see engine/selfcapture.ini), written independently of the
// Fairy-Stockfish configuration so that the two can be checked against each
// other: extra quiet pawn steps sideways and backwards in the JS generator.
function addFreePawns(src) {
  const a = src.indexOf("function GenerateMoves() {");
  const b = src.indexOf("function GenerateCaptures() {");
  if (a < 0 || b < a) throw new Error("could not find the JS move generator");
  const step = (d) =>
    `if (GameBoard.pieces[sq + (${d})] == PIECES.EMPTY) AddQuietMove(MOVE(sq, sq + (${d}), PIECES.EMPTY, PIECES.EMPTY, 0));\n`;
  let gen = src.slice(a, b);
  const white = "if (isSqOffBoard(sq + 9) == false) {";
  const black = "if (isSqOffBoard(sq - 9) == false) {";
  if (!gen.includes(white) || !gen.includes(black)) throw new Error("could not patch the JS pawn moves");
  gen = gen.replace(white, step(-1) + step(1) + step(-10) + white);
  gen = gen.replace(black, step(-1) + step(1) + step(10) + black);
  return src.slice(0, a) + gen + src.slice(b);
}

// The JS engine file is never modified; a few of its internals are exposed,
// and optionally the free pawn rule is added, by patching the source text in
// memory only.
function loadJsEngine({ freePawns = false } = {}) {
  let src = fs.readFileSync(path.join(ROOT, "js", "selfcapture.js"), "utf8");
  if (freePawns) src = addFreePawns(src);
  const hook = `return {
    __t: {
      perft(d) { perft_leafNodes = 0; Perft(d); return perft_leafNodes; },
      divide(d) {
        const out = {};
        for (const m of this.pseudo()) {
          if (MakeMove(m) == false) continue;
          perft_leafNodes = 0;
          Perft(d - 1);
          TakeMove();
          out[PrMove(m)] = perft_leafNodes;
        }
        return out;
      },
      pseudo() {
        GenerateMoves();
        const list = [];
        for (let i = GameBoard.moveListStart[GameBoard.ply]; i < GameBoard.moveListStart[GameBoard.ply + 1]; ++i)
          list.push(GameBoard.moveList[i]);
        return list;
      },
      legal() {
        const out = [];
        for (const m of this.pseudo()) {
          if (MakeMove(m) == false) continue;
          TakeMove();
          const cap = CAPTURED(m);
          const pawn = PiecePawn[GameBoard.pieces[fromSQ(m)]] == true;
          const fwd = (toSQ(m) - fromSQ(m)) * (GameBoard.side == COLOURS.WHITE ? 1 : -1);
          out.push({
            m,
            uci: PrMove(m),
            self: cap != PIECES.EMPTY && PieceCol[cap] == GameBoard.side,
            zeroing: cap != PIECES.EMPTY || (m & MFLAGEP) != 0 || pawn,
            // a pawn step that standard chess does not have
            freeStep: pawn && cap == PIECES.EMPTY && (m & MFLAGEP) == 0 && fwd != 10 && fwd != 20,
          });
        }
        return out;
      },
      // Plays a game move; the search ply is reset like the engine's own search does
      make(m) { const ok = MakeMove(m); GameBoard.ply = 0; return ok; },
      best() { const m = PrMove(getBestMove()); GameBoard.ply = 0; return m; },
      // GenerateFEN() with single spaces between the fields
      fen() {
        return GenerateFEN().split(" ").filter((s) => s.length).join(" ");
      },
    },
    getFEN: GenerateFEN,`;
  const patched = src.replace(/return \{\s*getFEN: GenerateFEN,/, () => hook);
  if (patched === src) throw new Error("could not hook the JS engine");
  const quiet = { log() {} };
  return new Function("console", patched + "\nreturn engine;")(quiet)();
}

class Fsf {
  constructor(bin = process.env.FSF_BIN || "fsf-selfcapture") {
    this.variantsPath = VARIANTS;
    if (bin === null) return; // see WasmFsf
    const exe = toWsl(path.join(ROOT, "engine", "bin", bin));
    this.proc = spawn("wsl.exe", ["--", exe], { stdio: ["pipe", "pipe", "inherit"] });
    this.rl = readline.createInterface({ input: this.proc.stdout });
    this.quitting = false;
    this.last = "";
    this.proc.on("exit", (code) => {
      if (this.quitting) return;
      console.log(`ENGINE DIED (exit ${code}) while handling: ${this.last}`);
      process.exit(2);
    });
    this.waiters = [];
    this.lines = [];
    this.rl.on("line", (line) => {
      this.lines.push(line);
      if (this.waiters.length && this.waiters[0].test(line)) {
        const w = this.waiters.shift();
        const got = this.lines;
        this.lines = [];
        w.resolve(got);
      }
    });
  }
  send(cmd) {
    if (cmd.startsWith("position")) this.last = cmd;
    this.proc.stdin.write(cmd + "\n");
  }
  until(test) {
    return new Promise((resolve) => this.waiters.push({ test, resolve }));
  }
  async init(variant = "selfcapture", options = {}) {
    this.send("uci");
    await this.until((l) => l === "uciok");
    this.send("setoption name VariantPath value " + this.variantsPath);
    for (const [k, v] of Object.entries(options)) this.send(`setoption name ${k} value ${v}`);
    await this.variant(variant);
  }
  async variant(variant) {
    this.send("setoption name UCI_Variant value " + variant);
    this.send("ucinewgame");
    this.send("isready");
    await this.until((l) => l === "readyok");
  }
  async divide(fen, depth) {
    this.send(`position fen ${fen}`);
    this.send(`go perft ${depth}`);
    const lines = await this.until((l) => l.startsWith("Nodes searched"));
    const out = {};
    for (const l of lines) {
      const m = /^([a-h][1-8][a-h][1-8][a-z]?): (\d+)$/.exec(l);
      if (m) out[m[1]] = +m[2];
    }
    return out;
  }
  // Returns the engine's view of a position: { fen, inCheck, legal: [uci moves] }
  async state(position) {
    this.send("position " + position);
    this.send("d");
    const board = await this.until((l) => l.startsWith("Checkers:"));
    this.send("go perft 1");
    const perft = await this.until((l) => l.startsWith("Nodes searched"));
    const legal = [];
    for (const l of perft) {
      const m = /^([a-h][1-8][a-h][1-8][a-z]?): 1$/.exec(l);
      if (m) legal.push(m[1]);
    }
    return {
      fen: board.find((l) => l.startsWith("Fen: ")).slice(5),
      inCheck: board[board.length - 1].trim() !== "Checkers:",
      legal,
    };
  }
  // Runs a search and returns { best, score: {cp}|{mate}, depth, pv }
  async go(position, limits) {
    this.send("position " + position);
    this.send("go " + limits);
    const lines = await this.until((l) => l.startsWith("bestmove"));
    const res = { best: lines[lines.length - 1].split(" ")[1], score: null, depth: 0, pv: [] };
    for (const l of lines) {
      const m = /^info depth (\d+) .*?score (cp|mate) (-?\d+)(?: (?:upper|lower)bound)?.*? pv (.*)$/.exec(l);
      if (m) {
        res.depth = +m[1];
        res.score = { [m[2]]: +m[3] };
        res.pv = m[4].trim().split(" ");
      } else {
        const z = /^info depth 0 score (cp|mate) (-?\d+)/.exec(l);
        if (z) res.score = { [z[1]]: +z[2] };
      }
    }
    return res;
  }
  quit() {
    this.quitting = true;
    this.send("quit");
  }
}

// The same driver for the WebAssembly build (js/engine/fairy-stockfish.js),
// loaded into this Node process. Every command runs to completion inside
// send(), so its output is already there when until() looks for it.
class WasmFsf extends Fsf {
  constructor() {
    super(null);
    this.lines = [];
  }
  async init(variant = "selfcapture", options = {}) {
    const factory = require(path.join(ROOT, "js", "engine", "fairy-stockfish.js"));
    this.mod = await factory({ print: (l) => this.lines.push(l), printErr: (l) => console.error(l) });
    this.mod.FS.writeFile("/variants.ini", fs.readFileSync(path.join(ROOT, "engine", "selfcapture.ini")));
    this.variantsPath = "/variants.ini";
    return super.init(variant, options);
  }
  send(cmd) {
    this.mod.ccall("uci_command", null, ["string"], [cmd]);
  }
  until(test) {
    const i = this.lines.findIndex(test);
    if (i < 0) throw new Error("expected engine output is missing; got:\n" + this.lines.join("\n"));
    return Promise.resolve(this.lines.splice(0, i + 1));
  }
  quit() {}
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FSF_WASM=1 runs the test scripts against the WebAssembly build
module.exports = { ROOT, loadJsEngine, Fsf: process.env.FSF_WASM ? WasmFsf : Fsf, mulberry32 };
