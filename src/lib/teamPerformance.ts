import {
  ticketOf,
  type PerformanceTransaction,
} from "@/lib/parsers/parseSalesJournalPerformance";

// ─── Salespeople: pairs of shoes only ────────────────────────────────────────

export interface LeaderboardRow {
  name: string;
  unitsSold: number; // pairs, net of returns
  transactions: number; // tickets with their shoes on them
  netSales: number; // shoe dollars, net of returns
  avgTicket: number;
  returnRate: number;
  txns: PerformanceTransaction[]; // shoe lines only
}

export function salespersonRows(
  transactions: PerformanceTransaction[]
): LeaderboardRow[] {
  const byName = new Map<string, PerformanceTransaction[]>();
  for (const t of transactions) {
    if (!t.salesperson || !t.pair) continue;
    const list = byName.get(t.salesperson);
    if (list) list.push(t);
    else byName.set(t.salesperson, [t]);
  }

  return [...byName].map(([name, txns]) => {
    let sold = 0;
    let returned = 0;
    let netSales = 0;
    const tickets = new Set<string>();
    for (const t of txns) {
      sold += t.sold;
      returned += t.returned;
      netSales += t.net;
      tickets.add(ticketOf(t));
    }
    return {
      name,
      unitsSold: sold - returned,
      transactions: tickets.size,
      netSales,
      avgTicket: tickets.size > 0 ? netSales / tickets.size : 0,
      returnRate: sold > 0 ? (returned / sold) * 100 : 0,
      txns,
    };
  });
}

/** Net pairs per group, e.g. per month, in the order the groups first appear. */
export function pairsBy(
  txns: PerformanceTransaction[],
  group: (t: PerformanceTransaction) => string
): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of txns) {
    const key = group(t);
    out.set(key, (out.get(key) ?? 0) + t.sold - t.returned);
  }
  return out;
}

// ─── Cashiers: every ticket they rang ────────────────────────────────────────

export interface CashierTicket {
  id: string;
  ticketNumber: string;
  date: string;
  time: string;
  dayOfWeek: string;
  cashier: string;
  salespeople: Set<string>;
  netSale: number;
  hasReturn: boolean;
}

export interface CashierRow {
  name: string;
  transactions: number;
  selfClosedRate: number;
  tickets: CashierTicket[];
  dowCounts: Record<string, number>;
}

/** Every salesperson on the ticket is this cashier. */
export const isSelfClosed = (t: CashierTicket) =>
  t.salespeople.size === 1 && t.salespeople.has(t.cashier);

export function cashierRows(
  transactions: PerformanceTransaction[]
): CashierRow[] {
  const byCashier = new Map<string, Map<string, CashierTicket>>();
  for (const t of transactions) {
    if (!t.cashier) continue;
    let tickets = byCashier.get(t.cashier);
    if (!tickets) byCashier.set(t.cashier, (tickets = new Map()));

    const id = ticketOf(t);
    let ticket = tickets.get(id);
    if (!ticket) {
      ticket = {
        id,
        ticketNumber: t.ticketNumber,
        date: t.date,
        time: t.time,
        dayOfWeek: t.dayOfWeek,
        cashier: t.cashier,
        salespeople: new Set(),
        netSale: 0,
        hasReturn: false,
      };
      tickets.set(id, ticket);
    }
    if (t.salesperson) ticket.salespeople.add(t.salesperson);
    ticket.netSale += t.net;
    if (t.isReturn) ticket.hasReturn = true;
  }

  return [...byCashier].map(([name, map]) => {
    const tickets = [...map.values()];
    const dowCounts: Record<string, number> = {};
    for (const t of tickets) {
      dowCounts[t.dayOfWeek] = (dowCounts[t.dayOfWeek] ?? 0) + 1;
    }
    return {
      name,
      transactions: tickets.length,
      selfClosedRate:
        (tickets.filter(isSelfClosed).length / tickets.length) * 100,
      tickets,
      dowCounts,
    };
  });
}
