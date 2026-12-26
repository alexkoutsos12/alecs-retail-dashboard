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

export const RUNGS = ["Developing", "Solid", "Strong", "Top"] as const;
export type Rung = (typeof RUNGS)[number];

export interface MetricView {
  value: number | null;
  firstYear: boolean; // partial first year → no tier
  tier: Rung | null;
  dotPct: number | null;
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

    let tier: Rung | null = null;
    let dotPct: number | null = null;
    const team = values(key);
    if (inCohort(emp) && value !== null && team.length >= 2) {
      const share = team.filter((v) => v < value).length / (team.length - 1);
      tier = RUNGS[Math.min(3, Math.floor(share * 4))];
      const min = Math.min(...team);
      const max = Math.max(...team);
      dotPct = max > min ? ((value - min) / (max - min)) * 100 : 50;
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
  };
}

/** Firestore rejects undefined values, so drop them before storing. */
export const forStorage = (sheet: SheetData): SheetData =>
  JSON.parse(JSON.stringify(sheet));
