// Sets the version number that the page's files are loaded with.
//
//   node tools/set-version.js 7
//
// Every file of the page is fetched as name?v=N. Raising N with each release
// makes browsers (and the cache in front of the site) fetch all of them
// afresh together, so that nobody runs a new file with an older copy of
// another. The engine itself (js/engine/fairy-stockfish.*) is not numbered:
// it changes rarely, and its files are checked on every load. Its variant
// definitions (variants.ini, fetched by js/engine/worker.js) are numbered.

const fs = require("fs");
const path = require("path");

const version = process.argv[2];
if (!/^\d+$/.test(version || "")) {
  console.error("usage: node tools/set-version.js <number>");
  process.exit(1);
}
const root = path.join(__dirname, "..");
for (const file of ["index.html", "play.html", "js/landing.js", "js/main.js", "js/characters.js", "js/strong-engine.js", "js/engine/worker.js"]) {
  const full = path.join(root, file);
  const before = fs.readFileSync(full, "utf8");
  const after = before.replace(/\?v=\d+/g, "?v=" + version);
  const count = (before.match(/\?v=\d+/g) || []).length;
  fs.writeFileSync(full, after);
  console.log(`${file}: ${count} place${count === 1 ? "" : "s"} set to v=${version}`);
}
