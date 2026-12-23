import type { PlannerProfile } from "./types";
import { resolveFamily } from "./parseStock";

// Broad category from a RICS class name (already stripped of its "NNN-" code).
// Shared across brands/segments — class names differ only by prefixes
// ("W" / "WOS" / "Mens"), which these keywords ignore. Trail/Hiking/Walking
// checks sit before Running so "Trail Running" lands in Trail.
function shoeCategory(className: string): string {
  const u = className.toUpperCase();
  if (/FASH|RETRO|CLASSIC|CASUAL|COURT|LEISURE/.test(u)) return "Lifestyle";
  if (/FORCE/.test(u)) return "Lifestyle";
  if (/BASKETBALL|BBALL/.test(u)) return "Basketball";
  if (/TRAIL/.test(u)) return "Trail";
  if (/HIK/.test(u)) return "Hiking";
  if (/WALK/.test(u)) return "Walking";
  if (/BOOT/.test(u)) return "Boots";
  if (/RUN/.test(u)) return "Running";
  if (/CROSS\s*TRAIN|TRAINER|TRAINING|FITNESS/.test(u)) return "Training";
  if (/SLIDE|THON|SANDAL|FLIP/.test(u)) return "Slides";
  if (/SOCCER/.test(u)) return "Soccer";
  if (/FOOTBALL|LAX/.test(u)) return "Football/Lax";
  if (/BASEBALL|SOFTBALL/.test(u)) return "Baseball";
  if (/TRACK/.test(u)) return "Track";
  if (/TENNIS/.test(u)) return "Tennis";
  if (/GOLF/.test(u)) return "Golf";
  if (/TURF/.test(u)) return "Turf";
  return className ? className : "Other";
}

// ── Hoka family resolver ─────────────────────────────────────────────────────
// Unlike Nike, Hoka keeps each VERSION as its own family (Clifton 10 vs 11):
// once a new version drops the old one is bought out, so they're tracked apart.
// We strip only width/fit tokens (Wide / X-Wide / 2E…) and merge those, keeping
// the model name, its version number and the GTX (waterproof) variant.
const HOKA_ACRONYMS = new Set([
  "GTX", "ATR", "SR", "S/R", "TC", "GLM", "II", "III", "IV", "MCS", "RX",
]);
function hokaTitle(s: string): string {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) =>
      HOKA_ACRONYMS.has(w) || /^\d/.test(w)
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join(" ");
}
function hokaFamily(summary: string, className: string): string {
  let s = summary.toUpperCase().trim();
  s = s.replace(/\b(X[- ]?WIDE|WIDE|WID|NARROW|[2-6]E|E{2,4}|WI)\b/g, " ");
  s = s.replace(/\s+(M|W)\s*$/, ""); // trailing gender letter
  s = s.replace(/\s+/g, " ").trim();
  if (!s) {
    const cn = className.replace(/^\d+\s*-\s*/, "").trim().toUpperCase();
    return cn ? hokaTitle(cn) : "Uncategorized";
  }
  return hokaTitle(s);
}

// Ordered family rules — first match wins. Merges generations and colorway
// variants into one model family (the grouping key). Anything unmatched falls
// back to its own cleaned description, so every style still groups sensibly.
const NIKE_FAMILY_RULES: [RegExp, string][] = [
  // Air Force 1 (keep High/Mid separate from the low '07/LV8)
  [/AIR FORCE 1 HIGH|FORCE 1 HIGH|AF1 HIGH/, "Air Force 1 High"],
  [/AIR FORCE 1 MID|FORCE 1 MID|AF1 MID/, "Air Force 1 Mid"],
  [/AIR FORCE 1|FORCE 1|\bAF1\b|FORCE LOW/, "Air Force 1"],
  [/BIG NIKE/, "Big Nike"],
  [/GAMMA FORCE/, "Gamma Force"],
  // Air Max family (specific before generic)
  [/AIR MAX 270/, "Air Max 270"],
  [/AIR MAX 90/, "Air Max 90"],
  [/AIR MAX LTD/, "Air Max LTD"],
  [/AIR MAX EXCEE/, "Air Max Excee"],
  [/AIR MAX NUAXIS/, "Air Max Nuaxis"],
  [/AIR MAX CIRRO/, "Air Max Cirro"],
  [/AIR MAX ALPHA/, "Air Max Alpha Trainer"],
  [/AIR MAX SYS|AIR MAX SC|AIR MAX AP|AIR MAX INTERLOCK/, "Air Max (Entry)"],
  [/AIR MAX/, "Air Max (Other)"],
  // Lifestyle / retro
  [/DUNK HIGH|DUNK HI\b/, "Dunk High"],
  [/DUNK MID/, "Dunk Mid"],
  [/DUNK LOW|DUNK/, "Dunk Low"],
  [/CORTEZ/, "Cortez"],
  [/COURT VISION/, "Court Vision"],
  [/COURT LEGACY/, "Court Legacy"],
  [/BLAZER/, "Blazer"],
  [/\bSHOX\b/, "Shox"],
  [/KILLSHOT/, "Killshot"],
  [/FIELD GENERAL/, "Field General"],
  [/P-6000|P6000/, "P-6000"],
  // Running
  [/PEGASUS PREMIUM/, "Pegasus Premium"],
  [/PEGASUS/, "Pegasus"],
  [/VOMERO/, "Vomero"],
  [/STRUCTURE/, "Structure"],
  [/WINFLO/, "Winflo"],
  [/REACT INFINITY|INFINITY ?RN/, "React Infinity"],
  [/INVINCIBLE/, "Invincible"],
  [/VAPORFLY/, "Vaporfly"],
  [/ALPHAFLY/, "Alphafly"],
  [/INTERACT/, "Interact Run"],
  [/REVOLUTION/, "Revolution"],
  [/DOWNSHIFTER/, "Downshifter"],
  [/FLEX EXPERIENCE/, "Flex Experience"],
  [/RUN SWIFT/, "Run Swift"],
  [/RUN DEFY|\bDEFY\b/, "Run Defy"],
  [/QUEST/, "Quest"],
  [/RENEW/, "Renew Run"],
  // Basketball
  [/GIANN|IMMORTALITY|FREAK/, "Giannis"],
  [/LEBRON|WITNESS/, "LeBron"],
  [/\bKD\b|KEVIN DURANT/, "KD"],
  [/KOBE|MAMBA/, "Kobe"],
  [/\bJA\b/, "Ja"],
  [/SABRINA/, "Sabrina"],
  [/\bG\.?\s?T\.?\s?JUMP/, "G.T. Jump"],
  [/\bG\.?\s?T\.?\s?CUT/, "G.T. Cut"],
  [/PRECISION/, "Precision"],
  [/\bJ\s?FLY\b|JUMP FLY/, "Jumpfly"],
  // Training
  [/METCON FREE/, "Metcon Free"],
  [/METCON/, "Metcon"],
  [/MC TRAINER/, "MC Trainer"],
  [/SUPER\s?REP/, "SuperRep"],
  [/FREE METCON/, "Free Metcon"],
  [/REACX|REAX/, "Reax"],
  [/\bIMPACT\b/, "Impact"],
  // Slides / sandals
  [/VICTORI|VICTORY ONE/, "Victori One Slide"],
  [/OFFCOURT/, "Offcourt Slide"],
  [/BENASSI/, "Benassi Slide"],
  [/KAWA/, "Kawa Slide"],
  [/ASUNA/, "Asuna Slide"],
  [/\bSLIDE\b|\bSANDAL\b|\bTHONG\b/, "Slide (Other)"],
  // Baseball / softball
  [/HYPERDIAMOND/, "Hyperdiamond"],
  [/DIAMOND FLY/, "Diamond Fly"],
  [/DIAMOND (ELITE|CLUTCH|STORM|VARSITY)/, "Diamond (Other)"],
  [/FORCE TROUT|\bTROUT\b/, "Force Trout"],
  [/FORCE ZOOM/, "Force Zoom"],
  [/VAPOR ULTRAFLY/, "Vapor Ultrafly"],
  [/KEYSTONE/, "Keystone"],
  [/\bMVP\b/, "MVP"],
  [/\bRIVAL\b/, "Rival"],
  [/RIBBIE/, "Ribbie"],
  // Alpha Huarache — tolerate the HURACHE / HUAR abbreviations in RICS.
  [/ALPHA HU\w+|HUARACHE (EDGE|ELITE|KEYSTONE|TURF|2KFILTH|VARSITY)/, "Alpha Huarache"],
  // Football / lacrosse
  [/ALPHA MENACE/, "Alpha Menace"],
  [/VAPOR (EDGE|UNTOUCHABLE|SHARK|VARSITY)/, "Vapor (Football)"],
  [/SUPERBAD/, "Superbad"],
  [/FORCE SAVAGE/, "Force Savage"],
  // Soccer
  [/TIEMPO|LEGEND/, "Tiempo Legend"],
  [
    /MERCURIAL|SUPERFLY|ZM MERC|MERC VAP|VAPOR \d+ (CLUB|ACADEMY|PRO|ELITE)|\bVAPOR\b.*\bFG\b/,
    "Mercurial",
  ],
  [/PHANTOM/, "Phantom"],
  [/PREMIER/, "Premier"],
  // Tennis / court
  [
    /VAPOR.*(TENNIS|CAGE)|COURT (LITE|VAPOR)|ZOOM VAPOR|ZOOM.*TENNIS|GP CHALLENGE|NIKECOURT/,
    "Tennis",
  ],
  [/PICKLE/, "Pickleball"],
  // Running other
  [/HUARACHE/, "Huarache"],
];

const nikeFamily = (summary: string, className: string) =>
  resolveFamily(summary, className, NIKE_FAMILY_RULES);

export const MENS_NIKE: PlannerProfile = {
  id: "mens-nike",
  name: "Men's Nike",
  brand: "NIKE",
  firestoreModule: "mens-nike-planner",
  basePath: "/mens-nike-planner",
  storageName: "mens-nike-stock.json",
  runMin: 70, // size 7.0
  runMax: 150, // size 15.0
  familyOf: nikeFamily,
  categoryOf: shoeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};

export const WOMENS_NIKE: PlannerProfile = {
  id: "womens-nike",
  name: "Women's Nike",
  brand: "NIKE",
  firestoreModule: "womens-nike-planner",
  basePath: "/womens-nike-planner",
  storageName: "womens-nike-stock.json",
  runMin: 50, // size 5.0
  runMax: 120, // size 12.0
  familyOf: nikeFamily, // same Nike models; unknowns fall back by name
  categoryOf: shoeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};

export const MENS_HOKA: PlannerProfile = {
  id: "mens-hoka",
  name: "Men's Hoka",
  brand: "HOKA",
  firestoreModule: "mens-hoka-planner",
  basePath: "/mens-hoka-planner",
  storageName: "mens-hoka-stock.json",
  runMin: 70, // size 7.0
  runMax: 160, // size 16.0
  familyOf: hokaFamily, // keeps the version number; merges width variants
  categoryOf: shoeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};

export const WOMENS_HOKA: PlannerProfile = {
  id: "womens-hoka",
  name: "Women's Hoka",
  brand: "HOKA",
  firestoreModule: "womens-hoka-planner",
  basePath: "/womens-hoka-planner",
  storageName: "womens-hoka-stock.json",
  runMin: 50, // size 5.0
  runMax: 120, // size 12.0
  familyOf: hokaFamily,
  categoryOf: shoeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};
