// Data model for the Employee Review (HR) module.
//
// Two Firestore collections, both locked to the owner UIDs:
//   hrEmployees/{employeeId}          — the roster (one doc per person)
//   hrYearEnd/{employeeId}_{year}     — one doc per person per year
//
// Comp and retirement are hand-entered each year. Selling metrics are derived
// from the RICS Sales Journal at import time and stored as aggregates (the raw
// journal is never persisted here).

import type { SheetData } from "./sheet";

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
  active: boolean; // kept in step with lastDay
  lastDay?: string; // YYYY-MM-DD; empty while they work here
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
  outletItems?: number; // $1 "perked" outlet pairs, already included in unitsSold
  through?: string; // last sale date in the imported file, YYYY-MM-DD
  // Auto-derived highlights from the same import.
  biggestSale?: number; // their own net shoe dollars on one ticket
  biggestSaleDate?: string; // YYYY-MM-DD
  standoutMonth?: string; // e.g. "November"
  standoutMonthUnits?: number;
  bestDays?: { date: string; pairs: number }[]; // three biggest days, best first
  unitsPrev?: number; // prior year, for the trend
  cashieringPrev?: number;
  unitsBest?: number; // personal best + the year it happened
  unitsBestYear?: number;
  cashieringBest?: number;
  cashieringBestYear?: number;
}

/** Goals used to be saved as { type, title, detail }; now they are plain text. */
export function readGoals(saved: unknown): string[] {
  if (!Array.isArray(saved)) return [];
  return saved
    .map((g) =>
      typeof g === "string"
        ? g
        : [g?.title, g?.detail].filter(Boolean).join(". ")
    )
    .filter((g) => g.trim() !== "");
}

export interface HrHighlight {
  cap: string; // e.g. "Biggest single sale"
  value: string; // the text; a number card prints its first line large
  detail?: string; // no longer entered; kept for older records
  written?: boolean; // the owners' own words rather than a number from sales
}

const FROM_SALES = /^(Biggest single sale|Standout month|Top \d selling days)$/;

/** Highlights as one text each; older ones kept a value and a detail. */
export const readHighlights = (list?: HrHighlight[]): HrHighlight[] =>
  (list ?? []).map(({ cap, value, detail, written }) => ({
    cap,
    value: [value, ...(detail ? detail.split(" · ") : [])]
      .filter(Boolean)
      .join("\n"),
    written: written ?? !FROM_SALES.test(cap),
  }));

/** Printed for anyone who buys, unless something else is written for them. */
export const BUYING_THANKS =
  "Buying is one of the most strategic jobs in the store, and it takes a ton of work that most people never see. We recognize the time and care you put into it, and we're grateful for it.";

/** One employee's year-end record. */
export interface HrYearEnd {
  id: string; // `${employeeId}_${year}`
  employeeId: string;
  year: number;
  comp: HrComp;
  retirement: HrRetirement;
  selling?: HrSellingStat;
  stockRecognition?: string;
  buyingCategories?: string[]; // no longer entered; kept for older records
  buyingRecognition?: string;
  highlights: HrHighlight[];
  goals: string[]; // read with readGoals
  note: string;
  /** Set once the sheet is handed out; the sheet then shows only this. */
  final?: { at: string; sheet: SheetData };
  updatedAt?: unknown;
}
