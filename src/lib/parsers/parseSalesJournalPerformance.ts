import { isPair, readJournal, ticketKey } from "./salesJournal";

/** One line of a ticket, as stored for each Team Performance import. */
export interface PerformanceTransaction {
  id: string;
  ticketNumber: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM AM/PM
  dayOfWeek: string; // Monday, Tuesday, etc.
  cashier: string;
  salesperson: string;
  transactionType: string;
  isReturn: boolean;
  sku: string;
  productName: string;
  size: string;
  salePrice: number; // per pair
  pair: boolean; // false for socks, insoles, clothing, fees...
  sold: number;
  returned: number;
  net: number; // dollars; negative for returns
}

/**
 * Saved with each import. Imports without it came from the first parser,
 * which kept neither quantities nor voids, so they need re-importing.
 */
export const PERFORMANCE_PARSER_VERSION = 2;

const DAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

export async function parseSalesJournalPerformance(
  buffer: ArrayBuffer,
  reportId: string,
  onProgress?: (current: number, total: number) => void
): Promise<PerformanceTransaction[]> {
  const lines = await readJournal(buffer, onProgress);
  return lines.map((l, i) => ({
    id: `${reportId.slice(0, 8)}-${i}`,
    ticketNumber: l.number,
    date: l.date,
    time: l.time,
    dayOfWeek: DAY_NAMES[new Date(`${l.date}T00:00:00Z`).getUTCDay()],
    cashier: l.cashier,
    salesperson: l.salesperson,
    transactionType: l.type,
    isReturn: l.type === "Return",
    sku: l.sku,
    productName: l.name,
    size: l.size,
    salePrice: l.price,
    pair: l.pair,
    sold: l.sold,
    returned: l.returned,
    net: l.net,
  }));
}

type StoredTransaction = Omit<
  PerformanceTransaction,
  "pair" | "sold" | "returned" | "net"
> &
  Partial<PerformanceTransaction> & { retailPrice?: number };

/**
 * Fill in what can be recovered for imports made by the first parser. Each
 * line counts as one pair, and voided tickets cannot be told apart.
 */
export function upgradeStored(
  rows: StoredTransaction[]
): PerformanceTransaction[] {
  return rows.map((t) =>
    t.net !== undefined
      ? (t as PerformanceTransaction)
      : {
          ...t,
          pair: isPair(
            t.sku,
            t.productName,
            t.size,
            Math.max(t.retailPrice ?? 0, t.salePrice)
          ),
          sold: t.isReturn ? 0 : 1,
          returned: t.isReturn ? 1 : 0,
          net: t.isReturn ? -t.salePrice : t.salePrice,
        }
  );
}

export const ticketOf = (t: PerformanceTransaction) =>
  ticketKey(t.date, t.time, t.ticketNumber);
