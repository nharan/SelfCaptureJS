// Draws the opponents' portraits: one small picture per character, written to
// assets/images/people/<id>.svg. Every face is assembled from the same few
// parts (head, hair, eyes, mouth, extras) in the site's flat, bold-outline
// look. Run again after changing a character:
//
//   node tools/make-portraits.js
//
// The characters themselves (names, strength, quirks) are in js/characters.js.

const fs = require("fs");
const path = require("path");

const INK = "#232838";
const SKIN = { fair: "#F6D3B8", light: "#EDBE9A", tan: "#D9A074", brown: "#B07A52", deep: "#8A5A3C", dark: "#6B442C" };
const HAIR = { black: "#2B2A33", brown: "#6B4630", chestnut: "#8C5A36", ginger: "#D9713A", blonde: "#E8C36A", grey: "#B9BCC6", white: "#ECECEF", plum: "#7B4FA3" };
const BACK = { sand: "#EFE3C4", green: "#B7DCB0", blue: "#BFD6F6", rose: "#F4BFB2", gold: "#F8DC8E", lilac: "#D9CBF0", teal: "#AEDDD6" };

const S = `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"`;
const THIN = `stroke="${INK}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" fill="none"`;

// Hair that lies behind the head and shoulders
const HAIR_BACK = {
  long: (c) => `<path d="M30,58 C26,20 94,20 90,58 L93,98 Q60,108 27,98 Z" fill="${c}" ${S}/>`,
  bob: (c) => `<path d="M31,56 C28,20 92,20 89,56 L90,76 Q82,84 76,76 L44,76 Q38,84 30,76 Z" fill="${c}" ${S}/>`,
  afro: (c) => `<circle cx="60" cy="44" r="34" fill="${c}" ${S}/>`,
  curls: (c) => `<path d="M34,56 C22,50 26,30 38,28 C40,14 62,10 70,18 C84,14 98,28 90,42 C96,50 92,60 86,58 Z" fill="${c}" ${S}/>`,
  ponytail: (c) => `<path d="M80,34 C102,32 106,66 94,86 C92,70 88,58 80,52 Z" fill="${c}" ${S}/>`,
  bun: (c) => `<circle cx="60" cy="17" r="10" fill="${c}" ${S}/>`,
  scarf: (c) => `<path d="M29,58 C26,18 94,18 91,58 C94,88 80,102 60,104 C40,102 26,88 29,58 Z" fill="${c}" ${S}/>`,
};

// Hair that lies over the forehead
const HAIR_FRONT = {
  short: (c) => `<path d="M36,52 C32,28 48,21 60,21 C72,21 88,28 84,52 C80,43 72,38 60,38 C48,38 40,43 36,52 Z" fill="${c}" ${S}/>`,
  part: (c) => `<path d="M36,54 C31,30 46,20 62,21 C78,22 89,32 84,54 C82,46 78,41 71,38 C60,46 46,44 40,39 C38,43 37,48 36,54 Z" fill="${c}" ${S}/>`,
  fringe: (c) => `<path d="M36,52 C33,28 48,22 60,22 C72,22 87,28 84,52 C80,46 74,44 66,45 C58,46 50,46 44,44 C40,46 37,48 36,52 Z" fill="${c}" ${S}/>`,
  quiff: (c) => `<path d="M38,46 C36,24 50,10 68,13 C82,15 88,30 83,48 C78,38 66,34 52,36 C46,37 41,41 38,46 Z" fill="${c}" ${S}/>`,
  crop: (c) => `<path d="M37,48 C36,30 46,24 60,24 C74,24 84,30 83,48 C78,40 70,36 60,36 C50,36 42,40 37,48 Z" fill="${c}" ${S}/>`,
  sides: (c) => `<path d="M36,56 C34,46 36,40 40,38 C40,44 39,50 38,56 Z M84,56 C86,46 84,40 80,38 C80,44 81,50 82,56 Z" fill="${c}" ${S}/>`,
  scarf: (c) => `<path d="M36,54 C34,28 50,25 60,25 C70,25 86,28 84,54 C78,42 70,38 60,38 C50,38 42,42 36,54 Z" fill="${c}" ${S}/>`,
  beanie: (c) => `<path d="M34,46 C32,18 88,18 86,46 Z" fill="${c}" ${S}/><path d="M32,44 H88 V52 H32 Z" fill="${c}" ${S}/>`,
  none: () => "",
};

const BROWS = {
  soft: `<path d="M45,47 Q50,44 55,46 M65,46 Q70,44 75,47" ${THIN}/>`,
  keen: `<path d="M45,45 L55,48 M65,48 L75,45" ${THIN}/>`,
  raised: `<path d="M45,46 Q50,42 55,45 M65,47 L75,46" ${THIN}/>`,
  worried: `<path d="M45,48 L55,45 M65,45 L75,48" ${THIN}/>`,
};

const EYES = {
  dots: `<circle cx="50.5" cy="55" r="2.8" fill="${INK}"/><circle cx="69.5" cy="55" r="2.8" fill="${INK}"/>`,
  happy: `<path d="M47,56 Q50.5,51 54,56 M66,56 Q69.5,51 73,56" ${THIN}/>`,
  wide: `<circle cx="50.5" cy="55" r="4.4" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="50.5" cy="55.5" r="2" fill="${INK}"/><circle cx="69.5" cy="55" r="4.4" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="69.5" cy="55.5" r="2" fill="${INK}"/>`,
};

const MOUTHS = {
  smile: `<path d="M52,68 Q60,75 68,68" ${THIN}/>`,
  grin: `<path d="M50,67 Q60,79 70,67 Z" fill="#fff" stroke="${INK}" stroke-width="2.8" stroke-linejoin="round"/>`,
  smirk: `<path d="M53,70 Q62,73 68,66" ${THIN}/>`,
  flat: `<path d="M53,70 L67,70" ${THIN}/>`,
  small: `<circle cx="60" cy="70" r="3" fill="${INK}"/>`,
};

function portrait(p) {
  const skin = SKIN[p.skin];
  const hair = HAIR[p.hair] || p.hair;
  const parts = [];
  parts.push(`<rect width="120" height="120" fill="${BACK[p.back]}"/>`);
  for (const style of p.behind || []) parts.push(HAIR_BACK[style](style === "scarf" ? p.scarf : hair));
  // shoulders, neck
  parts.push(`<path d="M6,124 C6,100 30,91 47,89 L73,89 C90,91 114,100 114,124 Z" fill="${p.shirt}" ${S}/>`);
  if (p.collar) parts.push(`<path d="M47,89 L60,103 L73,89" fill="none" ${S}/>`);
  parts.push(`<path d="M50,74 L50,91 Q60,98 70,91 L70,74 Z" fill="${skin}" ${S}/>`);
  // ears, head
  if (!(p.behind || []).includes("scarf")) {
    parts.push(`<circle cx="36.5" cy="57" r="5" fill="${skin}" ${S}/><circle cx="83.5" cy="57" r="5" fill="${skin}" ${S}/>`);
    if (p.earrings) parts.push(`<circle cx="36" cy="64.5" r="2.6" fill="#F6C453" stroke="${INK}" stroke-width="1.6"/><circle cx="84" cy="64.5" r="2.6" fill="#F6C453" stroke="${INK}" stroke-width="1.6"/>`);
  }
  parts.push(`<path d="M37,52 C37,30 83,30 83,52 C83,72 72,83 60,83 C48,83 37,72 37,52 Z" fill="${skin}" ${S}/>`);
  if (p.beard) parts.push(`<path d="M38,58 C38,78 48,88 60,88 C72,88 82,78 82,58 C80,66 75,70 69,68 Q60,63 51,68 C45,70 40,66 38,58 Z" fill="${hair}" ${S}/>`);
  if (p.cheeks) parts.push(`<circle cx="45" cy="64" r="4.5" fill="#E8604C" opacity="0.28"/><circle cx="75" cy="64" r="4.5" fill="#E8604C" opacity="0.28"/>`);
  if (p.freckles) parts.push(`<g fill="${INK}" opacity="0.45"><circle cx="45" cy="62" r="1"/><circle cx="48.5" cy="64" r="1"/><circle cx="71.5" cy="64" r="1"/><circle cx="75" cy="62" r="1"/></g>`);
  parts.push(BROWS[p.brows || "soft"]);
  parts.push(EYES[p.eyes || "dots"]);
  parts.push(`<path d="M60,58 q-3,6 1,7" ${THIN}/>`);
  if (p.moustache) parts.push(`<path d="M49,66 Q55,61 60,64 Q65,61 71,66 Q65,69 60,67 Q55,69 49,66 Z" fill="${hair}" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>`);
  parts.push(MOUTHS[p.mouth || "smile"].replace(/M5\d,6\d|cy="70"/, (m) => m)); // mouth sits a little lower under a moustache
  if (p.glasses) parts.push(`<g fill="rgba(255,255,255,0.3)" stroke="${INK}" stroke-width="2.6"><circle cx="50" cy="55" r="7.5"/><circle cx="70" cy="55" r="7.5"/></g><path d="M57.5,55 H62.5 M42.5,54 L37,52 M77.5,54 L83,52" ${THIN}/>`);
  parts.push(HAIR_FRONT[p.front || "none"](p.front === "scarf" ? p.scarf : p.front === "beanie" ? p.hat : hair));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">\n${parts.filter(Boolean).join("\n")}\n</svg>\n`;
}

const PEOPLE = {
  // New to chess
  otis: { skin: "fair", hair: "ginger", back: "rose", shirt: "#7FB77E", behind: ["curls"], front: "fringe", eyes: "wide", brows: "raised", mouth: "grin", freckles: true },
  milo: { skin: "brown", hair: "black", back: "sand", shirt: "#6FA8DC", front: "beanie", hat: "#E8604C", eyes: "wide", brows: "worried", mouth: "small" },
  juno: { skin: "light", hair: "chestnut", back: "green", shirt: "#F6C453", behind: ["bun"], front: "short", eyes: "happy", mouth: "smile", cheeks: true },
  // Beginner
  ravi: { skin: "tan", hair: "black", back: "sand", shirt: "#58A6A6", front: "part", glasses: true, mouth: "smile", collar: true },
  quinn: { skin: "fair", hair: "plum", back: "lilac", shirt: "#232838", behind: ["bob"], front: "fringe", brows: "raised", mouth: "smirk", earrings: true },
  dara: { skin: "deep", hair: "black", back: "blue", shirt: "#E8604C", behind: ["afro"], front: "none", brows: "keen", mouth: "grin" },
  // Intermediate
  bruno: { skin: "light", hair: "brown", back: "green", shirt: "#8D99AE", front: "sides", beard: true, mouth: "flat", brows: "soft" },
  kit: { skin: "fair", hair: "blonde", back: "sand", shirt: "#F28C38", behind: ["ponytail"], front: "part", mouth: "smile", freckles: true, cheeks: true },
  jules: { skin: "brown", hair: "black", back: "rose", shirt: "#7B4FA3", front: "quiff", moustache: true, brows: "raised", mouth: "smirk", collar: true },
  // Advanced
  tariq: { skin: "tan", hair: "black", back: "sand", shirt: "#2F4A7A", front: "crop", beard: true, glasses: true, mouth: "flat", collar: true },
  zara: { skin: "brown", hair: "black", back: "blue", shirt: "#E8604C", behind: ["long"], front: "part", brows: "keen", mouth: "smirk", earrings: true },
  ines: { skin: "tan", hair: "black", back: "gold", shirt: "#3E8E7E", behind: ["scarf"], front: "scarf", scarf: "#3E8E7E", brows: "keen", mouth: "smile" },
  // Master
  ivo: { skin: "fair", hair: "grey", back: "rose", shirt: "#232838", front: "part", moustache: true, brows: "raised", mouth: "smirk" },
  sofia: { skin: "light", hair: "white", back: "green", shirt: "#4E8A5E", behind: ["bun"], front: "short", glasses: true, eyes: "happy", mouth: "smile", collar: true },
  amara: { skin: "dark", hair: "black", back: "gold", shirt: "#FFFDF5", behind: ["curls"], front: "crop", brows: "soft", mouth: "smile", earrings: true, collar: true },
};

const out = path.join(__dirname, "..", "assets", "images", "people");
fs.mkdirSync(out, { recursive: true });
for (const [id, p] of Object.entries(PEOPLE)) fs.writeFileSync(path.join(out, id + ".svg"), portrait(p));
console.log(`wrote ${Object.keys(PEOPLE).length} portraits to ${out}`);
