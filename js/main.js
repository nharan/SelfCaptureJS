import { Chessboard, MARKER_TYPE, INPUT_EVENT_TYPE } from "../cm-chessboard/Chessboard.js";
// The ?v= numbers are set together by tools/set-version.js, so that a browser
// never runs a new copy of this file with an older copy of another.
import { StrongEngine } from "./strong-engine.js?v=11";
import { Coach, explainJudgement, explainReply, parseFen, applyMove, phrase, san, sideName, winChance } from "./coach.js?v=11";
import { CHARACTERS, LEVELS, STYLES, characterById, levelOf, chooseMove } from "./characters.js?v=11";
import { Music } from "./music.js?v=11";

/* ---------- small helpers ---------- */

const $ = (id) => document.getElementById(id);

// Builds an element: el("p", { class: "x", text: "Hello" }, child, ...)
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

// Settings kept between visits
const store = {
  get(key, fallback) {
    try {
      const value = localStorage.getItem("scc." + key);
      return value === null ? fallback : JSON.parse(value);
    } catch (error) {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("scc." + key, JSON.stringify(value));
    } catch (error) {
      /* private mode: the setting lasts for this visit only */
    }
  },
};

const pieceImage = (piece) => `assets/images/pieces/${piece === piece.toUpperCase() ? "w" : "b"}${piece.toLowerCase()}.svg`;
const colorOf = (piece) => (piece === piece.toUpperCase() ? "w" : "b");

/* ---------- elements ---------- */

const fenInput = $("fen");
const uiState = $("uiState");
const sideLabel = $("sideLabel");
const overlay = $("boardOverlay");
const coachCard = $("coachCard");
const coachBody = $("coachBody");
const coachPill = $("coachPill");
const reviewBar = $("reviewBar");
const peekButton = $("peekButton");

/* ---------- sounds ---------- */

const sounds = {
  click: new Audio("assets/sounds/click.mp3"),
  move: new Audio("assets/sounds/move.mp3"),
  capture: new Audio("assets/sounds/capture.mp3"),
  castle: new Audio("assets/sounds/castle.mp3"),
  check: new Audio("assets/sounds/move-check.mp3"),
};

let soundEnabled = store.get("sound", true);

function playSound(soundType) {
  if (!soundEnabled) return;
  Object.values(sounds).forEach((sound) => {
    sound.pause();
    sound.currentTime = 0;
  });
  if (sounds[soundType]) sounds[soundType].play().catch(() => {});
}

function playMoveSound(moveResult) {
  if (game.gameStatus().check) playSound("check");
  else if (moveResult && moveResult.includes("x")) playSound("capture");
  else if (moveResult && moveResult.includes("O-O")) playSound("castle");
  else playSound("move");
}

const music = new Music();
let musicOn = false;

/* ---------- game state ---------- */

// The rules and the game state. This engine also plays the computer's moves
// itself if the strong engine can not be loaded.
const game = new engine();

// The optional rule: pawns may also step sideways and backwards
// (A browser may still hold an older copy of the rules file for a few minutes
// after an update; the rule is then unavailable until the page is reloaded.)
const canFreePawns = typeof game.setFreePawns === "function";
// Links from the front page: ?free=1 arrives with the free pawn rule on,
// ?watch=ivo,zara starts a game between those two
const arrival = new URLSearchParams(location.search);
if (arrival.get("free") === "1" && canFreePawns) store.set("freePawns", true);
let freePawns = canFreePawns && store.get("freePawns", false);
if (canFreePawns) game.setFreePawns(freePawns);
const variantName = () => (freePawns ? "selfcapture-freepawns" : "selfcapture");

// Who the computer plays as: one of the characters in characters.js, each a
// strength plus a style. The eight strengths (the engine's "Skill Level")
// were set by test games against each other and against the engine this site
// used before (engine/scripts/match.js with FSF_OPTIONS): ten games a pair at
// 0.1 s a move, each step up winning 6-3, 9-1, 10-0, 9-1, 10-0, 8-2 and 6-4.
// The old engine lost to skill 5 and beat skill 0, so it sits at the fourth.
const DEFAULT_OPPONENT = "bruno";
// Visitors who picked a numbered level, or one of the first eight opponents,
// keep the nearest of today's characters
const savedLevel = store.get("level", null);
const formerByLevel = ["pip", "chomp", "dash", "brick", "jinx", "blaze", "sage", "engine"];
let opponent =
  characterById(store.get("opponent", null)) ||
  (savedLevel && characterById(formerByLevel[savedLevel - 1])) ||
  characterById(DEFAULT_OPPONENT);
const QUICK_MS = 600;

// A game the computer plays against itself has a character on each side:
// { w, b }. It stays set once that game is over, for the result's wording.
let watch = null;
const moverFor = (fen) => (watch && aiVsAiRunning ? watch[fen.split(" ")[1]] : opponent);

// Asks the engine for the computer's move in a position, in the style of the
// character who is to move. Resolves to { best, pv, score } and, when the
// style changed the move, 'instead': the move the engine would have played.
// 'extra': moves not yet played that lead from the board to 'fen' (Peek).
function opponentSearch(fen, movetimeMs, extra = []) {
  const who = moverFor(fen);
  const position = enginePosition(fen, extra);
  return chooseMove(fen, who, (asked, limits) => strongEngine.analyse(asked, { ...limits, position, expect: asked }), {
    freePawns,
    movetime: who.quick ? Math.min(QUICK_MS, movetimeMs) : movetimeMs,
  });
}

// The computer opponent: the strong engine in a web worker. Peek asks it too.
const strongEngine = new StrongEngine(variantName());

// The coach has an engine of its own, so that it never keeps the opponent waiting
let coachEngine = null;
let coach = null;
function getCoach() {
  if (!coach) {
    coachEngine = new StrongEngine(variantName(), { hash: 16 });
    coach = new Coach(coachEngine);
  }
  return coach;
}

let game_over = false;
let aiVsAiRunning = false;
let aiThinking = false;
// Changes whenever the position is replaced (new game, load, take back), so
// that the reply to a search started before that is not played into it.
let gameEpoch = 0;
// Changes with every move, so that late coach and Peek answers are dropped
let positionToken = 0;
let humanSide = "w";
let thinkingSeconds = store.get("think", 1);
let peekOn = false;
let coachOn = store.get("coach", true);
// The better move is being shown on the position before the player's move
let reviewing = false;
// The player's last move, for the coach and for taking it back
let lastHuman = null;

// The move number is counted here: the rules engine starts its own count
// again whenever a position is set, which Peek and taking back both do.
let fullStart = 1;
let startTurn = "w";
let plies = 0;
const fullMove = () => fullStart + Math.floor((plies + (startTurn === "b" ? 1 : 0)) / 2);

// The position code, with even spacing and the move number from above
const fenNow = () => {
  const fields = game.getFEN().trim().split(/\s+/);
  fields[5] = String(fullMove());
  return fields.join(" ");
};
const sideToMove = () => fenNow().split(" ")[1];
const pieceAt = (square, fen = fenNow()) => parseFen(fen).squares[square] || null;

function abandonAiSearch() {
  gameEpoch++;
  strongEngine.cancel();
}

/* ---------- the board ---------- */

const board = new Chessboard($("board"), {
  position: fenNow(),
  sprite: { url: "assets/images/chessboard-sprite-staunty.svg" },
  animationDuration: 200,
  style: {
    cssClass: "selfcapture",
    moveFromMarker: MARKER_TYPE.frame,
    moveToMarker: MARKER_TYPE.frame,
  },
});

// Square marks drawn by the board itself, under the pieces
const MARK = {
  last: { class: "marker-last", slice: "markerSquare" },
  red: { class: "marker-red", slice: "markerSquare" },
  redFrame: { class: "marker-red-frame", slice: "markerFrame" },
};

let lastMove = null;
function setLastMove(from, to) {
  lastMove = from ? { from, to } : null;
  drawLastMove();
}
function drawLastMove() {
  // While an earlier position is shown, its own move stays marked
  if (reviewing) return;
  board.removeMarkers(MARK.last);
  if (lastMove) {
    board.addMarker(MARK.last, lastMove.from);
    board.addMarker(MARK.last, lastMove.to);
  }
}

function setRedSquare(square) {
  board.removeMarkers(MARK.red);
  board.removeMarkers(MARK.redFrame);
  if (square) {
    board.addMarker(MARK.red, square);
    board.addMarker(MARK.redFrame, square);
  }
}

// Ghost pieces and arrows are drawn over the board. Each belongs to a group
// ("peek", "coach", "review") so that it can be cleared with the others of
// its kind, and all are drawn again when the board is flipped.
let overlayItems = [];

function boardCell(square) {
  const flipped = board.getOrientation() === "b";
  const file = square.charCodeAt(0) - 97;
  const row = 8 - Number(square[1]);
  return { col: flipped ? 7 - file : file, row: flipped ? 7 - row : row };
}

// Arrows are drawn the way lichess draws them: a thick shaft with a round
// start and a solid triangular head, slightly see-through, on a layer whose
// units are board squares.
const SVG_NS = "http://www.w3.org/2000/svg";
const ARROW_COLORS = { "arrow-peek": "#2F6FD0", "arrow-good": "#1F7A4D", "arrow-threat": "#232838" };

function svgNode(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

// The arrow heads, one per colour, defined once for every board on the page
function arrowHeads() {
  if (document.getElementById("arrowHeads")) return;
  const defs = svgNode("defs", {});
  for (const [style, color] of Object.entries(ARROW_COLORS)) {
    const marker = svgNode("marker", { id: "head-" + style, orient: "auto", overflow: "visible", markerWidth: 4, markerHeight: 4, refX: 2.05, refY: 2 });
    marker.append(svgNode("path", { d: "M0,0 V4 L3,2 Z", fill: color }));
    defs.append(marker);
  }
  const holder = svgNode("svg", { id: "arrowHeads", width: 0, height: 0, "aria-hidden": "true" });
  holder.style.position = "absolute";
  holder.append(defs);
  document.body.append(holder);
}

// The arrow layer of a board, kept as the last child so that arrows lie on top
function arrowLayer(root) {
  let layer = root.querySelector(":scope > svg.arrow-layer");
  if (!layer) {
    arrowHeads();
    layer = svgNode("svg", { class: "arrow-layer", viewBox: "0 0 8 8" });
    root.append(layer);
  }
  return layer;
}

// 'a' and 'b' are { col, row } cells as they appear on the screen
function arrowLine(a, b, style) {
  const x1 = a.col + 0.5;
  const y1 = a.row + 0.5;
  const x2 = b.col + 0.5;
  const y2 = b.row + 0.5;
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const width = 10 / 64;
  // The shaft stops short of the square's middle; the head reaches it
  return svgNode("line", {
    x1, y1,
    x2: x2 - Math.cos(angle) * width,
    y2: y2 - Math.sin(angle) * width,
    stroke: ARROW_COLORS[style],
    "stroke-width": width,
    "stroke-linecap": "round",
    "marker-end": `url(#head-${style})`,
  });
}

function drawOverlayItem(item) {
  if (item.kind === "arrow") {
    item.node = arrowLine(boardCell(item.from), boardCell(item.to), item.style);
    arrowLayer(overlay).append(item.node);
    return;
  }
  const cell = boardCell(item.square);
  const node = item.kind === "ghost"
    ? el("div", { class: "ghost" }, el("img", { src: pieceImage(item.piece), alt: "" }))
    : el("div", { class: "mark " + item.style });
  node.style.left = cell.col * 12.5 + "%";
  node.style.top = cell.row * 12.5 + "%";
  item.node = node;
  overlay.insertBefore(node, overlay.querySelector(":scope > svg.arrow-layer"));
}

function addOverlay(item) {
  overlayItems.push(item);
  drawOverlayItem(item);
  return item;
}
const addArrow = (group, style, from, to) => addOverlay({ group, kind: "arrow", style, from, to });
const addGhost = (group, piece, square) => addOverlay({ group, kind: "ghost", piece, square });

function clearOverlay(group) {
  overlayItems = overlayItems.filter((item) => {
    if (group && item.group !== group) return true;
    item.node.remove();
    return false;
  });
}

function redrawOverlay() {
  for (const item of overlayItems) {
    item.node.remove();
    drawOverlayItem(item);
  }
}

function fadePiece(square, opacity) {
  const piece = $("board").querySelector(`.pieces g[data-square="${square}"]`);
  if (piece) piece.style.opacity = opacity;
}
function unfadePieces() {
  $("board").querySelectorAll(".pieces g[data-square]").forEach((piece) => (piece.style.opacity = ""));
}

// A short flash on the square where a piece was taken
function flashCapture(square) {
  const item = addOverlay({ group: "flash", kind: "mark", style: "mark-flash", square });
  setTimeout(() => {
    item.node.remove();
    overlayItems = overlayItems.filter((other) => other !== item);
  }, 650);
}

// The square under a point of the screen, or null outside the board
function squareAt(x, y) {
  const rect = $("board").getBoundingClientRect();
  if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return null;
  let col = Math.floor(((x - rect.left) / rect.width) * 8);
  let row = Math.floor(((y - rect.top) / rect.height) * 8);
  if (board.getOrientation() === "b") {
    col = 7 - col;
    row = 7 - row;
  }
  return "abcdefgh"[col] + (8 - row);
}

/* ---------- status ---------- */

function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (node.hidden = true), 2600);
}

function updateStatus() {
  fenInput.value = fenNow();
  const status = game.gameStatus();
  const mover = status.sideToMove === "white" ? "w" : "b";

  if (status.over) {
    game_over = true;
    aiVsAiRunning = false;
    board.disableMoveInput();
    if (status.over.startsWith("Checkmate")) {
      const winner = mover === "w" ? "b" : "w";
      if (watch) uiState.textContent = `Checkmate. ${watch[winner].name} wins.`;
      else uiState.textContent = winner === humanSide ? "Checkmate. You win!" : `Checkmate. ${sideName(winner)} wins.`;
    } else {
      uiState.textContent = status.over.replace(/^Game (is a draw|drawn)/, "Draw");
    }
    sideLabel.textContent = watch ? `Game over · ${watch.w.name} (white) against ${watch.b.name} (black)` : "Game over";
    renderWatch();
    renderCoach();
    return;
  }

  renderWatch();
  if (aiVsAiRunning) {
    uiState.textContent = watch ? `${watch[mover].name} to move` : `${sideName(mover)} to move`;
    sideLabel.textContent = watch ? `Watching ${watch.w.name} (white) against ${watch.b.name} (black)` : "Watching the computer";
  } else if (aiThinking) {
    uiState.textContent = "Thinking…";
  } else {
    humanSide = mover;
    uiState.textContent = status.check ? "Check! Your move" : "Your move";
    sideLabel.textContent = `You play ${status.sideToMove}` + (freePawns ? " · free pawns" : "");
  }
  renderCoach();
}

/* ---------- moves ---------- */

// Everything that hangs on the position on the board is dropped
function positionChanged() {
  positionToken++;
  renderMoves();
  peek.cache.clear();
  peek.hover = null;
  clearOverlay("peek");
  clearOverlay("coach");
  setRedSquare(null);
  unfadePieces();
}

let selectedPiece = null;
let dragFrom = null;

// Plays the player's move. Returns the engine's move text, or false.
function humanMove(from, to) {
  const fenBefore = fenNow();
  const piece = pieceAt(from, fenBefore);
  const peeked = peekOn ? peek.cache.get(from + to) : null;
  const result = game.move(from, to);
  if (!result) return false;

  const promotes = piece && piece.toLowerCase() === "p" && (to[1] === "8" || to[1] === "1");
  lastHuman = { fenBefore, uci: from + to + (promotes ? "q" : ""), plies };
  plies++;
  watch = null;
  lastHuman.record = recordMove(fenBefore, lastHuman.uci);
  positionChanged();
  setLastMove(from, to);
  // The reply Peek showed is the reply that is played
  forcedReply = peeked && peeked.best ? { fen: fenNow(), reply: peeked } : null;

  board.disableMoveInput();
  if (result.includes("x")) flashCapture(to);
  // The board has moved the piece itself; this brings captures, castling and
  // promotion in line. Not awaited: animations stop while the page is hidden.
  board.state.moveInputProcess.then(() => {
    board.setPosition(fenNow(), true);
    playMoveSound(result);
  });
  if (!game.gameStatus().over) uiState.textContent = "Thinking…";
  coachAfterHumanMove(lastHuman);
  // The computer replies; aiTurn() enables the move input again
  setTimeout(aiTurn, 500);
  return result;
}

function inputHandler(event) {
  board.removeMarkers(MARKER_TYPE.dot);

  if (event.type === INPUT_EVENT_TYPE.moveInputStarted) {
    playSound("click");
    // A piece is already picked and this is one of its squares: play the move
    if (selectedPiece && game.getMovesAtSquare(selectedPiece).includes(event.square)) {
      const from = selectedPiece;
      selectedPiece = null;
      if (humanMove(from, event.square)) return false;
    }
    const piece = pieceAt(event.square);
    if (piece && colorOf(piece) === sideToMove()) {
      // A piece of the side to move can always be picked, even if it can't move
      selectedPiece = event.square;
      dragFrom = event.square;
      for (const square of game.getMovesAtSquare(event.square)) board.addMarker(MARKER_TYPE.dot, square);
      return true;
    }
    selectedPiece = null;
    return false;
  }

  if (event.type === INPUT_EVENT_TYPE.moveInputCanceled) {
    selectedPiece = null;
    endDrag();
    return false;
  }

  if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
    selectedPiece = null;
    endDrag();
    return humanMove(event.squareFrom, event.squareTo);
  }
}

// A reply already worked out by Peek for the move just played
let forcedReply = null;

// Chooses and plays a move for the side to move. Resolves to
// { moveResult, uci, pv, score }, or to false if no move was made.
async function playAiMove() {
  if (game.gameStatus().over) return false;
  const epoch = gameEpoch;
  const fen = fenNow();
  try {
    let found;
    if (forcedReply && forcedReply.fen === fen) {
      found = forcedReply.reply;
      await new Promise((resolve) => setTimeout(resolve, 350));
    } else {
      found = await opponentSearch(fen, thinkingSeconds * 1000);
    }
    forcedReply = null;
    if (epoch !== gameEpoch) return false;
    // Promotions are always to a queen in game.move()
    const best = found.best;
    const moveResult = best && game.move(best.slice(0, 2), best.slice(2, 4));
    if (moveResult) {
      plies++;
      const pv = found.pv && found.pv[0] === best ? found.pv : [best];
      return { moveResult, uci: best, pv, score: found.score, instead: found.instead || null };
    }
  } catch (error) {
    if (epoch !== gameEpoch) return false;
  }
  const moveResult = game.makeAIMove();
  if (moveResult) plies++;
  return moveResult ? { moveResult, uci: null, pv: null, score: null } : false;
}

// Lets the computer play the side to move, then updates board, sound and status
async function aiTurn() {
  if (aiThinking || game_over) return false;
  aiThinking = true;
  board.disableMoveInput();
  const epoch = gameEpoch;
  const fenBefore = fenNow();
  if (!game.gameStatus().over && !aiVsAiRunning) uiState.textContent = "Thinking…";
  renderCoach();
  const played = await playAiMove();
  aiThinking = false;
  if (epoch !== gameEpoch) {
    // The position was replaced while thinking: nothing was played
    if (!game_over && !aiVsAiRunning && !reviewing) board.enableMoveInput(inputHandler);
    return false;
  }
  if (played) {
    recordMove(fenBefore, played.uci || movedBetween(fenBefore, fenNow()), played.score);
    positionChanged();
    if (played.uci) setLastMove(played.uci.slice(0, 2), played.uci.slice(2, 4));
    else setLastMove(null);
    if (played.moveResult.includes("x") && played.uci && !reviewing) flashCapture(played.uci.slice(2, 4));
    // Not awaited: the animation does not finish while the page is in the background
    if (!reviewing) board.setPosition(fenNow(), true);
    playMoveSound(played.moveResult);
    coachAfterReply(played.uci ? { fenBefore, pv: played.pv, score: played.score, instead: played.instead } : null);
  }
  if (!aiVsAiRunning && !reviewing) board.enableMoveInput(inputHandler);
  setTimeout(updateStatus, 300);
  return played ? played.moveResult : false;
}

function startNewGame() {
  abandonAiSearch();
  game.reset();
  fullStart = 1;
  startTurn = "w";
  plies = 0;
  moves.length = 0;
  watch = null;
  game_over = false;
  aiVsAiRunning = false;
  lastHuman = null;
  forcedReply = null;
  leaveReview(true);
  positionChanged();
  setLastMove(null);
  coachReset();
  board.enableMoveInput(inputHandler);
  board.setPosition(fenNow(), true);
  updateStatus();
  prepareCoach();
}

function loadPosition(fen) {
  abandonAiSearch();
  game.setFEN(fen);
  const fields = fen.trim().split(/\s+/);
  fullStart = Math.max(1, parseInt(fields[5], 10) || 1);
  startTurn = fields[1] === "b" ? "b" : "w";
  plies = 0;
  moves.length = 0;
  watch = null;
  game_over = false;
  aiVsAiRunning = false;
  lastHuman = null;
  forcedReply = null;
  leaveReview(true);
  positionChanged();
  setLastMove(null);
  coachReset();
  board.enableMoveInput(inputHandler);
  board.setPosition(fenNow(), true);
  updateStatus();
  prepareCoach();
}

// Puts the position back to where it was before the player's last move
function takeBack() {
  if (!lastHuman) return;
  const fen = lastHuman.fenBefore;
  abandonAiSearch();
  game.setFEN(fen);
  plies = lastHuman.plies;
  moves.length = plies;
  watch = null;
  game_over = false;
  aiVsAiRunning = false;
  lastHuman = null;
  forcedReply = null;
  leaveReview(true);
  positionChanged();
  setLastMove(null);
  coachReset();
  coachUi.note = "Your move is back. Have another look.";
  board.enableMoveInput(inputHandler);
  board.setPosition(fenNow(), true);
  updateStatus();
  prepareCoach();
}

/* ---------- the computer plays both sides ---------- */

// Each watched game has a number, so that the moves of one that was stopped
// or replaced are not played into the next
let watchRun = 0;

function startAiVsAiMatch() {
  if (game_over || aiVsAiRunning) return;
  aiVsAiRunning = true;
  const run = ++watchRun;
  leaveReview(true);
  coachReset();
  board.disableMoveInput();
  updateStatus();

  const live = () => run === watchRun && aiVsAiRunning && !game_over;
  async function makeAiMove() {
    if (!live()) return;
    await aiTurn();
    if (run !== watchRun) return;
    updateStatus();
    // The next move follows after a pause
    setTimeout(() => live() && makeAiMove(), 1000);
  }
  makeAiMove();
}

function stopAiVsAiMatch() {
  if (!aiVsAiRunning) return;
  aiVsAiRunning = false;
  watchRun++;
  if (!game_over && !aiThinking && !reviewing) board.enableMoveInput(inputHandler);
  updateStatus();
  prepareCoach();
}

// A new game between two characters, played by the computer
async function startWatch(white, black) {
  if (menu.open) menu.close();
  const untouched = plies === 0;
  if (!untouched && !game_over && !(await ask(`Watch ${white.name} play ${black.name}? That starts a new game.`, "Watch"))) return;
  startNewGame();
  watch = { w: white, b: black };
  store.set("watch", [white.id, black.id]);
  startAiVsAiMatch();
}

// While a game is watched, the status card names the two players and offers
// to stop; the player's own opponent is put away
function renderWatch() {
  const watching = !!watch && aiVsAiRunning;
  $("watchStop").hidden = !watching;
  $("opponentButton").hidden = !!watch && (aiVsAiRunning || game_over);
}

/* ---------- the list of moves ---------- */

// Every move of the game on the board: { fenBefore, fenAfter, uci, text, own }
const moves = [];
// The move being looked back at, or null when the board shows the game
let viewing = null;

// The position for the engine, given as the game so far: its start and every
// move since. From a bare position the engine can not know what has already
// occurred, and a winning side would walk into a draw by repetition.
function enginePosition(fen, extra = []) {
  const line = moves.map((m) => m.uci).concat(extra);
  if (!moves.length || line.some((uci) => !uci)) return "fen " + fen;
  return `fen ${moves[0].fenBefore} moves ${line.join(" ")}`;
}

// 'score' is the engine's, for the side that moved, when it is known
function recordMove(fenBefore, uci, score = null) {
  // The rules engine always promotes to a queen, whatever the move says
  if (uci && uci.length > 4) uci = uci.slice(0, 4) + "q";
  const pos = parseFen(fenBefore);
  const step = uci ? applyMove(pos, uci) : null;
  let text = step ? san(pos, uci) : "?";
  const over = game.gameStatus().over || "";
  if (over.startsWith("Checkmate")) text = text.replace(/\+?$/, "#");
  // Who is ahead after the move, from White's side. A finished game is certain.
  let ahead = forWhite(score, pos.turn);
  if (over.startsWith("Checkmate")) ahead = { mate: pos.turn === "w" ? 1 : -1, done: true };
  else if (over) ahead = { cp: 0 };
  const record = { fenBefore, fenAfter: fenNow(), uci, text, own: !!(step && step.move.own), turn: pos.turn, number: pos.full, eval: ahead };
  moves.push(record);
  return record;
}

/* ---------- who is ahead ---------- */

let evalOn = store.get("evalBar", true);
// The side at the bottom of the board
let viewFrom = "w";

// An engine score as White sees it; 'mover' is the side it was given for
function forWhite(score, mover) {
  if (!score || mover === "w") return score;
  return score.mate !== undefined ? { mate: -score.mate } : { cp: -score.cp };
}

// Draws the bar for a score from White's side; null when nothing is known yet
function showEval(score) {
  const bar = $("evalBar");
  bar.hidden = !evalOn;
  bar.classList.toggle("flipped", viewFrom === "b");
  $("evalFill").style.height = (winChance(score) * 100).toFixed(1) + "%";
  let text = "0.0";
  let words = "even";
  if (score && score.mate !== undefined) {
    const side = score.mate > 0 ? "White" : "Black";
    text = score.done ? "#" : "M" + Math.abs(score.mate);
    words = score.done ? `${side} has won` : `${side} mates in ${Math.abs(score.mate)}`;
  } else if (score) {
    const pawns = Math.max(-99, Math.min(99, score.cp / 100));
    text = (pawns > 0 ? "+" : "") + pawns.toFixed(1);
    if (Math.abs(pawns) >= 0.05) words = `${pawns > 0 ? "White" : "Black"} by ${Math.abs(pawns).toFixed(1)}`;
  }
  $("evalLabel").textContent = text;
  bar.setAttribute("aria-label", "Who is ahead: " + words);
}

// The latest score known for the position shown: the board's, or that of the
// move being looked back at
function drawEval() {
  let score = null;
  for (let i = viewing === null ? moves.length - 1 : viewing; i >= 0 && !score; i--) score = moves[i].eval;
  showEval(score);
}

function setEvalBar(on) {
  evalOn = on;
  store.set("evalBar", on);
  setSwitch($("evalToggle"), on);
  drawEval();
}
$("evalToggle").addEventListener("click", () => setEvalBar(!evalOn));

const moveLabel = (m) => `${m.number}${m.turn === "w" ? "." : "..."} ${m.text}`;

function renderMoves() {
  const list = $("moveList");
  const shown = viewing === null ? moves.length - 1 : viewing;
  const items = [];
  moves.forEach((m, i) => {
    if (m.turn === "w" || i === 0) items.push(el("span", { class: "move-no", text: m.number + (m.turn === "w" ? "." : "...") }));
    items.push(
      el("button", {
        type: "button",
        class: "move" + (m.own ? " own" : ""),
        text: m.text,
        title: m.own ? "Takes a piece of its own side" : null,
        "aria-current": i === shown ? "true" : null,
        onclick: () => viewMove(i),
      })
    );
  });
  list.replaceChildren(...items);
  $("movesEmpty").hidden = moves.length > 0;
  $("copyMoves").hidden = moves.length === 0;
  drawEval();
  const current = list.querySelector('[aria-current="true"]');
  if (current) list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight + current.offsetHeight + 6);
}

// Shows the position after an earlier move. The game itself is not touched,
// and a game being watched carries on meanwhile.
function viewMove(index) {
  if (index < 0 || index >= moves.length) return;
  if (index === moves.length - 1) {
    if (reviewing) leaveReview();
    return;
  }
  if (reviewing) clearOverlay("review");
  reviewing = true;
  viewing = index;
  const m = moves[index];
  board.disableMoveInput();
  clearOverlay("peek");
  clearOverlay("coach");
  unfadePieces();
  setRedSquare(null);
  board.removeMarkers(MARK.last);
  board.setPosition(m.fenAfter, false);
  if (m.uci) {
    board.addMarker(MARK.last, m.uci.slice(0, 2));
    board.addMarker(MARK.last, m.uci.slice(2, 4));
  }
  $("reviewText").textContent = `Looking back at ${moveLabel(m)}`;
  reviewBar.hidden = false;
  renderMoves();
  renderCoach();
}

$("copyMoves").addEventListener("click", () => {
  const text = moves.map((m, i) => (m.turn === "w" || i === 0 ? moveLabel(m) : m.text)).join(" ");
  navigator.clipboard
    .writeText(text)
    .then(() => toast("Moves copied."))
    .catch(() => toast("Copying did not work."));
});

// Left and right arrow keys step through the moves
document.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  if (document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  if (!moves.length) return;
  const at = viewing === null ? moves.length - 1 : viewing;
  const next = at + (event.key === "ArrowLeft" ? -1 : 1);
  if (next < 0 || next >= moves.length) return;
  event.preventDefault();
  viewMove(next);
});

/* ---------- dragging: the red square and Peek ---------- */

const PEEK_MS = 600;
const peek = {
  cache: new Map(), // "e2e4" -> { best, pv, score, fenAfter } for the position on the board
  hover: null,
  busy: false,
  waiting: null,
};

function isLegalMove(from, to) {
  if (game.getMovesAtSquare(from).includes(to)) return true;
  // The list misses some legal moves (blocking a check, for one), so the move is tried
  const saved = fenNow();
  const ok = game.move(from, to);
  if (ok) game.setFEN(saved);
  return !!ok;
}

function endDrag() {
  dragFrom = null;
  peek.hover = null;
  setRedSquare(null);
  clearOverlay("peek");
  unfadePieces();
}

function dragMoved(x, y) {
  if (!dragFrom || !document.querySelector(".cm-chessboard-draggable-piece")) return;
  const square = squareAt(x, y);
  if (square === peek.hover) return;
  peek.hover = square;
  clearOverlay("peek");
  unfadePieces();
  setRedSquare(null);
  if (!square || square === dragFrom) return;

  // The red square: the piece under the one being dragged is your own
  const source = pieceAt(dragFrom);
  const target = pieceAt(square);
  if (source && target && colorOf(source) === colorOf(target) && target.toLowerCase() !== "k") setRedSquare(square);

  if (!peekOn || !source || !isLegalMove(dragFrom, square)) return;
  addGhost("peek", source, square);
  showPeekReply(dragFrom, square);
}

// Shows the computer's answer to the move from -> to, once it is known
function showPeekReply(from, to) {
  const key = from + to;
  const known = peek.cache.get(key);
  if (known) {
    drawPeekReply(from, to, known);
    return;
  }
  peek.waiting = { from, to, token: positionToken };
  runPeek();
}

async function runPeek() {
  if (peek.busy || !peek.waiting) return;
  const { from, to, token } = peek.waiting;
  peek.waiting = null;
  peek.busy = true;
  const key = from + to;
  try {
    const saved = fenNow();
    const mover = pieceAt(from, saved);
    const promotes = mover && mover.toLowerCase() === "p" && (to[1] === "8" || to[1] === "1");
    let result = null;
    if (game.move(from, to)) {
      const fenAfter = fenNow();
      const over = game.gameStatus().over;
      if (strongEngine.failed && !over) {
        // No strong engine: the built-in one answers, as it will in the game
        const answered = game.makeAIMove();
        result = { best: answered ? movedBetween(fenAfter, fenNow()) : null, pv: null, score: null, fenAfter };
        game.setFEN(saved);
      } else {
        game.setFEN(saved);
        if (over) result = { best: null, fenAfter };
        else {
          const found = await opponentSearch(fenAfter, PEEK_MS, [from + to + (promotes ? "q" : "")]);
          result = { best: found.best, pv: found.pv, score: found.score, instead: found.instead || null, fenAfter };
        }
      }
    }
    if (result && token === positionToken) {
      peek.cache.set(key, result);
      if (dragFrom === from && peek.hover === to) drawPeekReply(from, to, result);
    }
  } catch (error) {
    /* the search was abandoned: nothing to show */
  }
  peek.busy = false;
  runPeek();
}

function drawPeekReply(from, to, result) {
  if (!result.best) return;
  const step = applyMove(parseFen(result.fenAfter), result.best);
  if (!step) return;
  const m = step.move;
  addGhost("peek", m.promotion ? (m.color === "w" ? "Q" : "q") : m.piece, m.to);
  addArrow("peek", "arrow-peek", m.from, m.to);
  fadePiece(m.from, 0.28);
}

// The move that leads from one position to the next, as "e7e5": used only
// when the built-in engine answers, which does not say what it played
function movedBetween(fenA, fenB) {
  const a = parseFen(fenA);
  const b = parseFen(fenB).squares;
  const mover = a.turn;
  const left = Object.keys(a.squares).filter((sq) => colorOf(a.squares[sq]) === mover && !b[sq]);
  const arrived = Object.keys(b).filter((sq) => colorOf(b[sq]) === mover && a.squares[sq] !== b[sq]);
  const kingFirst = (list, squares) => list.sort((x, y) => (squares[y].toLowerCase() === "k") - (squares[x].toLowerCase() === "k"))[0];
  const from = kingFirst(left, a.squares);
  const to = kingFirst(arrived, b);
  return from && to ? from + to : null;
}

function pointOf(event) {
  const touch = event.touches && event.touches[0];
  return touch ? { x: touch.clientX, y: touch.clientY } : { x: event.clientX, y: event.clientY };
}

document.addEventListener("mousemove", (event) => dragMoved(event.clientX, event.clientY));
document.addEventListener(
  "touchmove",
  (event) => {
    if (!dragFrom || !document.querySelector(".cm-chessboard-draggable-piece")) return;
    // The page must not scroll while a piece is carried
    event.preventDefault();
    const point = pointOf(event);
    dragMoved(point.x, point.y);
  },
  { passive: false }
);
window.addEventListener("resize", () => {
  clearOverlay("peek");
  unfadePieces();
});

/* ---------- the coach ---------- */

const coachUi = {
  note: null, // a plain line from the coach
  judging: false,
  judgement: null, // what explainJudgement() returned for the player's last move
  more: false, // an inaccuracy has been opened
  praise: null,
  reply: null, // the computer's last move: { fenBefore, pv, score, headline, selfCapture }
  why: null,
  best: null,
  read: null,
  busy: null, // "best" or "read" while the engine is asked
};

function coachReset() {
  Object.assign(coachUi, { note: null, judging: false, judgement: null, more: false, praise: null, reply: null, why: null, best: null, read: null, busy: null });
  renderCoach();
}

const coachAvailable = () => coachOn && !strongEngine.failed && !(coachEngine && coachEngine.failed);

// Starts the coach's look at the position the player is about to move in
function prepareCoach() {
  if (!coachAvailable() || aiVsAiRunning || game_over) return;
  getCoach().prepare(fenNow()).catch(() => {});
}

function coachAfterHumanMove(move) {
  Object.assign(coachUi, { note: null, judgement: null, more: false, praise: null, reply: null, why: null, best: null, read: null, busy: null });
  if (!coachAvailable() || aiVsAiRunning) {
    renderCoach();
    return;
  }
  coachUi.judging = true;
  renderCoach();
  const asked = move;
  getCoach()
    .judgeMove(move.fenBefore, move.uci)
    .then((judgement) => {
      // The coach's score for the move also feeds the bar beside the board
      if (judgement && asked.record && !asked.record.eval) {
        asked.record.eval = forWhite(judgement.played.score, judgement.me);
        drawEval();
      }
      if (lastHuman !== asked) return;
      coachUi.judging = false;
      const said = judgement && explainJudgement(judgement);
      if (said && said.quiet) coachUi.praise = said.praise;
      else if (said) coachUi.judgement = { ...said, fen: judgement.fen };
      renderCoach();
    })
    .catch(() => {
      if (lastHuman !== asked) return;
      coachUi.judging = false;
      renderCoach();
    });
}

function coachAfterReply(reply) {
  Object.assign(coachUi, { why: null, best: null, read: null, busy: null, note: null });
  coachUi.reply = null;
  if (reply && coachAvailable() && !aiVsAiRunning) {
    const said = explainReply(reply.fenBefore, reply.pv, reply.score);
    if (said && reply.instead) {
      // The opponent's style chose this move over the engine's own
      const other = applyMove(parseFen(reply.fenBefore), reply.instead);
      if (other) said.sentences.push(`That is ${opponent.name}'s style. The strongest move was ${phrase(other.move)}.`);
    }
    if (said) coachUi.reply = { ...reply, said };
  }
  renderCoach();
  prepareCoach();
}

function toggleWhy() {
  clearOverlay("coach");
  if (coachUi.why) {
    coachUi.why = null;
  } else {
    coachUi.why = coachUi.reply.said;
    coachUi.best = null;
    coachUi.read = null;
    const arrow = coachUi.why.arrow;
    if (arrow && !reviewing) addArrow("coach", "arrow-threat", arrow.from, arrow.to);
  }
  renderCoach();
}

function toggleBest() {
  clearOverlay("coach");
  setRedSquare(null);
  if (coachUi.best) {
    coachUi.best = null;
    renderCoach();
    return;
  }
  const token = positionToken;
  coachUi.busy = "best";
  coachUi.read = null;
  coachUi.why = null;
  renderCoach();
  getCoach()
    .bestMove(fenNow())
    .then((best) => {
      if (token !== positionToken) return;
      coachUi.busy = null;
      coachUi.best = best || { text: "There is no move to make here." };
      if (best && !reviewing) {
        addArrow("coach", "arrow-good", best.from, best.to);
        if (best.selfCapture) setRedSquare(best.to);
      }
      renderCoach();
    })
    .catch(() => {
      if (token !== positionToken) return;
      coachUi.busy = null;
      renderCoach();
    });
}

function toggleRead() {
  clearOverlay("coach");
  setRedSquare(null);
  if (coachUi.read) {
    coachUi.read = null;
    renderCoach();
    return;
  }
  const token = positionToken;
  coachUi.busy = "read";
  coachUi.best = null;
  coachUi.why = null;
  renderCoach();
  getCoach()
    .read(fenNow())
    .then((read) => {
      if (token !== positionToken) return;
      coachUi.busy = null;
      coachUi.read = read;
      if (!reviewing) for (const arrow of read.arrows) addArrow("coach", "arrow-threat", arrow.from, arrow.to);
      renderCoach();
    })
    .catch(() => {
      if (token !== positionToken) return;
      coachUi.busy = null;
      renderCoach();
    });
}

// Shows the better move on the position before the player's move
function enterReview() {
  const said = coachUi.judgement;
  if (!said || reviewing) return;
  reviewing = true;
  $("reviewText").textContent = "Looking back at your move.";
  board.disableMoveInput();
  clearOverlay("peek");
  clearOverlay("coach");
  unfadePieces();
  board.removeMarkers(MARK.last);
  board.setPosition(said.fen, false);
  addArrow("review", "arrow-good", said.better.from, said.better.to);
  setRedSquare(said.better.selfCapture ? said.better.to : null);
  reviewBar.hidden = false;
  renderCoach();
}

function leaveReview(silent) {
  if (!reviewing) return;
  reviewing = false;
  viewing = null;
  clearOverlay("review");
  setRedSquare(null);
  reviewBar.hidden = true;
  if (silent) return;
  board.setPosition(fenNow(), false);
  drawLastMove();
  renderMoves();
  if (!game_over && !aiThinking && !aiVsAiRunning) board.enableMoveInput(inputHandler);
  renderCoach();
}

const chip = (text, onclick, props = {}) => el("button", { type: "button", class: "chip", text, onclick, ...props });

function judgementBlock(said) {
  if (said.grade === "inaccuracy" && !coachUi.more) {
    return el(
      "div",
      { class: "coach-block" },
      el("p", { class: "coach-note", text: said.headline.replace(" is an inaccuracy.", " is a small inaccuracy.") }),
      el("div", { class: "chips" }, chip("Tell me more", () => { coachUi.more = true; renderCoach(); }), chip("Take it back", takeBack))
    );
  }
  const parts = [el("p", { class: "coach-headline", text: said.headline })];
  if (said.idea) {
    parts.push(el("div", { class: "coach-part" }, el("p", { class: "coach-label", text: "Your idea" }), el("p", { text: said.idea })));
  }
  parts.push(
    el(
      "div",
      { class: "coach-part" },
      el("p", { class: "coach-label", text: "The problem" }),
      said.problem.map((text) => el("p", { text })),
      said.line ? el("p", { class: "coach-line", text: "The line: " + said.line }) : null
    )
  );
  if (reviewing) {
    const better = said.better;
    parts.push(
      el(
        "div",
        { class: "coach-part" },
        el("p", { class: "coach-title" }, el("span", { text: better.title }), better.selfCapture ? el("span", { class: "tag-self", text: "Self-capture" }) : null),
        better.text.map((text) => el("p", { text })),
        better.line ? el("p", { class: "coach-line", text: "The line: " + better.line }) : null
      )
    );
  }
  const habit = (reviewing && said.better.habit) || said.habit;
  if (habit) parts.push(el("div", { class: "habit" }, el("p", {}, el("strong", { text: "Habit to build: " }), habit)));
  parts.push(
    el(
      "div",
      { class: "chips" },
      reviewing ? chip("Hide the better move", () => leaveReview()) : chip("Show the better move", enterReview, { class: "chip primary" }),
      chip("Take it back", takeBack)
    )
  );
  return el("div", { class: "coach-block" }, parts);
}

function replyBlock(reply) {
  const said = reply.said;
  return el(
    "div",
    { class: "coach-block" },
    el("p", { class: "coach-note" }, said.headline, said.selfCapture ? [" ", el("span", { class: "tag-self", text: "Self-capture" })] : null),
    coachUi.why ? coachUi.why.sentences.map((text) => el("p", { text })) : null
  );
}

function toolsBlock() {
  const myTurn = !game_over && !aiThinking && !aiVsAiRunning && !reviewing;
  const chips = [];
  if (coachUi.reply) chips.push(chip("Why this move?", toggleWhy, { "aria-pressed": String(!!coachUi.why) }));
  chips.push(chip("Best move", toggleBest, { "aria-pressed": String(!!coachUi.best), disabled: !myTurn }));
  chips.push(chip("What should I think about?", toggleRead, { "aria-pressed": String(!!coachUi.read), disabled: !myTurn }));
  const parts = [el("div", { class: "chips" }, chips)];
  if (coachUi.busy) parts.push(el("p", { class: "coach-wait", text: "Let me look…" }));
  if (coachUi.best) {
    parts.push(el("p", { text: coachUi.best.text }));
    if (coachUi.best.line) parts.push(el("p", { class: "coach-line", text: "The line: " + coachUi.best.line }));
  }
  if (coachUi.read) {
    const read = coachUi.read;
    parts.push(el("p", { class: "coach-title", text: read.verdict }));
    parts.push(
      el(
        "ul",
        { class: "coach-list" },
        read.points.map((point) => el("li", {}, point.lead ? el("strong", { text: point.lead + " " }) : null, point.text))
      )
    );
    if (read.checklist) {
      parts.push(
        el(
          "ul",
          { class: "checklist", "aria-label": "Opening checklist" },
          read.checklist.map((item) =>
            el("li", {}, el("span", { class: "check-box" + (item.done ? " done" : ""), "aria-hidden": "true", text: item.done ? "✓" : "" }), (item.done ? "Done: " : "To do: ") + item.text)
          )
        )
      );
    }
  }
  return el("div", { class: "coach-block" }, parts);
}

function renderCoach() {
  coachCard.classList.toggle("off", !coachOn);
  if (!coachOn) return;
  coachBody.replaceChildren();
  coachPill.hidden = true;

  if (!coachAvailable()) {
    coachBody.append(el("p", { class: "coach-note", text: "The coach could not start on this device. The game itself still works." }));
    return;
  }
  if (aiVsAiRunning) {
    coachBody.append(el("p", { class: "coach-note", text: "I'm watching this one too. I'll be back when you play." }));
    return;
  }

  const said = coachUi.judgement;
  if (said) {
    coachPill.hidden = false;
    coachPill.textContent = said.pill;
    coachPill.className = "pill" + (said.grade === "inaccuracy" ? " light" : "");
  } else if (coachUi.praise) {
    coachPill.hidden = false;
    coachPill.textContent = "Best move";
    coachPill.className = "pill good";
  }

  if (coachUi.judging) coachBody.append(el("div", { class: "coach-block" }, el("p", { class: "coach-wait", text: "Looking at your move…" })));
  else if (said) coachBody.append(judgementBlock(said));
  else if (coachUi.praise) coachBody.append(el("div", { class: "coach-block" }, el("p", { class: "coach-note", text: coachUi.praise })));

  if (coachUi.reply) coachBody.append(replyBlock(coachUi.reply));
  else if (!said && !coachUi.judging && !coachUi.praise) {
    const note = game_over ? "That's the game. Start a new one whenever you like." : coachUi.note || "I'll speak up when a move matters.";
    coachBody.append(el("div", { class: "coach-block" }, el("p", { class: "coach-note", text: note })));
  }

  if (!game_over) coachBody.append(toolsBlock());
}

/* ---------- the menu and its controls ---------- */

const menu = $("menu");
$("menuOpen").addEventListener("click", () => {
  fenInput.value = fenNow();
  menu.showModal();
});
$("menuClose").addEventListener("click", () => menu.close());
// A click on the dimmed page behind a dialog closes it
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });
}

function setSwitch(button, on) {
  button.setAttribute("aria-checked", String(on));
}

function setSound(on) {
  soundEnabled = on;
  store.set("sound", on);
  $("soundToggle").setAttribute("aria-pressed", String(on));
  $("soundToggle").setAttribute("aria-label", on ? "Move sounds, on" : "Move sounds, off");
  setSwitch($("soundSwitch"), on);
}
$("soundToggle").addEventListener("click", () => setSound(!soundEnabled));
$("soundSwitch").addEventListener("click", () => setSound(!soundEnabled));

function setMusic(on) {
  if (on && !music.supported) {
    toast("This browser can't play the music.");
    on = false;
  }
  musicOn = on;
  store.set("music", on);
  if (on) music.start();
  else music.stop();
  $("musicToggle").setAttribute("aria-pressed", String(on));
  $("musicToggle").setAttribute("aria-label", on ? "Calm background music, on" : "Calm background music, off");
  setSwitch($("musicSwitch"), on);
}
$("musicToggle").addEventListener("click", () => setMusic(!musicOn));
$("musicSwitch").addEventListener("click", () => setMusic(!musicOn));

function setCoach(on) {
  coachOn = on;
  store.set("coach", on);
  setSwitch($("coachToggle"), on);
  if (!on) {
    leaveReview();
    clearOverlay("coach");
    setRedSquare(null);
  }
  renderCoach();
  if (on) prepareCoach();
}
$("coachToggle").addEventListener("click", () => setCoach(!coachOn));

function setPeek(on) {
  peekOn = on;
  setSwitch(peekButton, on);
  peek.cache.clear();
  clearOverlay("peek");
  unfadePieces();
  toast(on ? "Peek is on. Hold a piece over a square to see the reply." : "Peek is off.");
}
peekButton.addEventListener("click", () => setPeek(!peekOn));

function setThinkingTime(seconds) {
  thinkingSeconds = seconds;
  store.set("think", seconds);
  game.setThinkingTime(seconds);
  for (const button of $("thinkingTime").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.seconds) === seconds));
  }
}
$("thinkingTime").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-seconds]");
  if (button) setThinkingTime(Number(button.dataset.seconds));
});

/* ---------- the opponent ---------- */

const opponentDialog = $("opponentDialog");

// A character's portrait (drawn by tools/make-portraits.js)
function avatar(character, size = "") {
  return el("span", { class: "avatar " + size }, el("img", { src: `assets/images/people/${character.id}.svg`, alt: "" }));
}

function renderOpponent() {
  $("opponentAvatar").replaceWith(Object.assign(avatar(opponent), { id: "opponentAvatar" }));
  $("opponentName").textContent = opponent.name;
  $("opponentLevel").textContent = `${levelOf(opponent).name} · ${STYLES[opponent.style]}`;
  $("opponentSummary").textContent = `${opponent.name} (${levelOf(opponent).name}). ${opponent.text}`;
  // One section per level, three people in each
  $("castList").replaceChildren(
    ...LEVELS.map((level) =>
      el(
        "section",
        { class: "cast-level", "aria-labelledby": "level-" + level.id },
        el("div", { class: "cast-level-head" }, el("h3", { id: "level-" + level.id, text: level.name }), el("p", { class: "muted", text: level.text })),
        el(
          "div",
          { class: "cast" },
          CHARACTERS.filter((character) => character.level === level.id).map((character) =>
            el(
              "button",
              { type: "button", class: "cast-card", "aria-pressed": String(character === opponent), onclick: () => setOpponent(character) },
              avatar(character, "large"),
              el("span", { class: "cast-name", text: character.name }),
              el("span", { class: "cast-style", text: STYLES[character.style] }),
              el("span", { class: "cast-text", text: character.text }),
              character.rule === "freePawns" ? el("span", { class: "cast-rule", text: freePawns ? "Free pawns are on" : "Best with free pawns on" }) : null
            )
          )
        )
      )
    )
  );
}

// The new opponent plays from the computer's next move
function setOpponent(character, remember = true) {
  const changed = character !== opponent;
  opponent = character;
  if (remember) store.set("opponent", character.id);
  renderOpponent();
  // What Peek worked out belongs to the old opponent
  peek.cache.clear();
  forcedReply = null;
  if (opponentDialog.open) opponentDialog.close();
  if (remember && changed) {
    toast(`You are now playing ${character.name}.`);
    offerRule(character);
  }
}

// A character built around the free pawn rule offers to switch it on
async function offerRule(character) {
  if (character.rule !== "freePawns" || freePawns || !canFreePawns) return;
  const untouched = !lastHuman && plies === 0;
  const question =
    `${character.name} plays best with free pawns on: pawns may also step sideways and back. Turn the rule on?` +
    (untouched || game_over ? "" : " That starts a new game.");
  if (await ask(question, "Turn on", "Not now")) setFreePawns(true, true);
}

function openOpponents() {
  if (menu.open) menu.close();
  opponentDialog.showModal();
}
$("opponentButton").addEventListener("click", openOpponents);
$("opponentMenuButton").addEventListener("click", openOpponents);
$("opponentClose").addEventListener("click", () => opponentDialog.close());

// The pawn rule changes what a legal move is, so it comes with a new game
// ('agreed': the player has already been asked)
async function setFreePawns(on, agreed = false) {
  if (on === freePawns) return;
  if (menu.open) menu.close();
  if (!canFreePawns) {
    toast("Reload the page to use this rule.");
    return;
  }
  const untouched = !lastHuman && plies === 0;
  const question = on
    ? "Turn free pawns on? That starts a new game."
    : "Turn free pawns off? That starts a new game.";
  if (!agreed && !untouched && !game_over && !(await ask(question, "New game"))) return;
  freePawns = on;
  store.set("freePawns", on);
  game.setFreePawns(on);
  strongEngine.variant = variantName();
  if (coachEngine) coachEngine.variant = variantName();
  if (coach) coach.forget();
  setSwitch($("pawnToggle"), on);
  // A card says whether its rule is on
  renderOpponent();
  startNewGame();
  toast(on ? "Free pawns are on." : "Free pawns are off.");
  if (on && !store.get("pawnGuideSeen", false)) openGuide(PAWN_GUIDE);
}
$("pawnToggle").addEventListener("click", () => setFreePawns(!freePawns));

// Watch a game: any two of the cast. Ivo, who plays gambits with his own
// pieces, against Zara, who attacks, is the pair to start with.
const savedWatch = store.get("watch", null) || [];
for (const [id, fallback] of [["watchWhite", "ivo"], ["watchBlack", "zara"]]) {
  const select = $(id);
  for (const level of LEVELS) {
    select.append(el("optgroup", { label: level.name }, CHARACTERS.filter((c) => c.level === level.id).map((c) => el("option", { value: c.id, text: `${c.name} · ${STYLES[c.style]}` }))));
  }
  select.value = (characterById(savedWatch[id === "watchWhite" ? 0 : 1]) || characterById(fallback)).id;
}
$("aiVsAi").addEventListener("click", () => startWatch(characterById($("watchWhite").value), characterById($("watchBlack").value)));
$("stopAiVsAi").addEventListener("click", () => {
  stopAiVsAiMatch();
  menu.close();
});
$("watchStop").addEventListener("click", stopAiVsAiMatch);

$("copyFEN").addEventListener("click", () => {
  navigator.clipboard
    .writeText(fenNow())
    .then(() => toast("Position code copied."))
    .catch(() => toast("Copying did not work. Select the code and copy it by hand."));
});

$("setFEN").addEventListener("click", () => {
  const wanted = fenInput.value.trim();
  if (!/^([pnbrqkPNBRQK1-8]+\/){7}[pnbrqkPNBRQK1-8]+(\s|$)/.test(wanted)) {
    toast("That is not a position code.");
    return;
  }
  loadPosition(wanted);
  menu.close();
});

/* ---------- main buttons ---------- */

function ask(question, yes, no = "Keep playing") {
  const dialog = $("confirmDialog");
  $("confirmText").textContent = question;
  $("confirmYes").textContent = yes;
  $("confirmNo").textContent = no;
  return new Promise((resolve) => {
    const done = (answer) => () => {
      dialog.close();
      resolve(answer);
    };
    $("confirmYes").onclick = done(true);
    $("confirmNo").onclick = done(false);
    dialog.oncancel = () => resolve(false);
    dialog.showModal();
  });
}

$("reset").addEventListener("click", async () => {
  const untouched = !lastHuman && fenNow().startsWith("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w");
  if (untouched || game_over || (await ask("Start a new game? This one will be lost.", "New game"))) startNewGame();
});

$("makeMove").addEventListener("click", () => {
  if (reviewing) leaveReview();
  coachUi.judgement = null;
  coachUi.praise = null;
  lastHuman = null;
  watch = null;
  aiTurn();
});

$("flipBoard").addEventListener("click", () => {
  // The board turns over a moment later; the bar is told which way now
  viewFrom = viewFrom === "w" ? "b" : "w";
  board.setOrientation(viewFrom, true);
  drawEval();
  redrawOverlay();
});

$("reviewBack").addEventListener("click", () => leaveReview());

/* ---------- picture of the board ---------- */

const shareDialog = $("shareModal");
const boardCanvas = $("boardCanvas");
let pieceImages = null;

function loadPieceImages() {
  if (!pieceImages) {
    pieceImages = Promise.all(
      [..."PNBRQKpnbrqk"].map(
        (piece) =>
          new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve([piece, img]);
            img.onerror = reject;
            img.src = pieceImage(piece);
          })
      )
    ).then((pairs) => Object.fromEntries(pairs));
  }
  return pieceImages;
}

async function renderBoardImage() {
  const size = 800;
  const top = 96;
  const edge = 10;
  const cell = (size - edge * 2) / 8;
  boardCanvas.width = size;
  boardCanvas.height = size + top;
  const ctx = boardCanvas.getContext("2d");
  const flipped = board.getOrientation() === "b";

  ctx.fillStyle = "#FBF4E4";
  ctx.fillRect(0, 0, size, size + top);
  ctx.fillStyle = "#232838";
  ctx.font = '600 40px "Fredoka", "Trebuchet MS", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("fairchess.com", size / 2, top / 2);

  ctx.fillRect(0, top, size, size);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? "#F4EBD0" : "#A9D3A2";
      ctx.fillRect(edge + col * cell, top + edge + row * cell, cell, cell);
    }
  }
  ctx.font = `700 ${cell * 0.18}px "Nunito", sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#47663F";
  for (let i = 0; i < 8; i++) {
    ctx.fillText(flipped ? String(i + 1) : String(8 - i), edge + 4, top + edge + i * cell + cell * 0.22);
    ctx.fillText("abcdefgh"[flipped ? 7 - i : i], edge + i * cell + cell * 0.82, top + edge + 8 * cell - 5);
  }

  let images = null;
  try {
    images = await loadPieceImages();
  } catch (error) {
    images = null;
  }
  const squares = parseFen(fenNow()).squares;
  for (const [square, piece] of Object.entries(squares)) {
    const file = square.charCodeAt(0) - 97;
    const row = 8 - Number(square[1]);
    const x = edge + (flipped ? 7 - file : file) * cell;
    const y = top + edge + (flipped ? 7 - row : row) * cell;
    if (images) ctx.drawImage(images[piece], x + cell * 0.03, y + cell * 0.03, cell * 0.94, cell * 0.94);
    else {
      // The piece pictures could not be loaded: a letter stands in
      ctx.fillStyle = colorOf(piece) === "w" ? "#FFFDF5" : "#232838";
      ctx.beginPath();
      ctx.arc(x + cell / 2, y + cell / 2, cell * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colorOf(piece) === "w" ? "#232838" : "#FFFDF5";
      ctx.font = `700 ${cell * 0.4}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(piece.toUpperCase(), x + cell / 2, y + cell / 2);
    }
  }
}

$("shareButton").addEventListener("click", async () => {
  menu.close();
  await renderBoardImage();
  shareDialog.showModal();
});
$("shareClose").addEventListener("click", () => shareDialog.close());
$("downloadImage").addEventListener("click", () => {
  const link = el("a", { download: `fairchess-${new Date().toISOString().split("T")[0]}.png`, href: boardCanvas.toDataURL("image/png") });
  document.body.appendChild(link);
  link.click();
  link.remove();
});

/* ---------- the three-step guide ---------- */

// A small picture of a board: pieces from a position code, with marks
function renderMiniBoard(root, placement, marks = {}) {
  root.replaceChildren();
  const at = (node, square) => {
    node.style.left = (square.charCodeAt(0) - 97) * 12.5 + "%";
    node.style.top = (8 - Number(square[1])) * 12.5 + "%";
    return node;
  };
  for (const square of marks.last || []) root.append(at(el("div", { class: "mark mark-last" }), square));
  for (const square of marks.red || []) root.append(at(el("div", { class: "mark mark-red" }), square));
  const squares = parseFen(placement).squares;
  for (const [square, piece] of Object.entries(squares)) {
    const faded = (marks.fade || []).includes(square);
    root.append(at(el("div", { class: "piece" + (faded ? " faded" : "") }, el("img", { src: pieceImage(piece), alt: "" })), square));
  }
  for (const [square, piece] of Object.entries(marks.ghosts || {})) {
    root.append(at(el("div", { class: "ghost" }, el("img", { src: pieceImage(piece), alt: "" })), square));
  }
  for (const square of marks.dots || []) root.append(at(el("div", { class: "dot" }), square));
  if (marks.arrow) {
    const cell = (square) => ({ col: square.charCodeAt(0) - 97, row: 8 - Number(square[1]) });
    arrowLayer(root).append(arrowLine(cell(marks.arrow.from), cell(marks.arrow.to), "arrow-peek"));
  }
  if (marks.held) {
    const held = at(el("div", { class: "piece held" }, el("img", { src: pieceImage(marks.held.piece), alt: "" })), marks.held.square);
    held.style.left = `calc(${held.style.left} - 1%)`;
    held.style.top = `calc(${held.style.top} - 3.4%)`;
    root.append(held);
  }
}

const eyeIcon = () => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "32");
  svg.setAttribute("height", "32");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "#2F6FD0");
  svg.setAttribute("stroke-width", "2.3");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle>';
  return svg;
};

const GUIDE = [
  {
    // White drags the rook from f1 onto its own pawn on f2
    board: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1",
    marks: { red: ["f2"], fade: ["f1"], held: { square: "f2", piece: "R" } },
    text: () => [
      el("h2", { id: "guideTitle", text: "You can capture your own pieces" }),
      el("p", { text: "Everything else is normal chess. Drag a piece onto one of your own and it is captured. Only the king is safe." }),
      el("div", { class: "with-swatch" }, el("span", { class: "swatch", "aria-hidden": "true" }), el("p", { text: "The square turns red, so you always know before you let go." })),
    ],
  },
  {
    // A back-rank check: the white king escapes by taking its own pawn
    board: "6k1/5ppp/8/8/8/8/5PPP/4r1K1",
    marks: { last: ["e8", "e1"], red: ["h2"], fade: ["g1"], held: { square: "h2", piece: "K" } },
    text: () => [
      el("h2", { id: "guideTitle", text: "Why would you?" }),
      el("p", { text: "In normal chess this is checkmate. Here the king takes its own pawn and walks free." }),
      el("p", { text: "Your own pieces are never truly in your way. Sometimes giving one up is the best move on the board." }),
    ],
  },
  {
    // Peek: the knight held over g5, and the reply h7 to h6
    board: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1",
    marks: { fade: ["f3", "h7"], ghosts: { g5: "N", h6: "p" }, arrow: { from: "h7", to: "h6" } },
    text: () => [
      el("h2", { id: "guideTitle" }, eyeIcon(), "Peek before you move"),
      el("p", { text: "Turn Peek on and hold a piece over a square. You see your move and the reply the computer will play." }),
      el("p", { text: "Nothing is played until you let go." }),
    ],
  },
];

// Shown the first time the free pawn rule is switched on
const PAWN_GUIDE = [
  {
    // The white pawn on e4: forward as always, and now also sideways and back
    board: "4k3/8/8/3p4/4P3/8/8/4K3",
    marks: { dots: ["e5", "d4", "f4", "e3"], red: [], last: ["d5"] },
    text: () => [
      el("h2", { id: "guideTitle", text: "Pawns can step sideways and back" }),
      el("p", { text: "A pawn still moves one square forward. With free pawns it may also step one square sideways or backwards, onto an empty square." }),
      el("p", { text: "Taking stays as it was: one square diagonally forward. Here the pawn on e4 can still take the black pawn on d5. A pawn never takes sideways or backwards." }),
    ],
  },
];
PAWN_GUIDE.seenKey = "pawnGuideSeen";
PAWN_GUIDE.kicker = "The free pawn rule";
GUIDE.seenKey = "guideSeen";
GUIDE.kicker = "How this chess is different";

const guide = $("guide");
let guideSteps = GUIDE;
let guideStep = 0;

function renderGuide() {
  const step = guideSteps[guideStep];
  const last = guideStep === guideSteps.length - 1;
  document.querySelector(".guide-kicker").textContent = guideSteps.kicker;
  $("guideCount").textContent = guideSteps.length > 1 ? `Step ${guideStep + 1} of ${guideSteps.length}` : "";
  renderMiniBoard($("guideBoard"), step.board, step.marks);
  $("guideText").replaceChildren(...step.text());
  $("guideDots").replaceChildren(...(guideSteps.length > 1 ? guideSteps.map((_, i) => el("span", { class: i === guideStep ? "on" : "" })) : []));
  $("guideBack").hidden = guideStep === 0;
  $("guideSkip").hidden = guideSteps.length === 1;
  $("guideNext").textContent = last ? (guideSteps.length === 1 ? "Got it" : "Start playing") : "Next";
}

function openGuide(steps = GUIDE) {
  guideSteps = steps;
  guideStep = 0;
  renderGuide();
  if (menu.open) menu.close();
  guide.showModal();
}

function closeGuide() {
  if (guide.open) guide.close();
}

$("guideNext").addEventListener("click", () => {
  if (guideStep === guideSteps.length - 1) closeGuide();
  else {
    guideStep++;
    renderGuide();
  }
});
$("guideBack").addEventListener("click", () => {
  guideStep = Math.max(0, guideStep - 1);
  renderGuide();
});
$("guideSkip").addEventListener("click", closeGuide);
guide.addEventListener("close", () => store.set(guideSteps.seenKey, true));
$("showGuide").addEventListener("click", () => openGuide(GUIDE));
$("showGuideMenu").addEventListener("click", () => openGuide(GUIDE));
$("showPawnGuide").addEventListener("click", () => openGuide(PAWN_GUIDE));

/* ---------- start ---------- */

setSound(soundEnabled);
setSwitch($("coachToggle"), coachOn);
setSwitch($("evalToggle"), evalOn);
drawEval();
setSwitch($("pawnToggle"), freePawns);
setThinkingTime([1, 3, 5, 10].includes(thinkingSeconds) ? thinkingSeconds : 1);
// Music can only start after a click, so a visit always begins in silence
$("musicToggle").setAttribute("aria-label", "Calm background music, off");

board.enableMoveInput(inputHandler);
setOpponent(opponent, false);
updateStatus();
prepareCoach();

const [watchWhite, watchBlack] = (arrival.get("watch") || "").split(",").map((id) => CHARACTERS.find((c) => c.id === id));
if (arrival.has("free") || arrival.has("watch")) history.replaceState(null, "", location.pathname);
if (watchWhite && watchBlack) startWatch(watchWhite, watchBlack);
else if (!store.get("guideSeen", false)) openGuide();
if (arrival.get("free") === "1" && freePawns && !store.get("pawnGuideSeen", false) && store.get("guideSeen", false)) openGuide(PAWN_GUIDE);
