// Shared types for the buying planner engine.
//
// The engine is brand/segment agnostic: a `PlannerProfile` supplies the size
// run, model-family rules, category mapping and buy/cool thresholds, while the
// parser and UI stay generic. Men's Nike is the first profile; women's or
// another brand later is just another profile.

export type Signal = "buy" | "cool" | "balanced" | "dead" | "none";

export interface SizeCell {
  code: number; // size * 10 (RICS COL), e.g. 95 = 9.5
  label: string; // "9.5", "10"
  order: number; // sort key
  inRun: boolean; // false => outside the profile's size run ("other" bucket)
  onHand: number;
  onOrder: number;
  onOrderAtOnce: number;
  onOrderFuture: number;
  sold: number;
}

export interface PlannerSku {
  sku: string; // style-color number
  supplierSku: string;
  description: string; // raw Summary
  styleFamily: string; // resolved model family (grouping key)
  color: string;
  classCode: string; // "112"
  className: string; // "Mens Performance Run"
  category: string; // broad category (Running, Basketball, Lifestyle, …)
  retailPrice: number;
  cost: number;
  marginPct: number;
  daysFirstReceived: number;
  daysLastReceived: number;
  sizes: SizeCell[]; // sorted: in-run first (by size), then "other"
  onHand: number;
  onOrder: number;
  onOrderAtOnce: number;
  onOrderFuture: number;
  sold: number; // annual units sold (Sales1)
  coverage: number; // (onHand + onOrder) / sold ; see computeSignal
  sellThrough: number; // sold / (sold + onHand)
  signal: Signal;
}

export interface PlannerProfile {
  id: string;
  name: string; // display name, e.g. "Men's Nike"
  firestoreModule: string;
  basePath: string; // route base, e.g. "/mens-nike-planner"
  storageName: string; // json filename under reports/{id}/
  // Size run, in RICS code units (size * 10), inclusive.
  runMin: number;
  runMax: number;
  // Resolve a style's model family (the grouping key) from its description +
  // class. Nike merges generations (Pegasus 41/42 -> "Pegasus"); Hoka keeps
  // the version (Clifton 10 vs Clifton 11). Each profile supplies its own.
  familyOf: (summary: string, className: string) => string;
  categoryOf: (className: string) => string;
  // Signal thresholds.
  buyCoverage: number; // coverage below this and selling => Buy more
  coolCoverage: number; // coverage above this => Cool off
  minSoldForSignal: number; // need at least this many annual sales to signal
  deadStockDays: number; // last received older than this …
  deadStockMaxSold: number; // … and at most this many sold => Dead stock
}
