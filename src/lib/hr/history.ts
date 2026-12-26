import type { HrEmployee, HrYearEnd } from "./types";

/** Records for one employee, by year. */
export type YearRecords = Record<number, HrYearEnd | undefined>;
export type TrendKey = "unitsSold" | "cashieringTickets";

/** How many earlier years to compare against. */
export const PRIOR_YEARS = 2;

/** Years to show for `year`, oldest first, ending with `year` itself. */
export const comparisonYears = (year: number) =>
  Array.from({ length: PRIOR_YEARS + 1 }, (_, i) => year - PRIOR_YEARS + i);

/** Employed for all of year `y`. A missing hire date means long-tenured. */
export const isFullYear = (emp: HrEmployee, y: number) =>
  !emp.hireDate || emp.hireDate <= `${y}-01-01`;

/** Only full years are compared; a partial first year would mislead. */
export function yearValues(
  emp: HrEmployee,
  year: number,
  records: YearRecords,
  key: TrendKey
): { year: number; value: number }[] {
  return comparisonYears(year).flatMap((y) => {
    const value = records[y]?.selling?.[key];
    return isFullYear(emp, y) && typeof value === "number"
      ? [{ year: y, value }]
      : [];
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
