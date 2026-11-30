// The front page: the small boards that show the rules, the example that
// plays on the first screen, and the cast.
import { CHARACTERS, LEVELS, STYLES } from "./characters.js?v=10";

const FILES = "abcdefgh";
const SVG = "http://www.w3.org/2000/svg";
const pieceImage = (piece) => `assets/images/pieces/${piece === piece.toUpperCase() ? "w" : "b"}${piece.toLowerCase()}.svg`;

// A board, or a part of one: 'files' like "efgh", 'ranks' from the top, like
// [8, 7, 6, 5]. Pieces are separate images, so that they can slide.
class Board {
  constructor(root, files = FILES, ranks = [8, 7, 6, 5, 4, 3, 2, 1]) {
    this.root = root;
    this.files = files;
    this.ranks = ranks;
    this.pieces = new Map(); // square -> image
    root.style.setProperty("--cols", files.length);
    root.style.setProperty("--rows", ranks.length);
    root.replaceChildren();
    for (const rank of ranks) {
      for (const file of files) {
        const cell = document.createElement("span");
        const dark = (FILES.indexOf(file) + rank) % 2 === 1;
        cell.className = "cell " + (dark ? "dark" : "light");
        cell.dataset.square = file + rank;
        root.append(cell);
      }
    }
    this.layer = document.createElementNS(SVG, "svg");
    this.layer.setAttribute("viewBox", `0 0 ${files.length} ${ranks.length}`);
    this.layer.setAttribute("class", "demo-arrows");
    root.append(this.layer);
  }

  at(square) {
    return { col: this.files.indexOf(square[0]), row: this.ranks.indexOf(+square[1]) };
  }

  place(image, square) {
    const { col, row } = this.at(square);
    image.style.transform = `translate(${col * 100}%, ${row * 100}%)`;
  }

  // { e1: "R", g8: "k" }: capital letters are White's
  set(position) {
    for (const image of this.pieces.values()) image.remove();
    this.pieces.clear();
    this.clearMarks();
    for (const [square, piece] of Object.entries(position)) {
      const image = document.createElement("img");
      image.src = pieceImage(piece);
      image.alt = "";
      image.className = "demo-piece";
      this.place(image, square);
      this.root.append(image);
      this.pieces.set(square, image);
    }
  }

  // Slides a piece; whatever stands on the target square is taken
  move(from, to) {
    const image = this.pieces.get(from);
    if (!image) return;
    const taken = this.pieces.get(to);
    if (taken) {
      taken.classList.add("taken");
      setTimeout(() => taken.remove(), 450);
    }
    this.pieces.delete(from);
    this.pieces.set(to, image);
    image.classList.add("moving");
    this.place(image, to);
    setTimeout(() => image.classList.remove("moving"), 500);
  }

  mark(square, kind) {
    const cell = this.root.querySelector(`[data-square="${square}"]`);
    if (cell) cell.classList.add("mark-" + kind);
  }

  clearMarks() {
    for (const cell of this.root.querySelectorAll(".cell")) cell.className = cell.className.replace(/ mark-\w+/g, "");
    this.layer.replaceChildren();
  }

  arrow(from, to, kind) {
    const a = this.at(from);
    const b = this.at(to);
    const dx = b.col - a.col;
    const dy = b.row - a.row;
    const length = Math.hypot(dx, dy);
    const head = 0.34;
    // The line stops short of the square's middle, where the head begins
    const x2 = b.col + 0.5 - (dx / length) * head;
    const y2 = b.row + 0.5 - (dy / length) * head;
    const line = document.createElementNS(SVG, "line");
    line.setAttribute("x1", a.col + 0.5 + (dx / length) * 0.3);
    line.setAttribute("y1", a.row + 0.5 + (dy / length) * 0.3);
    line.setAttribute("x2", x2);
    line.setAttribute("y2", y2);
    line.setAttribute("class", "arrow-" + kind);
    const tip = document.createElementNS(SVG, "polygon");
    const nx = -dy / length;
    const ny = dx / length;
    const px = b.col + 0.5 - (dx / length) * 0.08;
    const py = b.row + 0.5 - (dy / length) * 0.08;
    tip.setAttribute("points", `${px},${py} ${x2 + nx * 0.2},${y2 + ny * 0.2} ${x2 - nx * 0.2},${y2 - ny * 0.2}`);
    tip.setAttribute("class", "tip-" + kind);
    this.layer.append(line, tip);
  }
}

/* ---------- the small diagrams ---------- */

const DIAGRAMS = {
  // A bishop behind two blocked pawns of its own: in chess it has no move,
  // now or later. (An example must be one that chess can not solve: a pawn
  // that can simply step aside shows nothing.)
  buried(root) {
    const board = new Board(root, "abcde", [5, 4, 3, 2, 1]);
    board.set({ c1: "B", b2: "P", d2: "P", b3: "p", d3: "p", e1: "K" });
    board.mark("d2", "red");
    board.arrow("c1", "d2", "go");
    board.arrow("d2", "a5", "see");
  },
  // Checked on the back rank, the king takes its own pawn
  escape(root) {
    const board = new Board(root, "efgh", [8, 7, 6, 5]);
    board.set({ e8: "R", g8: "k", f7: "p", g7: "p", h7: "p" });
    board.mark("h7", "red");
    board.arrow("g8", "h7", "go");
  },
  // Where a free pawn may go, and where it captures
  pawn(root) {
    const board = new Board(root, "cdefg", [6, 5, 4, 3, 2]);
    board.set({ e4: "P", d5: "n", f5: "p" });
    for (const square of ["e5", "d4", "f4", "e3"]) {
      board.mark(square, "step");
      board.arrow("e4", square, "step");
    }
    for (const square of ["d5", "f5"]) {
      board.mark(square, "take");
      board.arrow("e4", square, "take");
    }
  },
};
for (const root of document.querySelectorAll("[data-diagram]")) DIAGRAMS[root.dataset.diagram](root);

/* ---------- the example on the first screen ---------- */

// Each scene is a position and a list of steps: a caption, and perhaps a move
// with the square to mark red when a piece takes one of its own.
const SCENES = [
  {
    position: { g1: "K", e1: "R", f2: "P", g2: "P", h2: "P", g8: "k", f7: "p", g7: "p", h7: "p", a7: "p", b7: "p", a2: "P", b2: "P" },
    steps: [
      { caption: "A check on the back rank.", wait: 1400 },
      { move: ["e1", "e8"], caption: "In chess, this is checkmate.", wait: 2600 },
      { move: ["g8", "h7"], red: "h7", caption: "Here the king takes his own pawn.", wait: 3400 },
    ],
  },
  {
    position: { f7: "K", h1: "R", h4: "P", h8: "k", a6: "p", b5: "p", b4: "P" },
    steps: [
      { caption: "The rook's own pawn is in the way.", wait: 2200 },
      { move: ["h1", "h4"], red: "h4", caption: "Take it. Checkmate.", wait: 3600 },
    ],
  },
];

const heroRoot = document.getElementById("heroBoard");
const caption = document.getElementById("heroCaption");
if (heroRoot) {
  const hero = new Board(heroRoot);
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const say = (text) => {
    caption.classList.remove("in");
    // The line is swapped once the old one has faded
    setTimeout(() => {
      caption.textContent = text;
      caption.classList.add("in");
    }, 180);
  };

  async function play() {
    for (;;) {
      for (const scene of SCENES) {
        hero.set(scene.position);
        for (const step of scene.steps) {
          if (step.move) {
            if (step.red) hero.mark(step.red, "red");
            hero.move(step.move[0], step.move[1]);
            hero.mark(step.move[0], "from");
            hero.mark(step.move[1], "to");
          }
          say(step.caption);
          await sleep(step.wait);
        }
        await sleep(600);
      }
    }
  }

  if (still) {
    // No motion wanted: the end of the first scene, as a picture
    const position = { ...SCENES[0].position, e8: "R" };
    delete position.e1;
    hero.set(position);
    hero.mark("h7", "red");
    hero.arrow("g8", "h7", "go");
    caption.textContent = "Checkmate in chess. Here the king takes his own pawn.";
    caption.classList.add("in");
  } else {
    caption.classList.add("in");
    play();
  }
}

/* ---------- the cast ---------- */

const cast = document.getElementById("landCast");
if (cast) {
  for (const level of LEVELS) {
    const row = document.createElement("div");
    row.className = "land-level";
    const name = document.createElement("h3");
    name.textContent = level.name;
    row.append(name);
    const people = document.createElement("div");
    people.className = "land-people";
    for (const character of CHARACTERS.filter((c) => c.level === level.id)) {
      const person = document.createElement("div");
      person.className = "land-person";
      person.title = character.text;
      const avatar = document.createElement("span");
      avatar.className = "avatar large";
      const image = document.createElement("img");
      image.src = `assets/images/people/${character.id}.svg`;
      image.alt = "";
      image.loading = "lazy";
      avatar.append(image);
      const who = document.createElement("span");
      who.className = "land-name";
      who.textContent = character.name;
      const style = document.createElement("span");
      style.className = "cast-style";
      style.textContent = STYLES[character.style];
      person.append(avatar, who, style);
      people.append(person);
    }
    row.append(people);
    cast.append(row);
  }
}

/* ---------- Play, in reach once the first screen has gone by ---------- */

const bar = document.getElementById("playBar");
const heroSection = document.querySelector(".hero");
if (bar && heroSection) {
  const update = () => {
    const show = heroSection.getBoundingClientRect().bottom < 120;
    if (show === bar.classList.contains("show")) return;
    bar.classList.toggle("show", show);
    bar.setAttribute("aria-hidden", String(!show));
    bar.querySelector("a").tabIndex = show ? 0 : -1;
  };
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
}
