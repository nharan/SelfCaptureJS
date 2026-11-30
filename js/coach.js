// The coach: explains moves of Self-Capture Chess in plain words.
//
// This file has no page code in it. It keeps its own small board model (the
// moves it replays come from the engine, so it needs no legality check), turns
// engine lines into sentences, and asks the engine through the object it is
// given: { analyse(fen, { movetime, multipv, searchmoves }) -> { lines } }.
//
// Every claim about material is counted along the engine's own line, and is
// only made when the engine's score agrees with it.

const FILES = "abcdefgh";
export const NAMES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0, Q: 8 };

// Losing this much winning chance is an inaccuracy, a mistake, a blunder
export const INACCURACY = 0.06;
export const MISTAKE = 0.12;
export const BLUNDER = 0.2;

const typeOf = (pc) => pc.toLowerCase();
const colorOf = (pc) => (pc === pc.toUpperCase() ? "w" : "b");
const other = (c) => (c === "w" ? "b" : "w");
export const sideName = (c) => (c === "w" ? "White" : "Black");
const fileOf = (sq) => FILES.indexOf(sq[0]);
const rankOf = (sq) => +sq[1] - 1;
const square = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? FILES[f] + (r + 1) : null);
const capitalize = (s) => s[0].toUpperCase() + s.slice(1);

/* ---------- board model ---------- */

export function parseFen(fen) {
  const [placement, turn = "w", castling = "-", ep = "-", half = "0", full = "1"] = fen.trim().split(/\s+/);
  const squares = {};
  placement.split("/").forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") f += +ch;
      else {
        squares[square(f, 7 - i)] = ch;
        f++;
      }
    }
  });
  return { squares, turn, castling, ep, half: +half || 0, full: +full || 1 };
}

export function toFen(pos) {
  const rows = [];
  for (let r = 7; r >= 0; r--) {
    let row = "";
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const pc = pos.squares[square(f, r)];
      if (!pc) empty++;
      else {
        if (empty) row += empty;
        empty = 0;
        row += pc;
      }
    }
    rows.push(row + (empty || ""));
  }
  return `${rows.join("/")} ${pos.turn} ${pos.castling || "-"} ${pos.ep || "-"} ${pos.half} ${pos.full}`;
}

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// The squares the piece on 'sq' attacks. A line piece attacks up to and
// including the first occupied square, whichever side stands there: in this
// game it may take a piece of its own side too.
export function attacksFrom(pos, sq) {
  const pc = pos.squares[sq];
  if (!pc) return [];
  const f = fileOf(sq);
  const r = rankOf(sq);
  const out = [];
  const step = (list) => {
    for (const [df, dr] of list) {
      const s = square(f + df, r + dr);
      if (s) out.push(s);
    }
  };
  const slide = (list) => {
    for (const [df, dr] of list) {
      for (let i = 1; ; i++) {
        const s = square(f + df * i, r + dr * i);
        if (!s) break;
        out.push(s);
        if (pos.squares[s]) break;
      }
    }
  };
  switch (typeOf(pc)) {
    case "p": step(colorOf(pc) === "w" ? [[-1, 1], [1, 1]] : [[-1, -1], [1, -1]]); break;
    case "n": step(KNIGHT); break;
    case "k": step([...DIAG, ...ORTH]); break;
    case "b": slide(DIAG); break;
    case "r": slide(ORTH); break;
    case "q": slide([...DIAG, ...ORTH]); break;
  }
  return out;
}

// The squares of the pieces of 'color' that attack 'target'
export function attackersOf(pos, target, color) {
  const out = [];
  for (const sq in pos.squares) {
    if (sq !== target && colorOf(pos.squares[sq]) === color && attacksFrom(pos, sq).includes(target)) out.push(sq);
  }
  return out;
}

function kingSquare(pos, color) {
  const king = color === "w" ? "K" : "k";
  for (const sq in pos.squares) if (pos.squares[sq] === king) return sq;
  return null;
}

export function inCheck(pos, color) {
  const sq = kingSquare(pos, color);
  return !!sq && attackersOf(pos, sq, other(color)).length > 0;
}

// Plays a move given in engine notation (e2e4, e7e8q). Returns the new
// position and what happened, or null if there is no piece to move.
export function applyMove(pos, uci) {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  const promo = uci[4] || null;
  const squares = { ...pos.squares };
  const piece = squares[from];
  if (!piece) return null;
  const color = colorOf(piece);
  const type = typeOf(piece);
  let capturedPiece = squares[to] || null;
  let capturedSq = capturedPiece ? to : null;
  let castle = null;
  let enPassant = false;

  if (type === "k" && Math.abs(fileOf(to) - fileOf(from)) === 2) {
    castle = fileOf(to) > fileOf(from) ? "k" : "q";
    const rank = from[1];
    const rookFrom = (castle === "k" ? "h" : "a") + rank;
    const rookTo = (castle === "k" ? "f" : "d") + rank;
    squares[rookTo] = squares[rookFrom];
    delete squares[rookFrom];
  } else if (type === "p" && fileOf(from) !== fileOf(to) && rankOf(from) !== rankOf(to) && !capturedPiece) {
    // A diagonal pawn move to an empty square. (A sideways step, which the
    // free pawn rule allows, stays on its rank and takes nothing.)
    enPassant = true;
    capturedSq = to[0] + from[1];
    capturedPiece = squares[capturedSq] || null;
    delete squares[capturedSq];
  }

  delete squares[from];
  squares[to] = promo ? (color === "w" ? promo.toUpperCase() : promo.toLowerCase()) : piece;

  let castling = pos.castling === "-" ? "" : pos.castling;
  const drop = (letters) => {
    for (const l of letters) castling = castling.replace(l, "");
  };
  if (type === "k") drop(color === "w" ? "KQ" : "kq");
  for (const sq of [from, to]) {
    if (sq === "a1") drop("Q");
    if (sq === "h1") drop("K");
    if (sq === "a8") drop("q");
    if (sq === "h8") drop("k");
  }
  const doublePush = type === "p" && Math.abs(rankOf(to) - rankOf(from)) === 2;
  // A pawn step that normal chess does not have: sideways or backwards
  let freeStep = null;
  if (type === "p" && !capturedPiece) {
    const forward = (rankOf(to) - rankOf(from)) * (color === "w" ? 1 : -1);
    if (forward === 0) freeStep = "sideways";
    else if (forward < 0) freeStep = "back";
  }
  const next = {
    squares,
    turn: other(color),
    castling: castling || "-",
    ep: doublePush ? from[0] + (color === "w" ? "3" : "6") : "-",
    half: type === "p" || capturedPiece ? 0 : pos.half + 1,
    full: pos.full + (color === "b" ? 1 : 0),
  };
  const move = {
    uci, from, to, piece, type, color,
    captured: capturedPiece ? typeOf(capturedPiece) : null,
    capturedColor: capturedPiece ? colorOf(capturedPiece) : null,
    capturedSq,
    own: !!capturedPiece && colorOf(capturedPiece) === color,
    castle, enPassant, promotion: promo, freeStep,
    check: inCheck(next, other(color)),
  };
  return { pos: next, move };
}

/* ---------- notation and wording ---------- */

// The move in short chess notation, for showing a line of moves
export function san(pos, uci) {
  const step = applyMove(pos, uci);
  if (!step) return uci;
  const m = step.move;
  let text;
  if (m.castle) text = m.castle === "k" ? "O-O" : "O-O-O";
  else if (m.freeStep) text = m.from + "-" + m.to;
  else if (m.type === "p") {
    text = (m.captured ? m.from[0] + "x" : "") + m.to + (m.promotion ? "=" + m.promotion.toUpperCase() : "");
  } else {
    const rivals = [];
    for (const sq in pos.squares) {
      if (sq !== m.from && pos.squares[sq] === m.piece && attacksFrom(pos, sq).includes(m.to)) rivals.push(sq);
    }
    let from = "";
    if (rivals.length) {
      if (!rivals.some((sq) => sq[0] === m.from[0])) from = m.from[0];
      else if (!rivals.some((sq) => sq[1] === m.from[1])) from = m.from[1];
      else from = m.from;
    }
    text = m.type.toUpperCase() + from + (m.captured ? "x" : "") + m.to;
  }
  return text + (m.check ? "+" : "");
}

// "12. O-O cxb3 13. axb3" for the first 'plies' moves of a line
export function lineText(pos, pv, plies = 6) {
  const parts = [];
  let cur = pos;
  for (let i = 0; i < pv.length && i < plies; i++) {
    const step = applyMove(cur, pv[i]);
    if (!step) break;
    if (cur.turn === "w") parts.push(cur.full + ".");
    else if (i === 0) parts.push(cur.full + "...");
    parts.push(san(cur, pv[i]));
    cur = step.pos;
  }
  return parts.join(" ");
}

// "bishop takes c2", "pawn to d6", "pawn sideways to d4", "castling"
export function phrase(m) {
  if (m.castle) return "castling";
  if (m.captured) return `${NAMES[m.type]} takes ${m.to}`;
  if (m.freeStep) return `pawn ${m.freeStep} to ${m.to}`;
  return `${NAMES[m.type]} to ${m.to}`;
}

const NUMBER_WORDS = ["no", "a", "two", "three", "four", "five", "six", "seven", "eight"];

// ['b', 'p', 'p'] -> "a bishop and two pawns"
function listPieces(types) {
  const order = ["Q", "q", "r", "b", "n", "p"];
  const parts = [];
  for (const t of order) {
    const n = types.filter((x) => x === t).length;
    if (!n) continue;
    const name = t === "Q" ? "new queen" : NAMES[t];
    parts.push(`${NUMBER_WORDS[n] || n} ${name}${n > 1 ? "s" : ""}`);
  }
  if (parts.length <= 1) return parts[0] || "nothing";
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}

const worth = (types) => types.reduce((sum, t) => sum + VALUE[t], 0);

// Pieces of the same kind lost and won cancel out
function settle(lost, won) {
  const l = [...lost];
  const w = [...won];
  for (let i = l.length - 1; i >= 0; i--) {
    const j = w.indexOf(l[i]);
    if (j >= 0) {
      w.splice(j, 1);
      l.splice(i, 1);
    }
  }
  return { lost: l, won: w };
}

// "a bishop for a pawn", "a pawn"
function costText(lost, won) {
  const s = settle(lost, won);
  if (!s.lost.length) return "nothing";
  return listPieces(s.lost) + (s.won.length ? " for " + listPieces(s.won) : "");
}

/* ---------- scores ---------- */

// The engine's score as a chance of winning, from 0 to 1. The curve is flatter
// than the one usually used with Stockfish: this engine has no neural network
// for the variant and its hand-written evaluation swings more, so the same
// number of centipawns means less.
export function winChance(score) {
  if (!score) return 0.5;
  if (score.mate !== undefined) return score.mate > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.0025 * score.cp));
}

const centipawns = (score) => (!score ? 0 : score.mate !== undefined ? (score.mate > 0 ? 10000 : -10000) : score.cp);

const sameMove = (a, b) => !!a && !!b && a.slice(0, 4) === b.slice(0, 4) && (a[4] || "q") === (b[4] || "q");

/* ---------- counting material along a line ---------- */

// Follows a line and counts what 'me' loses and wins, up to the last capture
// or promotion before the line goes quiet.
function tally(pos, pv, me, maxPlies = 8) {
  const events = [];
  let cur = pos;
  let quiet = 0;
  for (let i = 0; i < pv.length && i < maxPlies; i++) {
    const step = applyMove(cur, pv[i]);
    if (!step) break;
    const loud = !!step.move.captured || !!step.move.promotion;
    events.push({ ply: i, move: step.move, loud });
    cur = step.pos;
    quiet = loud || step.move.check ? 0 : quiet + 1;
    if (quiet >= 4) break;
  }
  let last = -1;
  events.forEach((e, i) => {
    if (e.loud) last = i;
  });
  const used = events.slice(0, last + 1);
  const lost = [];
  const won = [];
  for (const { move: m } of used) {
    if (m.captured) (m.capturedColor === me ? lost : won).push(m.captured);
    if (m.promotion) (m.color === me ? won : lost).push("Q");
  }
  return { events: used, lost, won, net: worth(won) - worth(lost) };
}

// Is the piece of 'me' on 'sq' taken somewhere along the line? The piece is
// followed if it moves.
function takenInLine(pos, pv, sq, me, maxPlies = 12) {
  let cur = pos;
  for (let i = 0; i < pv.length && i < maxPlies; i++) {
    const step = applyMove(cur, pv[i]);
    if (!step) return false;
    const m = step.move;
    if (m.captured && m.capturedSq === sq && m.capturedColor === me) return true;
    if (m.from === sq) sq = m.to;
    cur = step.pos;
  }
  return false;
}

/* ---------- judging the player's move ---------- */

function gradeOf(loss) {
  if (loss >= BLUNDER) return "blunder";
  if (loss >= MISTAKE) return "mistake";
  if (loss >= INACCURACY) return "inaccuracy";
  return "good";
}

// 'best' and 'played' are engine lines { move, pv, score } for the position
// 'fen', both scored for the side to move.
export function judge(fen, uci, best, played) {
  const pos = parseFen(fen);
  const me = pos.turn;
  const loss = Math.max(0, winChance(best.score) - winChance(played.score));
  const isBest = sameMove(best.move, uci);
  const grade = isBest ? "best" : gradeOf(loss);
  return { fen, me, uci, best, played, loss, grade };
}

const GRADE_WORDS = {
  inaccuracy: "an inaccuracy",
  mistake: "a mistake",
  blunder: "a blunder",
};
const PILL = { best: "Best move", good: "Good move", inaccuracy: "Inaccuracy", mistake: "Mistake", blunder: "Blunder" };

// What a move does, said to the player who made it (or would make it)
function ideaOf(pos, step, me) {
  const m = step.move;
  const after = step.pos;
  if (m.castle) return "Castling gets your king to safety.";
  if (m.own) return `You take your own ${NAMES[m.captured]} on ${m.capturedSq}.`;
  if (m.captured) return `You take the ${NAMES[m.captured]} on ${m.capturedSq}${m.check ? " with check" : ""}.`;
  if (m.promotion) return "Your pawn becomes a queen.";
  if (m.check) return "It gives check.";
  const target = bestTarget(after, m.to, me);
  if (target) return `It attacks the ${NAMES[typeOf(after.squares[target])]} on ${target}.`;
  if (pos.full <= 12 && (m.type === "n" || m.type === "b") && m.from[1] === (me === "w" ? "1" : "8")) {
    return `It brings your ${NAMES[m.type]} into the game.`;
  }
  if (m.type === "p" && ["d4", "e4", "d5", "e5"].includes(m.to)) return "It puts a pawn in the centre.";
  return null;
}

// The most valuable enemy piece that the piece on 'sq' attacks and that is
// either worth more than the attacker or has no defender
function bestTarget(pos, sq, me) {
  const attacker = pos.squares[sq];
  if (!attacker) return null;
  let found = null;
  for (const t of attacksFrom(pos, sq)) {
    const pc = pos.squares[t];
    if (!pc || colorOf(pc) === me || typeOf(pc) === "k") continue;
    const undefended = attackersOf(pos, t, other(me)).length === 0;
    if (VALUE[typeOf(pc)] > VALUE[typeOf(attacker)] || undefended) {
      if (!found || VALUE[typeOf(pc)] > VALUE[typeOf(pos.squares[found])]) found = t;
    }
  }
  return found;
}

// Turns a judgement into what the coach says. Returns null for a move that
// needs no comment.
export function explainJudgement(j) {
  const pos = parseFen(j.fen);
  const me = j.me;
  const opp = sideName(other(me));
  const playedStep = applyMove(pos, j.uci);
  const bestStep = applyMove(pos, j.best.move);
  if (!playedStep || !bestStep) return null;
  const played = playedStep.move;
  const best = bestStep.move;

  if (j.grade === "best" || j.grade === "good") {
    // Praise is kept for moves that stand out, so that it means something
    let praise = null;
    if (j.grade === "best" && played.own) praise = "That self-capture was the best move on the board.";
    else if (j.grade === "best" && j.standout) praise = "Well found: that was clearly the best move.";
    return { grade: j.grade, pill: PILL[j.grade], quiet: true, praise };
  }

  // What each line costs, counted from the same position (the played move
  // itself is ply 0 of its line)
  const mine = tally(pos, j.played.pv, me);
  const theirs = tally(pos, j.best.pv, me);
  const drop = centipawns(j.best.score) - centipawns(j.played.score);
  const replyStep = j.played.pv[1] ? applyMove(playedStep.pos, j.played.pv[1]) : null;
  const firstReply = replyStep ? replyStep.move : null;

  const problem = [];
  let cause;
  let habit;
  let threat = null;
  let lostPiece = null;

  const matedIn = j.played.score.mate !== undefined && j.played.score.mate < 0 ? -j.played.score.mate : 0;
  const mateIn = j.best.score.mate !== undefined && j.best.score.mate > 0 ? j.best.score.mate : 0;
  const myMate = j.played.score.mate !== undefined && j.played.score.mate > 0;

  if (matedIn) {
    cause = "mated";
    problem.push(matedIn === 1 ? "It allows checkmate next move." : `It allows checkmate in ${matedIn} moves.`);
    if (firstReply) {
      problem.push(`${opp} starts with ${phrase(firstReply)}.`);
      threat = { from: firstReply.from, to: firstReply.to };
    }
    habit = "Before you move, look at every check your opponent has.";
  } else if (mateIn && !myMate) {
    cause = "missed-mate";
    problem.push(
      mateIn === 1 ? "You had checkmate in one move." : `You had a forced checkmate in ${mateIn} moves.`,
      "Take it back and see if you can find it."
    );
    habit = "Before you move, look at every check and capture you have. Captures of your own pieces count too.";
  } else if (mine.net <= -1 && mine.net <= theirs.net - 1 && drop >= 50 * Math.min(3, theirs.net - mine.net)) {
    cause = "material";
    const hit = mine.events.find((e) => e.ply >= 1 && e.move.captured && e.move.capturedColor === me && e.move.color !== me);
    if (hit) {
      const h = hit.move;
      lostPiece = { type: h.captured, sq: h.capturedSq };
      const taker = `${opp}'s ${NAMES[h.type]}`;
      const target = `your ${NAMES[h.captured]} on ${h.capturedSq}`;
      threat = { from: h.from, to: h.to };
      // The same piece was already attacking the same piece before the move
      const standing =
        h.capturedSq !== played.to &&
        pos.squares[h.from] === h.piece &&
        !!pos.squares[h.capturedSq] &&
        colorOf(pos.squares[h.capturedSq]) === me &&
        attacksFrom(pos, h.from).includes(h.capturedSq);
      if (hit.ply === 1 && h.capturedSq === played.to && !played.castle) {
        problem.push(`On ${played.to} your ${NAMES[played.promotion || played.type]} can be taken: ${taker} takes it.`);
        habit = "Before you let go of a piece, check what can take it on its new square.";
      } else if (standing) {
        problem.push(
          hit.ply === 1
            ? `${taker} on ${h.from} attacks ${target}, and ${opp} takes it next move.`
            : `${taker} on ${h.from} already attacks ${target}, and this move does nothing about it.`
        );
        habit = "Before you move, look at what your opponent's last move attacks.";
      } else if (hit.ply === 1) {
        problem.push(`It lets ${taker} take ${target}.`);
        habit = "After you choose a move, ask what your opponent's best capture is.";
      } else {
        problem.push(`After ${opp} plays ${phrase(firstReply)}, you cannot hold everything: ${taker} wins ${target}.`);
        threat = { from: firstReply.from, to: firstReply.to };
        habit = "After you choose a move, look at your opponent's checks, captures and threats.";
      }
    }
    // Material that goes because the player has to take a piece of their own
    const forced = mine.events.find((e, i) => e.ply >= 2 && e.move.color === me && e.move.own && mine.events[i - 1] && mine.events[i - 1].move.check);
    if (forced) {
      if (!hit && firstReply) problem.push(`${opp} answers ${phrase(firstReply)}${firstReply.check ? ", with check" : ""}.`);
      problem.push(`To get out of check you then have to take your own ${NAMES[forced.move.captured]} on ${forced.move.capturedSq}.`);
    } else if (!hit && played.own) {
      problem.push(`You give up your ${NAMES[played.captured]} and get nothing back for it.`);
      habit = "Take one of your own pieces only when you can say what you get for it.";
    } else if (!hit && firstReply) {
      problem.push(`After ${opp} plays ${phrase(firstReply)}, you end up giving up material.`);
    }
    const cost = costText(mine.lost, mine.won);
    if (cost !== "nothing" && !(played.own && !hit && !forced)) problem.push(`You lose ${cost}.`);
    habit = habit || "After you choose a move, ask what your opponent's best capture is.";
  } else if (theirs.net >= 2 && theirs.net >= mine.net + 2 && drop >= 100) {
    cause = "missed-win";
    const s = settle(theirs.lost, theirs.won);
    const gain = listPieces(s.won) + (s.lost.length ? " for " + listPieces(s.lost) : "");
    problem.push(`You had a move that wins ${gain}.`, "Take it back and see if you can find it.");
    habit = "Before you move, look at every check and capture you have. Captures of your own pieces count too.";
  } else {
    cause = "positional";
    if (mine.net < 0 && settle(mine.lost, mine.won).lost.length) {
      problem.push("You lose material in every line here. This one leaves you a little worse off than the best one.");
      habit = "When you have to give something up, give up as little as you can.";
    } else {
      problem.push(
        j.grade === "inaccuracy"
          ? "Nothing is lost at once. It is a small slip that makes your game a little harder."
          : "No piece is lost at once, but your position gets clearly worse."
      );
    }
    if (firstReply) problem.push(`${opp}'s best reply is ${phrase(firstReply)}.`);
    habit = habit || "When nothing is under attack, look for your worst-placed piece and give it a better square.";
  }

  // The better move, kept back until the player asks for it
  const betterText = [];
  if (best.own) {
    const escapes = lostPiece && lostPiece.sq === best.from;
    betterText.push(
      `The ${NAMES[best.type]} takes your own ${NAMES[best.captured]} on ${best.capturedSq}${escapes ? " and gets out" : ""}.`
    );
  } else if (best.castle) betterText.push("Castling gets your king to safety.");
  else if (best.captured) betterText.push(`It takes the ${NAMES[best.captured]} on ${best.capturedSq}${best.check ? " with check" : ""}.`);
  else if (lostPiece && lostPiece.sq === best.from) betterText.push(`It moves your ${NAMES[best.type]} out of danger.`);
  else if (best.check) betterText.push("It gives check.");

  if (cause === "mated") betterText.push("It stops the checkmate.");
  else if (cause === "missed-mate") betterText.push(mateIn === 1 ? "It is checkmate." : `It is checkmate in ${mateIn} moves.`);
  else if (cause === "material") {
    const worst = settle(mine.lost, mine.won).lost.sort((a, b) => VALUE[b] - VALUE[a])[0];
    if (theirs.net >= 0 && lostPiece) betterText.push(`You keep your ${NAMES[lostPiece.type]}.`);
    else if (theirs.net < 0 && worst && -theirs.net < VALUE[worst]) {
      betterText.push(`You lose ${costText(theirs.lost, theirs.won)} instead of the ${NAMES[worst] || "piece"}.`);
    }
  } else if (cause === "missed-win") {
    const s = settle(theirs.lost, theirs.won);
    betterText.push(`It wins ${listPieces(s.won)}${s.lost.length ? " for " + listPieces(s.lost) : ""}.`);
  }

  // Giving away material for nothing is never just an inaccuracy, even when
  // the engine's score moves little
  let grade = j.grade;
  if (grade === "inaccuracy" && (cause === "material" || cause === "missed-win" || cause === "mated" || cause === "missed-mate")) grade = "mistake";

  const headline = played.castle
    ? `Castling here is ${GRADE_WORDS[grade]}.`
    : `${capitalize(phrase(played))} is ${GRADE_WORDS[grade]}.`;

  return {
    grade,
    pill: PILL[grade],
    cause,
    headline,
    idea: ideaOf(pos, playedStep, me),
    problem,
    line: lineText(pos, j.played.pv, 5),
    habit,
    threat,
    played: { from: played.from, to: played.to },
    better: {
      title: `Better: ${phrase(best)}`,
      selfCapture: best.own,
      text: betterText,
      line: lineText(pos, j.best.pv, 5),
      habit: best.own
        ? "When a piece is stuck or in danger, look at the squares your own pieces stand on. You may take them."
        : null,
      from: best.from,
      to: best.to,
    },
  };
}

/* ---------- explaining the computer's move ---------- */

// 'fen' is the position before the move, 'pv' the engine's line starting with
// the move itself, 'score' its score for the side that moved.
export function explainReply(fen, pv, score) {
  const pos = parseFen(fen);
  const step = applyMove(pos, pv[0]);
  if (!step) return null;
  const m = step.move;
  const after = step.pos;
  const mover = m.color;
  const me = other(mover);
  const them = sideName(mover);
  const piece = NAMES[m.type];
  const sentences = [];
  let arrow = null;

  let headline;
  if (m.castle) headline = `${them} castled.`;
  else if (m.own) headline = `${them} played ${phrase(m)}, its own ${NAMES[m.captured]}.`;
  else headline = `${them} played ${phrase(m)}.`;

  if (m.castle) sentences.push(`Castling tucks the king away and brings a rook towards the middle.`);
  else if (m.own) sentences.push(`The ${piece} took its own ${NAMES[m.captured]} on ${m.capturedSq}. In this game that is allowed.`);
  else if (m.captured) sentences.push(`The ${piece} took your ${NAMES[m.captured]} on ${m.capturedSq}.`);
  else if (m.freeStep) sentences.push(`The pawn stepped ${m.freeStep === "back" ? "backwards" : "sideways"}. With free pawns that is allowed.`);
  if (m.check) sentences.push("It gives check.");

  // A piece of yours that is attacked now and was not before
  const before = attackedPieces(pos, me);
  const now = attackedPieces(after, me).filter((a) => !before.some((b) => b.sq === a.sq && b.by === a.by));
  now.sort((a, b) => VALUE[b.type] - VALUE[a.type]);
  const fresh = now.find((a) => a.loose);
  let target = null;
  if (fresh) {
    target = fresh.sq;
    arrow = { from: fresh.by, to: fresh.sq };
    const what = `your ${NAMES[fresh.type]} on ${fresh.sq}`;
    if (fresh.by === m.to) sentences.push(`From ${m.to} the ${NAMES[m.promotion || m.type]} attacks ${what}.`);
    else sentences.push(`It opens the way for the ${NAMES[typeOf(after.squares[fresh.by])]} on ${fresh.by}, which now attacks ${what}.`);
  }

  // What the engine means to do next
  if (score && score.mate !== undefined && score.mate > 0) {
    sentences.push(score.mate === 1 ? "It threatens checkmate next move." : `It is heading for checkmate in ${score.mate} moves.`);
  } else if (pv.length >= 3) {
    const replyStep = applyMove(after, pv[1]);
    const nextStep = replyStep && applyMove(replyStep.pos, pv[2]);
    if (nextStep && nextStep.move.captured && nextStep.move.capturedColor === me) {
      const n = nextStep.move;
      if (target && n.capturedSq === target) sentences.push("It plans to take it next move.");
      else if (target && replyStep.move.from === target && n.capturedSq === replyStep.move.to) {
        sentences.push(`The computer expects to win the ${NAMES[n.captured]} even if it moves.`);
      } else {
        sentences.push(`Next it wants ${phrase(n)}, taking your ${NAMES[n.captured]}.`);
        if (!arrow) arrow = { from: n.from, to: n.to };
      }
    }
  }

  // The piece was in danger where it stood
  if (!m.castle) {
    const chasers = attackersOf(pos, m.from, me);
    const guarded = attackersOf(pos, m.from, mover).length > 0;
    const cheaper = chasers.some((sq) => VALUE[typeOf(pos.squares[sq])] < VALUE[m.type]);
    if (chasers.length && (cheaper || !guarded) && m.type !== "k" && m.type !== "p") {
      sentences.push(`It also moves the ${piece} away from your ${NAMES[typeOf(pos.squares[chasers[0]])]} on ${chasers[0]}.`);
    }
  }

  if (m.own) sentences.push(`${them} gave up a ${NAMES[m.captured]} to do it.`);

  // Quieter purposes: guarding something of its own, opening a line
  if (!m.castle && sentences.length < 2) {
    let guarded = null;
    for (const sq of attacksFrom(after, m.to)) {
      const pc = after.squares[sq];
      if (!pc || colorOf(pc) !== mover || typeOf(pc) === "k") continue;
      if (!attackersOf(after, sq, me).length) continue;
      if (!guarded || VALUE[typeOf(pc)] > VALUE[typeOf(after.squares[guarded])]) guarded = sq;
    }
    if (guarded) sentences.push(`It protects the ${NAMES[typeOf(after.squares[guarded])]} on ${guarded}, which you were attacking.`);
    for (const sq in pos.squares) {
      const pc = pos.squares[sq];
      if (sq === m.from || colorOf(pc) !== mover || !"brq".includes(typeOf(pc))) continue;
      if (attacksFrom(pos, sq).includes(m.from) && attacksFrom(after, sq).length > attacksFrom(pos, sq).length) {
        sentences.push(`It opens a line for the ${NAMES[typeOf(pc)]} on ${sq}.`);
        break;
      }
    }
  }

  if (!sentences.length) {
    if (pos.full <= 12 && (m.type === "n" || m.type === "b")) sentences.push(`It brings the ${piece} into the game.`);
    else if (m.type === "p" && ["d4", "e4", "d5", "e5"].includes(m.to)) sentences.push("It puts a pawn in the centre.");
    else if (m.type === "p") sentences.push("A quiet pawn move. It threatens nothing yet.");
    else sentences.push(`A quiet move: the ${piece} goes to a better square. It threatens nothing yet.`);
  }

  return { headline, selfCapture: m.own, sentences, arrow, move: { from: m.from, to: m.to } };
}

// The pieces of 'me' that the other side attacks. 'loose' marks the ones that
// can really be won: no defender, or attacked by something cheaper.
function attackedPieces(pos, me) {
  const out = [];
  for (const sq in pos.squares) {
    const pc = pos.squares[sq];
    if (colorOf(pc) !== me || typeOf(pc) === "k") continue;
    const defended = attackersOf(pos, sq, me).length > 0;
    for (const by of attackersOf(pos, sq, other(me))) {
      const cheaper = VALUE[typeOf(pos.squares[by])] < VALUE[typeOf(pc)];
      out.push({ sq, type: typeOf(pc), by, loose: !defended || cheaper });
    }
  }
  return out;
}

/* ---------- "What should I think about?" ---------- */

// 'lines' are the engine's best lines for the side to move. 'threat' is what
// the other side would play if it could move again right now: { pv, score }
// from its point of view, or null.
export function positionRead(fen, lines, threat) {
  const pos = parseFen(fen);
  const me = pos.turn;
  const opp = sideName(other(me));
  const best = lines[0];
  const points = [];
  const arrows = [];

  let verdict = "The game is even.";
  if (best) {
    const s = best.score;
    if (s.mate !== undefined) {
      verdict = s.mate > 0 ? `You have a forced checkmate in ${s.mate}.` : `${opp} has a forced checkmate coming.`;
    } else {
      const even = pos.full <= 10 ? 80 : 50;
      const size = Math.abs(s.cp);
      const who = s.cp > 0 ? "You are" : `${opp} is`;
      if (size >= 250) verdict = `${who} winning.`;
      else if (size >= 100) verdict = `${who} clearly better.`;
      else if (size >= even) verdict = `${who} slightly better.`;
    }
  }

  if (inCheck(pos, me)) points.push({ lead: "First things first:", text: "you are in check. Deal with that before anything else." });

  if (threat && threat.pv.length) {
    const flipped = { ...pos, turn: other(me), ep: "-" };
    const count = tally(flipped, threat.pv, me);
    const first = applyMove(flipped, threat.pv[0]);
    const mating = threat.score && threat.score.mate !== undefined && threat.score.mate > 0;
    if (first && (mating || count.net <= -1)) {
      const t = first.move;
      let text = `${opp} threatens ${phrase(t)}`;
      if (mating) text += threat.score.mate === 1 ? ", which is checkmate." : `, with checkmate in ${threat.score.mate}.`;
      else if (t.captured && t.capturedColor === me) text += `, winning your ${NAMES[t.captured]}.`;
      else text += `, and then wins ${listPieces(settle(count.lost, count.won).lost)}.`;
      points.push({ lead: "First things first:", text });
      arrows.push({ from: t.from, to: t.to });
      // Does the best line still let it happen?
      if (best && !mating && t.captured && t.capturedColor === me) {
        if (takenInLine(pos, best.pv, t.capturedSq, me)) {
          points.push({ text: `Your ${NAMES[t.captured]} cannot be saved without losing more. The best line lets it go and uses the move for something else.` });
        } else {
          points.push({ text: "Find a move that deals with it." });
        }
      }
    }
  }

  if (lines.length >= 2 && winChance(lines[0].score) - winChance(lines[1].score) >= MISTAKE) {
    const step = applyMove(pos, lines[0].move);
    points.push({
      text:
        "One move here is clearly better than all the others." +
        (step && step.move.own ? " A hint: it takes one of your own pieces." : " Look at your checks and captures first."),
    });
  }

  const loose = attackedPieces(pos, me).filter((a) => a.loose);
  const seen = new Set();
  for (const a of loose.sort((x, y) => VALUE[y.type] - VALUE[x.type])) {
    if (seen.has(a.sq) || seen.size >= 2) continue;
    seen.add(a.sq);
    if (arrows.some((ar) => ar.to === a.sq)) continue;
    points.push({ text: `Your ${NAMES[a.type]} on ${a.sq} is attacked by the ${NAMES[typeOf(pos.squares[a.by])]} on ${a.by}.` });
  }

  const hanging = attackedPieces(pos, other(me)).filter((a) => a.loose && a.type !== "p");
  if (hanging.length) {
    const a = hanging.sort((x, y) => VALUE[y.type] - VALUE[x.type])[0];
    points.push({ text: `${opp}'s ${NAMES[a.type]} on ${a.sq} is attacked and may be there for the taking. Check that it is safe to take.` });
  }

  if (best && best.score.mate !== undefined && best.score.mate > 0) {
    points.unshift({ text: "Look at every check you have, including ones that give up a piece." });
  }
  if (!points.length) points.push({ text: "Nothing is urgent. Find your least active piece and give it a better square." });

  let checklist = null;
  if (pos.full <= 12 && Object.keys(pos.squares).length >= 24) {
    const home = me === "w" ? "1" : "8";
    const mine = (t) => (me === "w" ? t.toUpperCase() : t);
    const centre = ["d4", "e4", "d5", "e5"].some((sq) => pos.squares[sq] === mine("p"));
    const atHome = ["b", "g"].filter((f) => pos.squares[f + home] === mine("n")).length +
      ["c", "f"].filter((f) => pos.squares[f + home] === mine("b")).length;
    const king = kingSquare(pos, me);
    const castled = !!king && king[1] === home && (fileOf(king) <= 2 || fileOf(king) >= 6);
    checklist = [
      { done: centre, text: "A pawn in the centre" },
      { done: atHome === 0, text: `Knights and bishops out (${4 - atHome} of 4)` },
      { done: castled, text: "King castled" },
    ];
  }

  return { verdict, points, checklist, arrows };
}

/* ---------- talking to the engine ---------- */

export class Coach {
  constructor(engine, { prepareMs = 1200, judgeMs = 900, threatMs = 400 } = {}) {
    this.engine = engine;
    this.prepareMs = prepareMs;
    this.judgeMs = judgeMs;
    this.threatMs = threatMs;
    this.cache = new Map();
  }

  // Starts looking at a position the player is about to move in. Asking again
  // for the same position returns the same analysis.
  prepare(fen) {
    let lines = this.cache.get(fen);
    if (!lines) {
      lines = this.engine.analyse(fen, { multipv: 3, movetime: this.prepareMs }).then((r) => r.lines);
      this.cache.set(fen, lines);
      lines.catch(() => this.cache.delete(fen));
      if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value);
    }
    return lines;
  }

  forget() {
    this.cache.clear();
  }

  // Judges the move 'uci' played in the position 'fen'
  async judgeMove(fen, uci) {
    const lines = await this.prepare(fen);
    if (!lines.length) return null;
    let best = lines[0];
    let played = lines.find((l) => sameMove(l.move, uci));
    if (!played) {
      // Both moves are scored in one search, so that the scores can be compared
      const r = await this.engine.analyse(fen, { multipv: 2, movetime: this.judgeMs, searchmoves: [best.move, uci] });
      played = r.lines.find((l) => sameMove(l.move, uci));
      best = r.lines.find((l) => sameMove(l.move, best.move)) || best;
      if (!played) return null;
      if (winChance(played.score) > winChance(best.score)) best = played;
    }
    // The engine often reports only the first move of a line that is not its
    // main one. The explanation needs the reply too.
    const same = best === played;
    played = await this.extend(fen, played);
    best = same ? played : await this.extend(fen, best);
    const judgement = judge(fen, played.move, best, played);
    // The best move stands out when the next best one would have been a mistake
    judgement.standout = lines.length >= 2 && winChance(lines[0].score) - winChance(lines[1].score) >= MISTAKE;
    return judgement;
  }

  // Makes sure a line has a few moves in it, by looking at the position after
  // its first move
  async extend(fen, line) {
    if (line.pv.length >= 3) return line;
    const step = applyMove(parseFen(fen), line.move);
    if (!step) return line;
    try {
      const r = await this.engine.analyse(toFen(step.pos), { multipv: 1, movetime: Math.round(this.judgeMs / 2) });
      return { ...line, pv: [line.move, ...r.pv] };
    } catch (error) {
      return line;
    }
  }

  // What the other side would do if it could move again right now
  async threat(fen) {
    const pos = parseFen(fen);
    if (inCheck(pos, pos.turn)) return null;
    const flipped = toFen({ ...pos, turn: other(pos.turn), ep: "-" });
    const r = await this.engine.analyse(flipped, { multipv: 1, movetime: this.threatMs });
    return r.lines[0] ? { pv: r.lines[0].pv, score: r.lines[0].score } : null;
  }

  async read(fen) {
    const lines = await this.prepare(fen);
    let threat = null;
    try {
      threat = await this.threat(fen);
    } catch (error) {
      threat = null;
    }
    return positionRead(fen, lines, threat);
  }

  // The engine's best move in words, with its squares
  async bestMove(fen) {
    const lines = await this.prepare(fen);
    if (!lines.length) return null;
    const pos = parseFen(fen);
    const step = applyMove(pos, lines[0].move);
    if (!step) return null;
    const m = step.move;
    return {
      text: `The best move is ${phrase(m)}${m.own ? `, taking your own ${NAMES[m.captured]}` : ""}.`,
      line: lineText(pos, lines[0].pv, 5),
      selfCapture: m.own,
      from: m.from,
      to: m.to,
    };
  }
}
