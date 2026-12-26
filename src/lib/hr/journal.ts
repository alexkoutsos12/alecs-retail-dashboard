import type { JournalLine } from "@/lib/parsers/salesJournal";
import type { HrHighlight, HrSellingStat } from "./types";

/** Employee Review totals from the RICS Sales Journal. Pairs only. */

// ─── Per-person totals ───────────────────────────────────────────────────────

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export interface PersonTotals {
  sold: number; // pairs
  returned: number; // pairs
  outlet: number; // pairs
  monthly: Map<string, number>; // "YYYY-MM" → net pairs
  daily: Map<string, number>; // date → pairs sold; returns are of earlier sales
  sales: Map<string, number>; // ticket → their own net shoe dollars on it
  rung: Set<string>; // tickets they rang as cashier
}

function blankTotals(): PersonTotals {
  return {
    sold: 0,
    returned: 0,
    outlet: 0,
    monthly: new Map(),
    daily: new Map(),
    sales: new Map(),
    rung: new Set(),
  };
}

const add = (m: Map<string, number>, k: string, v: number) =>
  m.set(k, (m.get(k) ?? 0) + v);

/** Totals for every name in the journal, as salesperson and as cashier. */
export function totalsByName(lines: JournalLine[]): Map<string, PersonTotals> {
  const people = new Map<string, PersonTotals>();
  const person = (name: string) => {
    let p = people.get(name);
    if (!p) people.set(name, (p = blankTotals()));
    return p;
  };
  for (const l of lines) {
    if (l.cashier) person(l.cashier).rung.add(l.ticket);
    if (!l.salesperson || !l.pair) continue;
    const p = person(l.salesperson);
    p.sold += l.sold;
    p.returned += l.returned;
    if (l.outlet) p.outlet += l.sold;
    add(p.monthly, l.date.slice(0, 7), l.sold - l.returned);
    if (l.sold > 0) add(p.daily, l.date, l.sold);
    add(p.sales, l.ticket, l.net);
  }
  return people;
}

/** One employee's year, combining every spelling of their name. */
export function sellingStat(people: PersonTotals[]): HrSellingStat {
  const all = blankTotals();
  for (const p of people) {
    all.sold += p.sold;
    all.returned += p.returned;
    all.outlet += p.outlet;
    p.monthly.forEach((v, k) => add(all.monthly, k, v));
    p.daily.forEach((v, k) => add(all.daily, k, v));
    p.sales.forEach((v, k) => add(all.sales, k, v));
    p.rung.forEach((t) => all.rung.add(t));
  }
  const top = (m: Map<string, number>) =>
    [...m].reduce((a, b) => (b[1] > a[1] ? b : a), ["", 0] as [string, number]);
  const [month, monthPairs] = top(all.monthly);
  const [ticket, amount] = top(all.sales);
  const bestDays = [...all.daily]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([date, pairs]) => ({ date, pairs }));

  return {
    unitsSold: all.sold - all.returned,
    cashieringTickets: all.rung.size,
    returnsPct: all.sold > 0 ? (all.returned / all.sold) * 100 : 0,
    outletItems: all.outlet,
    ...(bestDays.length > 0 && { bestDays }),
    ...(ticket && {
      biggestSale: Math.round(amount * 100) / 100,
      biggestSaleDate: ticket.split("#")[0],
    }),
    ...(month && {
      standoutMonth: MONTHS[Number(month.slice(5, 7)) - 1],
      standoutMonthUnits: monthPairs,
    }),
  };
}

// ─── Highlights suggested from the totals ────────────────────────────────────

function longDate(d?: string) {
  const [y, m, day] = (d ?? "").split("-").map(Number);
  return y && m && day ? `${MONTHS[m - 1].slice(0, 3)} ${day}, ${y}` : "";
}

const STANDOUT_MONTH = "Standout month";

/** What the editor offers. Not the month: it is August for nearly everyone. */
export const suggestedHighlights = (selling?: HrSellingStat) =>
  importedHighlights(selling).filter((h) => h.cap !== STANDOUT_MONTH);

/** Every highlight made from sales, so an import can refresh ones added earlier. */
export function importedHighlights(selling?: HrSellingStat): HrHighlight[] {
  const out: HrHighlight[] = [];
  if (selling?.biggestSale) {
    out.push({
      cap: "Biggest single sale",
      value: `$${selling.biggestSale.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`,
      detail: longDate(selling.biggestSaleDate),
    });
  }
  if (selling?.standoutMonth) {
    out.push({
      cap: STANDOUT_MONTH,
      value: selling.standoutMonth,
      detail: selling.standoutMonthUnits
        ? `${selling.standoutMonthUnits.toLocaleString("en-US")} pairs — your strongest month`
        : "",
    });
  }
  const [best, ...rest] = selling?.bestDays ?? [];
  if (best) {
    const day = (d: string) => longDate(d).split(",")[0];
    out.push({
      cap: `Top ${rest.length + 1} selling days`,
      value: `${best.pairs} pairs on ${day(best.date)}`,
      detail: rest.map((d) => `${d.pairs} pairs on ${day(d.date)}`).join(" · "),
    });
  }
  return out;
}
