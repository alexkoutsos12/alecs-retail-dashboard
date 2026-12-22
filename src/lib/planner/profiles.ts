import type { PlannerProfile } from "./types";

// Broad category from a RICS class name (already stripped of its "NNN-" code).
// Shared by the men's and women's Nike profiles (class names differ only by a
// "W" / "WOS" / "W's" prefix, which these keywords ignore).
function nikeCategory(className: string): string {
  const u = className.toUpperCase();
  if (/FASH|RETRO|CLASSIC|CASUAL|COURT|LEISURE/.test(u)) return "Lifestyle";
  if (/FORCE/.test(u)) return "Lifestyle";
  if (/BASKETBALL|BBALL/.test(u)) return "Basketball";
  if (/RUN/.test(u)) return "Running";
  if (/CROSS\s*TRAIN|TRAINER|TRAINING|FITNESS/.test(u)) return "Training";
  if (/SLIDE|THON|SANDAL/.test(u)) return "Slides";
  if (/SOCCER/.test(u)) return "Soccer";
  if (/FOOTBALL|LAX/.test(u)) return "Football/Lax";
  if (/BASEBALL|SOFTBALL/.test(u)) return "Baseball";
  if (/TRACK/.test(u)) return "Track";
  if (/TENNIS/.test(u)) return "Tennis";
  if (/GOLF/.test(u)) return "Golf";
  if (/TURF/.test(u)) return "Turf";
  return className ? className : "Other";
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

export const MENS_NIKE: PlannerProfile = {
  id: "mens-nike",
  name: "Men's Nike",
  firestoreModule: "mens-nike-planner",
  basePath: "/mens-nike-planner",
  storageName: "mens-nike-stock.json",
  runMin: 70, // size 7.0
  runMax: 150, // size 15.0
  familyRules: NIKE_FAMILY_RULES,
  categoryOf: nikeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};

export const WOMENS_NIKE: PlannerProfile = {
  id: "womens-nike",
  name: "Women's Nike",
  firestoreModule: "womens-nike-planner",
  basePath: "/womens-nike-planner",
  storageName: "womens-nike-stock.json",
  runMin: 50, // size 5.0
  runMax: 120, // size 12.0
  familyRules: NIKE_FAMILY_RULES, // same Nike models; unknowns fall back by name
  categoryOf: nikeCategory,
  buyCoverage: 0.6,
  coolCoverage: 1.5,
  minSoldForSignal: 4,
  deadStockDays: 365,
  deadStockMaxSold: 2,
};
