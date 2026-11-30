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

import { parseFen, applyMove } from "./coach.js?v=7";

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
//   Sofia 4-5 against plain 14                Ivo   5-3 against plain 14, 1-7 against plain 20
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
  { id: "ivo", name: "Ivo", level: "master", skill: 20, style: "wild", window: 150, quick: false,
    text: "Sacrifices his own pieces to open lines, and is usually right." },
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

// With free pawns on, a self-capturer also likes pawn side-steps, but pays
// much less for one than for taking a piece of its own: in test games a full
// window made it side-step on 40% of its moves and lose nearly every game.
const FREE_STEP_WINDOW = 70;

const centipawns = (score) => (score.mate !== undefined ? (score.mate > 0 ? 100000 : -100000) : score.cp);

// Does a move suit a quirk? 'm' is a move as coach.js describes it.
function suits(style, m, freePawns) {
  switch (style) {
    case "wild": return m.own || (freePawns && !!m.freeStep);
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
  let pick = null;
  for (const line of reply.lines) {
    if (line.move === reply.best || line.score.mate !== undefined) continue;
    const gap = base - centipawns(line.score);
    if (gap > character.window) continue;
    const step = applyMove(pos, line.move);
    if (!step || !suits(character.style, step.move, freePawns)) continue;
    if (character.style === "wild" && step.move.freeStep && gap > Math.min(character.window, FREE_STEP_WINDOW)) continue;
    if (!pick || centipawns(line.score) > centipawns(pick.score)) pick = line;
  }
  return pick ? { best: pick.move, pv: pick.pv, score: pick.score, instead: reply.best } : null;
}
