// The computer's opponents: each is a playing strength plus a style.
//
// Strength is the engine's own "Skill Level" (-20 to 20). Style is a taste in
// moves: the engine reports its candidate moves with a score for each, and a
// character may play a candidate it likes instead of the engine's choice, as
// long as it is not worse by more than the character's 'window' (in the
// engine's centipawns, about 100 to a pawn). A bigger window means more
// character and weaker play, which is why the wildest ones sit low down.
//
// No page code here, so the same file runs in the test scripts.

import { parseFen, applyMove } from "./coach.js";

export const STYLES = {
  plain: { label: "No style", tile: "plain" },
  wild: { label: "Self-capturer", tile: "wild" },
  attacker: { label: "Attacker", tile: "attacker" },
  solid: { label: "Solid", tile: "solid" },
};

// Ordered from weakest to strongest. 'quick' characters do not use the
// thinking time: longer thought does not make them play better.
//
// A style costs strength, so a character with a style has a higher skill than
// its place in the list. The pairs of skill and window below were set by test
// games (ten each, 0.15 s a move) against the plain engine at the skill of
// the character's place, which from weakest to strongest is -20, -8, -3, 2,
// 5, 9, 14 and 20:
//   Chomp 8-2 against plain -8, and it takes its own pieces on 12% of its
//         moves where the plain engine does on 5%
//   Dash  5-5 against plain -3; checks and captures on 37% of moves, not 21%
//   Brick 3-7 against plain 2
//   Jinx  4-6 against plain 5; own-piece captures on 8% of moves, not 2%
//   Blaze 4-5 against plain 9; checks and captures on 32% of moves, not 24%
//   Sage  4-5 against plain 14
// Ten games is a rough measure, and the engine's strength changes steeply
// with skill between -8 and 9, so these are approximate.
export const CHARACTERS = [
  { id: "pip", name: "Pip", piece: "p", skill: -20, style: "plain", quick: true,
    text: "New to the game. Leaves pieces hanging and misses yours." },
  { id: "chomp", name: "Chomp", piece: "n", skill: -3, style: "wild", window: 320, quick: true,
    text: "Takes its own pieces whenever it can find an excuse. Chaos, not much of a plan." },
  { id: "dash", name: "Dash", piece: "b", skill: -3, style: "attacker", window: 160, quick: true,
    text: "Checks and captures first, thinks later." },
  { id: "brick", name: "Brick", piece: "r", skill: 2, style: "solid", window: 60, quick: true,
    text: "Keeps things quiet and protected. Roughly the strength of this site's old computer." },
  { id: "jinx", name: "Jinx", piece: "n", skill: 8, style: "wild", window: 260, quick: true,
    text: "Gives up a piece of its own to open a line, and knows what to do next." },
  { id: "blaze", name: "Blaze", piece: "q", skill: 12, style: "attacker", window: 120, quick: false,
    text: "Comes straight at you and gives little away." },
  { id: "sage", name: "Sage", piece: "b", skill: 20, style: "solid", window: 30, quick: false,
    text: "Patient and very hard to crack." },
  { id: "engine", name: "The Engine", piece: "k", skill: 20, style: "plain", quick: false,
    text: "Full strength. The best move, every time." },
];

// With free pawns on, a self-capturer also likes pawn side-steps, but pays
// much less for one than for taking a piece of its own: in test games a full
// window made it side-step on 40% of its moves and lose nearly every game.
const FREE_STEP_WINDOW = 70;

export const characterById = (id) => CHARACTERS.find((c) => c.id === id) || null;

// How many candidate moves the engine should report for this character. A
// character with a style needs a choice. Below full strength the engine picks
// among its top four itself, so four are asked for to learn the line of the
// move it picked.
export const candidatesFor = (character) => (character.style !== "plain" ? 8 : character.skill < 20 ? 4 : 1);

const centipawns = (score) => (score.mate !== undefined ? (score.mate > 0 ? 100000 : -100000) : score.cp);

// Does a move suit a style? 'm' is a move as coach.js describes it.
function suits(style, m, freePawns) {
  if (style === "wild") return m.own || (freePawns && !!m.freeStep);
  if (style === "attacker") return m.check || (!!m.captured && !m.own);
  if (style === "solid") return !m.captured && !m.check && !m.freeStep;
  return false;
}

// Picks the move a character plays. 'reply' is the engine's answer for the
// position 'fen': { best, lines: [{ move, pv, score }] }. Returns null when
// the engine's own choice stands, else { best, pv, score, instead } where
// 'instead' is the move the engine would have played.
export function styleMove(fen, reply, character, { freePawns = false } = {}) {
  if (!reply || !reply.best || character.style === "plain" || !reply.lines || reply.lines.length < 2) return null;
  const pos = parseFen(fen);
  const chosen = reply.lines.find((l) => l.move === reply.best);
  // A forced mate, either way, is no time for style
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
    if (step.move.freeStep && gap > Math.min(character.window, FREE_STEP_WINDOW)) continue;
    if (!pick || centipawns(line.score) > centipawns(pick.score)) pick = line;
  }
  return pick ? { best: pick.move, pv: pick.pv, score: pick.score, instead: reply.best } : null;
}
