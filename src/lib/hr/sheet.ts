import {
  isFullYear,
  onTeam,
  yearValues,
  type YearRecords,
  type YearValue,
} from "./history";
import { readGoals, type HrEmployee, type HrYearEnd } from "./types";

/**
 * Everything the printed sheet shows, worked out ahead of time. Finalizing a
 * sheet stores this object, so later roster changes, imports or edits cannot
 * alter what the person was given.
 */

export const RUNGS = ["Contributing", "Solid", "Strong", "Top"];
/** Labels on sheets finalized before they were stored with the sheet. */
export const FIRST_RUNGS = ["Developing", "Solid", "Strong", "Top"];

export interface MetricView {
  value: number | null;
  firstYear: boolean; // partial first year → no tier
  tier: string | null; // one of the sheet's rungs
  dotPct: number | null; // always within the quarter of the bar for `tier`
  delta: { pct: number; prevYear: number } | null;
  isBest: boolean;
  years: YearValue[]; // full years, oldest first
}

export type SheetRecord = Pick<
  HrYearEnd,
  | "comp"
  | "retirement"
  | "selling"
  | "stockRecognition"
  | "buyingCategories"
  | "buyingRecognition"
  | "highlights"
  | "goals"
  | "note"
>;

export interface SheetData {
  year: number;
  emp: Pick<HrEmployee, "name" | "hireDate" | "activities">;
  record: SheetRecord | null;
  units: MetricView;
  cashiering: MetricView;
  storeAvgReturns: number | null;
  signedBy: string;
  rungs?: string[];
}

/** The halfway point: half the team is above it and half below. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Rate a number by its distance from the middle of the team, so nobody has to
 * come last: 25% or more above is Top, at or above is Strong, up to 25% below
 * is Solid, and further below is Contributing. The bar runs from 50% below to
 * 50% above, which puts each rating over its own quarter.
 */
export function rate(value: number, middle: number) {
  const position = value / middle - 0.5; // 0.5 is the middle of the team
  const rung = Math.max(0, Math.min(3, Math.floor(position * 4)));
  return {
    tier: RUNGS[rung],
    dotPct: Math.max(4, Math.min(96, position * 100)),
  };
}

export function buildSheet(
  emp: HrEmployee,
  year: number,
  roster: HrEmployee[],
  yearRecords: Map<string, HrYearEnd>, // everyone's record for `year`
  ownRecords: YearRecords
): SheetData {
  // Compared with full-timers who were here for the whole year.
  const inCohort = (e: HrEmployee) =>
    e.fullTime && onTeam(e, year) && isFullYear(e, year);
  const cohort = roster.filter(inCohort);
  const values = (key: "unitsSold" | "cashieringTickets" | "returnsPct") =>
    cohort
      .map((e) => yearRecords.get(e.id)?.selling?.[key])
      .filter((v): v is number => typeof v === "number");

  const metric = (key: "unitsSold" | "cashieringTickets"): MetricView => {
    const value = ownRecords[year]?.selling?.[key] ?? null;
    const full = isFullYear(emp, year);
    const years = yearValues(emp, year, ownRecords, key);
    const last = years.filter((x) => x.year < year).at(-1);
    const compare = full && value !== null && last !== undefined;

    let tier: string | null = null;
    let dotPct: number | null = null;
    const team = values(key);
    const middle = median(team);
    if (inCohort(emp) && value !== null && team.length >= 2 && middle > 0) {
      const rating = rate(value, middle);
      tier = rating.tier;
      dotPct = rating.dotPct;
    }

    return {
      value,
      firstYear: !full,
      tier,
      dotPct,
      delta:
        compare && last.value > 0
          ? {
              pct: ((value - last.value) / last.value) * 100,
              prevYear: last.year,
            }
          : null,
      isBest: compare && value === Math.max(...years.map((x) => x.value)),
      years,
    };
  };

  const returns = values("returnsPct");
  const r = ownRecords[year];
  return {
    year,
    emp: {
      name: emp.name,
      hireDate: emp.hireDate ?? "",
      activities: emp.activities ?? [],
    },
    record: r
      ? {
          comp: r.comp,
          retirement: r.retirement,
          selling: r.selling,
          stockRecognition: r.stockRecognition,
          buyingCategories: r.buyingCategories,
          buyingRecognition: r.buyingRecognition,
          highlights: r.highlights ?? [],
          goals: readGoals(r.goals),
          note: r.note ?? "",
        }
      : null,
    units: metric("unitsSold"),
    cashiering: metric("cashieringTickets"),
    storeAvgReturns: returns.length
      ? returns.reduce((a, b) => a + b, 0) / returns.length
      : null,
    signedBy: "John and Alex",
    rungs: RUNGS,
  };
}

/** Firestore rejects undefined values, so drop them before storing. */
export const forStorage = (sheet: SheetData): SheetData =>
  JSON.parse(JSON.stringify(sheet));
