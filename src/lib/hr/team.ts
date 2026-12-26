import { comparisonYears, onTeam, type YearRecords } from "./history";
import { buildSheet, median, type MetricView, type SheetData } from "./sheet";
import type { HrEmployee, HrYearEnd } from "./types";

export interface TeamRow {
  id: string;
  sheet: SheetData;
  finalized: boolean;
}

/** Everyone's sheet for a year, showing the same numbers their sheet shows. */
export function buildTeam(
  year: number,
  roster: HrEmployee[],
  records: HrYearEnd[] // for `year` and the years it is compared with
): TeamRow[] {
  const byYear = new Map(
    comparisonYears(year).map((y) => [
      y,
      new Map(
        records.filter((r) => r.year === y).map((r) => [r.employeeId, r])
      ),
    ])
  );
  const thisYear = byYear.get(year) ?? new Map<string, HrYearEnd>();

  const rows: TeamRow[] = [];
  for (const emp of roster) {
    const final = thisYear.get(emp.id)?.final;
    if (final) {
      rows.push({ id: emp.id, sheet: final.sheet, finalized: true });
    } else if (onTeam(emp, year)) {
      const own: YearRecords = {};
      for (const [y, people] of byYear) own[y] = people.get(emp.id);
      rows.push({
        id: emp.id,
        sheet: buildSheet(emp, year, roster, thisYear, own),
        finalized: false,
      });
    }
  }
  return rows;
}

/** The middle of the rated people for one number. */
export const middleOf = (
  rows: TeamRow[],
  pick: (s: SheetData) => MetricView | undefined
) =>
  median(
    rows
      .map((r) => pick(r.sheet))
      .flatMap((m) => (m?.tier && m.value !== null ? [m.value] : []))
  );
