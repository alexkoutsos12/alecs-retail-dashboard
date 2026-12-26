// Data model for the Employee Review (HR) module.
//
// Two Firestore collections, both locked to the owner UIDs:
//   hrEmployees/{employeeId}          — the roster (one doc per person)
//   hrYearEnd/{employeeId}_{year}     — one doc per person per year
//
// Comp and retirement are hand-entered each year. Selling metrics are derived
// from the RICS Sales Journal at import time and stored as aggregates (the raw
// journal is never persisted here).

export type HrActivity = "selling" | "stock" | "buying";

export const HR_ACTIVITIES: { id: HrActivity; label: string }[] = [
  { id: "selling", label: "Selling" },
  { id: "stock", label: "Stock" },
  { id: "buying", label: "Buying" },
];

/** One employee on the roster. */
export interface HrEmployee {
  id: string;
  name: string; // display name, e.g. "Jordan Bennett"
  hireDate: string; // YYYY-MM-DD
  fullTime: boolean; // only full-timers enter the tier comparison cohort
  activities: HrActivity[]; // which activities this person does
  /**
   * Name(s) exactly as they appear in the RICS Sales Journal
   * ("Sales: X" / "by Cashier: Y"), used to match journal rows to this
   * employee. A person may have more than one spelling over the years.
   */
  salesNames: string[];
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/** Compensation — hand-entered each year. */
export interface HrComp {
  wages: number;
  healthEmployer: number; // employer-paid portion of health insurance
  retirement: number; // employer 401(k) contribution this year
  profitSharing: number;
  /**
   * Optional — payout for earned time off they chose not to take. Shows on
   * the sheet only when > 0; rolls into total compensation.
   */
  ptoPayout?: number;
}

/** Retirement snapshot — hand-entered from the plan provider. */
export interface HrRetirement {
  balance: number; // year-end 401(k) balance
  employerToDate: number; // total employer contributions to date
}

/** Selling metrics — derived from the Sales Journal at import. */
export interface HrSellingStat {
  unitsSold: number;
  cashieringTickets: number;
  returnsPct: number; // returns as a share of their sales
  outletItems?: number; // $1 "perked" outlet items moved — a store-first contribution
  // Auto-derived highlights from the same import.
  biggestSale?: number; // their own net shoe dollars on one ticket
  biggestSaleDate?: string; // YYYY-MM-DD
  standoutMonth?: string; // e.g. "November"
  standoutMonthUnits?: number;
  unitsPrev?: number; // prior year, for the trend
  cashieringPrev?: number;
  unitsBest?: number; // personal best + the year it happened
  unitsBestYear?: number;
  cashieringBest?: number;
  cashieringBestYear?: number;
}

export type HrGoalType =
  | "grow"
  | "sustain"
  | "develop"
  | "master"
  | "own"
  | "steady";

export const HR_GOAL_TYPES: { id: HrGoalType; label: string; desc: string }[] = [
  {
    id: "grow",
    label: "Grow",
    desc: "Raise a number — push a metric higher. For people with room to grow.",
  },
  {
    id: "sustain",
    label: "Sustain",
    desc: "Hold an elite level. For a top performer at capacity — keep up your pace, not do more.",
  },
  {
    id: "develop",
    label: "Develop others",
    desc: "Mentor and coach teammates; share what works. Turns a strong performer into a force multiplier.",
  },
  {
    id: "master",
    label: "Master",
    desc: "Deepen expertise — a new brand, specialty or medical fittings, deeper product knowledge.",
  },
  {
    id: "own",
    label: "Own",
    desc: "Take the lead on a section, a brand, or the floor during a key season — more ownership.",
  },
  {
    id: "steady",
    label: "Steady",
    desc: "Consistency — keep returns low and stay strong through the slow months. Reliability over peaks.",
  },
];

export interface HrGoal {
  type: HrGoalType;
  title: string;
  detail: string;
}

export interface HrHighlight {
  cap: string; // e.g. "Biggest single sale"
  value: string; // e.g. "$890"
  detail: string;
  written?: boolean; // owner-written "beyond the numbers" card
}

/** One employee's year-end record. */
export interface HrYearEnd {
  id: string; // `${employeeId}_${year}`
  employeeId: string;
  year: number;
  comp: HrComp;
  retirement: HrRetirement;
  selling?: HrSellingStat;
  stockRecognition?: string;
  buyingCategories?: string[];
  buyingRecognition?: string;
  highlights: HrHighlight[];
  goals: HrGoal[];
  note: string;
  updatedAt?: unknown;
}
