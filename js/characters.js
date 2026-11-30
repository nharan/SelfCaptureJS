// The computer's opponents: five levels of three people, each with a playing
// strength and a quirk.
//
// Strength is the engine's own "Skill Level" (-20 to 20). A quirk is a taste
// in moves: the engine reports its candidate moves with a score for each, and
// a character may play a candidate it likes instead of the engine's choice,
// as long as it is not worse by more than the character's 'window' (in the
// engine's centipawns, about 100 to a pawn). A bigger window means more
// character and weaker play.
//
// No page code here, so the same file runs in the test scripts.

import { parseFen, applyMove, attacksFrom, inCheck } from "./coach.js?v=11";

export const LEVELS = [
  { id: "new", name: "New to chess", text: "Still finding their feet. Good for a first game." },
  { id: "beginner", name: "Beginner", text: "They know the rules and miss the tricks." },
  { id: "intermediate", name: "Intermediate", text: "About the strength of this site's old computer." },
  { id: "advanced", name: "Advanced", text: "They give little away." },
  { id: "master", name: "Master", text: "The engine at, or close to, its best." },
];

// What each quirk is called on a character's card
// Every level has someone who plays with this game's own rule, taking their
// own pieces, each in a different way; and one character is built around the
// free pawn rule.
export const STYLES = {
  plain: "No quirks",
  // this game's own rules
  wild: "Self-capturer",
  gambit: "Gambit player",
  pawneater: "Pawn eater",
  opener: "Line opener",
  dancer: "Pawn dancer",
  // ordinary chess habits
  attacker: "Attacker",
  solid: "Solid",
  queen: "Queen lover",
  knights: "Knight hopper",
  checker: "Check hunter",
};

// Three per level, weakest level first. 'quick' characters do not use the
// thinking time: longer thought does not make them play better.
//
// A quirk costs strength, so a character with one has a higher skill than a
// plain player of its level. Skill and window were set by test games against
// the plain engine (ten games each, 0.15 s a move); the plain engine's skill
// for the five levels is about -20, -8, 2, 9 and 20. Ten games is a rough
// measure, and strength changes steeply with skill between -8 and 9, so
// these are approximate. Within a level the weakest comes first.
//
//   Otis  0-6 (4 draws) against plain -20
//   Juno  6-6 (8 draws) against plain -20 with free pawns on, 8-7 with them
//         off (twenty games each). With the rule on, 27% of her moves were
//         sideways or backward pawn steps, against the plain engine's 9%.
//   Ravi  6-2 against plain -8, 1-9 against plain -3
//   Quinn 8-2 against plain -8                Dara  10-0 against plain -8, 5-5 against plain -3
//   Bruno 3-7 against plain 2                 Kit   9-0 against plain 2
//   Jules 4-6 against plain 5                 Zara  4-5 against plain 9
//   Tariq 10-5 against plain 9 (twenty games) Ines  7-1 against plain 9
//   Sofia 4-5 against plain 14
//   Ivo   15-1 (8 draws) against Zara, 24 games at 0.3 s a move, taking a
//         piece of his own twice a game, nearly always after move 10
//         (see "the gambit player" below for how that was arrived at)
//
// With free pawns on (twenty games each): Otis 0-17 against plain -20, Jules
// 10-7 against plain 5.
//
// Ravi and Tariq take their own pieces on few moves (about one in twenty and
// one in thirty that the engine would not have played). Even so, each lost to
// a plain player of its own skill nine games in ten, which is why their skill
// is set above their level's.
export const CHARACTERS = [
  { id: "otis", name: "Otis", level: "new", skill: -5, style: "wild", window: 320, quick: true,
    text: "Takes his own pieces just to see what happens. Usually nothing good." },
  { id: "juno", name: "Juno", level: "new", skill: -4, style: "dancer", window: 250, quick: true, rule: "freePawns",
    text: "Can't leave her pawns alone. With free pawns on, she shuffles them sideways and back all game." },
  { id: "milo", name: "Milo", level: "new", skill: -20, style: "plain", quick: true,
    text: "Still learning how the pieces move. Leaves them hanging, and misses yours." },

  { id: "ravi", name: "Ravi", level: "beginner", skill: -3, style: "pawneater", window: 250, quick: true,
    text: "Takes his own pawns to get them out of the way. Never anything bigger." },
  { id: "quinn", name: "Quinn", level: "beginner", skill: -3, style: "queen", window: 220, quick: true,
    text: "Brings the queen out early and keeps moving her." },
  { id: "dara", name: "Dara", level: "beginner", skill: -3, style: "attacker", window: 160, quick: true,
    text: "Checks and captures first, thinks later." },

  { id: "bruno", name: "Bruno", level: "intermediate", skill: 2, style: "solid", window: 60, quick: true,
    text: "Keeps things quiet and protected. Hard to hurry." },
  { id: "kit", name: "Kit", level: "intermediate", skill: 5, style: "knights", window: 130, quick: true,
    text: "Happiest when a knight is jumping. Watch for forks." },
  { id: "jules", name: "Jules", level: "intermediate", skill: 8, style: "wild", window: 260, quick: true,
    text: "Gives up a piece of his own to open a line, and knows what to do next." },

  { id: "zara", name: "Zara", level: "advanced", skill: 12, style: "attacker", window: 120, quick: false,
    text: "Comes straight at your king and gives little away." },
  { id: "tariq", name: "Tariq", level: "advanced", skill: 14, style: "opener", window: 200, quick: false,
    text: "His rooks, bishops and queen take whatever of his own blocks their line." },
  { id: "ines", name: "Ines", level: "advanced", skill: 14, style: "checker", window: 110, quick: false,
    text: "Never passes up a check. Keep your king tucked away." },

  { id: "sofia", name: "Sofia", level: "master", skill: 20, style: "solid", window: 30, quick: false,
    text: "Patient and very hard to crack." },
  { id: "ivo", name: "Ivo", level: "master", skill: 20, style: "gambit", window: 250, quick: false,
    text: "Plays gambits with his own pieces: takes one to open a line at your king, then attacks." },
  { id: "amara", name: "Amara", level: "master", skill: 20, style: "plain", quick: false,
    text: "Full strength. The best move, every time." },
];

// Opponents from before the cast was people, by the id that was saved
export const FORMER = {
  pip: "milo", chomp: "otis", dash: "dara", brick: "bruno",
  jinx: "jules", blaze: "zara", sage: "sofia", engine: "amara",
};

export const characterById = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS.find((c) => c.id === FORMER[id]) || null;
export const levelOf = (character) => LEVELS.find((l) => l.id === character.level);

// How many candidate moves the engine should report for this character. A
// character with a quirk needs a choice. Below full strength the engine picks
// among its top four itself, so four are asked for to learn the line of the
// move it picked.
export const candidatesFor = (character) => (character.style !== "plain" ? 8 : character.skill < 20 ? 4 : 1);

const centipawns = (score) => (score.mate !== undefined ? (score.mate > 0 ? 100000 : -100000) : score.cp);

// Does a move suit a quirk? 'm' is a move as coach.js describes it.
function suits(style, m, freePawns) {
  switch (style) {
    // Only their own pieces: a self-capturer that also liked free pawn steps
    // made them on a third of its moves and lost nearly every game to a
    // weaker plain player. The pawn dancer is the one for those.
    case "wild": return m.own;
    case "gambit": return m.own;
    case "pawneater": return m.own && m.captured === "p";
    case "opener": return m.own && "rbq".includes(m.type);
    // Sideways and backward steps when the rule allows them, else pawn pushes
    case "dancer": return freePawns ? !!m.freeStep : m.type === "p" && !m.captured;
    case "attacker": return m.check || (!!m.captured && !m.own);
    case "solid": return !m.captured && !m.check && !m.freeStep;
    case "queen": return m.type === "q" && !m.own;
    case "knights": return m.type === "n" && !m.own;
    case "checker": return m.check;
    default: return false;
  }
}

// Picks the move a character plays. 'reply' is the engine's answer for the
// position 'fen': { best, lines: [{ move, pv, score }] }. Returns null when
// the engine's own choice stands, else { best, pv, score, instead } where
// 'instead' is the move the engine would have played.
export function styleMove(fen, reply, character, { freePawns = false } = {}) {
  if (!reply || !reply.best || character.style === "plain" || !reply.lines || reply.lines.length < 2) return null;
  const pos = parseFen(fen);
  const chosen = reply.lines.find((l) => l.move === reply.best);
  // A forced mate, either way, is no time for quirks
  if (!chosen || chosen.score.mate !== undefined) return null;
  const chosenStep = applyMove(pos, chosen.move);
  if (!chosenStep || suits(character.style, chosenStep.move, freePawns)) return null;

  const base = centipawns(chosen.score);
  if (character.style === "gambit" && !gambitTime(pos, base, true)) return null;
  let pick = null;
  for (const line of reply.lines) {
    if (line.move === reply.best || line.score.mate !== undefined) continue;
    const gap = base - centipawns(line.score);
    if (gap > character.window) continue;
    const step = applyMove(pos, line.move);
    if (!step || !suits(character.style, step.move, freePawns)) continue;
    if (character.style === "gambit") {
      // A blow may cost up to his whole window, whatever the piece; a quiet
      // self-capture must give part of the piece back (GAMBIT_RETURN)
      line.strikes = pos.full >= GAMBIT_BLOW_FROM && strikes(pos, step);
      if (!gambitTime(pos, base, line.strikes)) continue;
      if (!line.strikes && gap > POINTS[step.move.captured] * 100 * (1 - GAMBIT_RETURN)) continue;
      // Not if the engine expects the piece to step straight back
      if (line.pv[2] === step.move.to + step.move.from) continue;
      // A blow is preferred to a quiet self-capture
      if (pick && !!pick.strikes !== line.strikes) {
        if (line.strikes) pick = line;
        continue;
      }
    }
    if (!pick || centipawns(line.score) > centipawns(pick.score)) pick = line;
  }
  return pick ? { best: pick.move, pv: pick.pv, score: pick.score, instead: reply.best } : null;
}

/* ---------- the gambit player ---------- */

// A gambit gives up material early for open lines and the attack. The gambit
// player's material is a piece of his own: he takes it himself. He does so
// while there is still an attack to be had and he has not already paid for
// one, and never from a worse position.
const POINTS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const GAMBIT_PIECES = 6; // of the 14 knights, bishops, rooks and queens
// For a quiet self-capture and for a blow: the points he may already be
// behind, and the lowest score of the engine's (in centipawns) he does it from
const GAMBIT_DEBT = [2, 4];
const GAMBIT_FLOOR = [-60, -120];
const GAMBIT_BLOW_FROM = 8; // no blows before this move: there is nothing to hit yet
// How much of the piece he takes must come back as position, by the engine's
// score. This is the dial for how wild he is. In 24 games each against Zara,
// with one value for every self-capture:
//   0    2.8 self-captures a game, 12-6 with 6 draws. Many were for nothing:
//        22 of the 67 were a rook taking a pawn, often to step back next move.
//   0.3  1.3 a game, 19-1 with 4 draws
//   0.5  0.6 a game, 21-0 with 3 draws: hardly a gambit player any more
// So a quiet self-capture must give back a third, and one that strikes at
// once (see strikes()) may cost up to his whole window. With "strikes" taken
// loosely (any new attack on an enemy piece, from move one) he was back to
// eating pawns in the opening: 25 of 65 self-captures in the first five moves,
// and 7-2 with 15 draws. As it is now: 2.0 a game, one of 47 in the first
// five moves, 15-1 with 8 draws.
const GAMBIT_RETURN = 0.3;

// Does a self-capture strike at once? It gives check, or from its new square
// the piece attacks the enemy queen or a rook, or a square beside the enemy
// king, that it did not attack before. The king himself strikes nothing.
function strikes(pos, step) {
  const m = step.move;
  if (m.type === "k") return false;
  if (m.check) return true;
  const theirs = (pc) => (pc === pc.toUpperCase() ? "w" : "b") !== m.color;
  const before = new Set(attacksFrom(pos, m.from));
  let king = null;
  for (const sq in step.pos.squares) if (step.pos.squares[sq] === (m.color === "w" ? "k" : "K")) king = sq;
  for (const sq of attacksFrom(step.pos, m.to)) {
    if (before.has(sq)) continue;
    const pc = step.pos.squares[sq];
    if (pc && theirs(pc) && "qr".includes(pc.toLowerCase())) return true;
    if (king && Math.abs(sq.charCodeAt(0) - king.charCodeAt(0)) <= 1 && Math.abs(+sq[1] - +king[1]) <= 1) return true;
  }
  return false;
}

function gambitTime(pos, base, blow = false) {
  let pieces = 0;
  let lead = 0;
  for (const sq in pos.squares) {
    const pc = pos.squares[sq];
    const type = pc.toLowerCase();
    if (type !== "p" && type !== "k") pieces++;
    lead += POINTS[type] * ((pc === pc.toUpperCase() ? "w" : "b") === pos.turn ? 1 : -1);
  }
  return pieces >= GAMBIT_PIECES && lead >= -GAMBIT_DEBT[+blow] && base >= GAMBIT_FLOOR[+blow];
}

// The legal moves in a position that take a piece of the mover's own side
export function selfCaptureMoves(fen) {
  const pos = parseFen(fen);
  const mine = (pc) => (pc === pc.toUpperCase() ? "w" : "b") === pos.turn;
  const out = [];
  for (const from in pos.squares) {
    const piece = pos.squares[from];
    if (!mine(piece)) continue;
    for (const to of attacksFrom(pos, from)) {
      const target = pos.squares[to];
      if (!target || !mine(target) || target.toLowerCase() === "k") continue;
      const promotes = piece.toLowerCase() === "p" && (to[1] === "8" || to[1] === "1");
      const uci = from + to + (promotes ? "q" : "");
      const step = applyMove(pos, uci);
      // Not if it leaves his own king in check
      if (step && !inCheck(step.pos, pos.turn)) out.push(uci);
    }
  }
  return out;
}

// Chooses a character's move. 'analyse(fen, limits)' asks the engine and
// resolves to its reply (see js/engine/worker.js). Resolves to the reply to
// play: { best, pv, score } and, when the quirk changed the move, 'instead'.
//
// The engine's list of candidates is its best few moves, and taking a piece
// of one's own is seldom among them. So the gambit player has the engine look
// at his self-captures on their own, with part of the thinking time, to learn
// what each is really worth.
export async function chooseMove(fen, character, analyse, { freePawns = false, movetime = 1000 } = {}) {
  const limits = { skill: character.skill, multipv: candidatesFor(character) };
  if (character.style !== "gambit") {
    const reply = await analyse(fen, { ...limits, movetime });
    return styleMove(fen, reply, character, { freePawns }) || reply;
  }

  const pos = parseFen(fen);
  const own = gambitTime(pos, 0, true) ? selfCaptureMoves(fen) : [];
  const reply = await analyse(fen, { ...limits, movetime: own.length ? Math.round(movetime * 0.6) : movetime });
  const chosen = reply && reply.lines && reply.lines.find((l) => l.move === reply.best);
  if (!own.length || !chosen || chosen.score.mate !== undefined || !gambitTime(pos, centipawns(chosen.score), true)) return reply;
  const unseen = own.filter((uci) => !reply.lines.some((l) => l.move === uci));
  if (unseen.length) {
    const extra = await analyse(fen, { skill: 20, multipv: Math.min(4, unseen.length), movetime: Math.round(movetime * 0.4), searchmoves: unseen });
    if (extra && extra.lines) reply.lines.push(...extra.lines.filter((l) => l.move && unseen.includes(l.move)));
  }
  return styleMove(fen, reply, character, { freePawns }) || reply;
}
