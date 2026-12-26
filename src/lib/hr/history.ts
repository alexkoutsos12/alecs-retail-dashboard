import type { HrEmployee, HrYearEnd } from "./types";

/** Records for one employee, by year. */
export type YearRecords = Record<number, HrYearEnd | undefined>;
export type TrendKey = "unitsSold" | "outletItems" | "cashieringTickets";

/** How many earlier years to compare against. */
export const PRIOR_YEARS = 2;

/** Years to show for `year`, oldest first, ending with `year` itself. */
export const comparisonYears = (year: number) =>
  Array.from({ length: PRIOR_YEARS + 1 }, (_, i) => year - PRIOR_YEARS + i);

/** Employed for all of year `y`. A missing hire date means long-tenured. */
export const isFullYear = (emp: HrEmployee, y: number) =>
  !emp.hireDate || emp.hireDate <= `${y}-01-01`;

export interface YearValue {
  year: number;
  value: number;
  /** Percent change from the year before; absent when that year is missing. */
  pct?: number;
}

/** "▲ 1.2%", "▼ 7.0%", or "No change". */
export const changeLabel = (pct: number) =>
  Math.abs(pct) < 0.05
    ? "No change"
    : `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(1)}%`;

/** Only full years are compared; a partial first year would mislead. */
export function yearValues(
  emp: HrEmployee,
  year: number,
  records: YearRecords,
  key: TrendKey
): YearValue[] {
  const values: YearValue[] = comparisonYears(year).flatMap((y) => {
    const value = records[y]?.selling?.[key];
    return isFullYear(emp, y) && typeof value === "number"
      ? [{ year: y, value }]
      : [];
  });
  return values.map((v) => {
    const before = values.find((b) => b.year === v.year - 1);
    return before && before.value > 0
      ? { ...v, pct: ((v.value - before.value) / before.value) * 100 }
      : v;
  });
}

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
export const shortDate = (d: string) =>
  `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}, ${d.slice(0, 4)}`;

/** The store is closed some days, so a year is complete from Dec 29 on. */
export const stopsEarly = (through: string | undefined, year: number) =>
  !!through && through < `${year}-12-29`;

/** Plain-language reasons a year is missing from, or skews, the comparison. */
export function comparisonNotes(
  emp: HrEmployee,
  year: number,
  records: YearRecords
): string[] {
  return comparisonYears(year).flatMap((y) => {
    if (!isFullYear(emp, y)) {
      return [
        `${y} is left out: hire date is ${shortDate(emp.hireDate)}, so it wasn't a full year.`,
      ];
    }
    const selling = records[y]?.selling;
    if (!selling) return [`${y} is missing: no sales saved for this person.`];
    if (stopsEarly(selling.through, y)) {
      return [
        `${y} only runs through ${shortDate(selling.through!)}, so it is missing the last days of the year.`,
      ];
    }
    return [];
  });
}

/**
 * Whether someone gets a sheet for year `y`: hired by the end of it, and still
 * here at the end of it. Leaving in 2027 keeps them in 2026 but not 2027.
 */
export function onTeam(emp: HrEmployee, y: number): boolean {
  const yearEnd = `${y}-12-31`;
  if (emp.hireDate && emp.hireDate > yearEnd) return false;
  return emp.lastDay ? emp.lastDay >= yearEnd : emp.active;
}

/** The first year with sales history. */
const FIRST_YEAR = 2024;

/** Every year that can be opened, newest first. */
export const reviewYears = (today = new Date()) =>
  Array.from(
    { length: today.getFullYear() - FIRST_YEAR + 1 },
    (_, i) => today.getFullYear() - i
  );

/** Reviews for a year are finished early in the next one, through March. */
export const defaultReviewYear = (today = new Date()) =>
  today.getMonth() < 3 ? today.getFullYear() - 1 : today.getFullYear();
