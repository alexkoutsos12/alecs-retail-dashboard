import * as XLSX from "xlsx";

/**
 * RICS Sales Journal reader, shared by Employee Review and Team Performance.
 *
 * Details of the export that matter for getting the numbers right:
 *  - Ticket numbers are REUSED, occasionally even on the same day after a
 *    counter reset, so a ticket is identified by date + time + number.
 *  - Voided tickets still list their lines. They are marked only by a
 *    "-- Ticket VOIDED by ..." cell on the ticket header row.
 *  - "Price" is per pair. A line can be for several pairs (Sold = 2, 3...),
 *    so quantities come from Sold / Ret. and dollars from Net Sale.
 *  - Column positions shift between sheets, so they are read per header row.
 */

// ─── What counts as a pair ───────────────────────────────────────────────────

const WIDTH = "(?:[1-9]?[A-F]|M|N|R|W|WW|XW|EW|[1-9]W|S)";
/** "085", "120 W", "140 4E", "47", "46 R" */
const SHOE_SIZE = new RegExp(`^(?:1[7-9]|[2-5]\\d|\\d{3})(?: ${WIDTH})?$`);
/** Slippers, moccasins and baby shoes: "M", "XL W", "2X", "LG" */
const LETTER_SIZE = /^(?:XS|S|SM|M|MD|L|LG|XL|XXL|[23]XL?)(?: W)?$/;
const NOT_A_SHOE = /INSOLE|ORTHOTIC|\bORTHO\b|\bSOCKS?\b/;
/** Letter-sized footwear, by SKU. Socks, insoles and clothing also use letters. */
const LETTER_SIZED_FOOTWEAR = [
  /^(?:[12]\d{4}|A1\d{3,4})[A-Z]{3,4}$/, // Acorn slippers and mocs
  /^W?301AL/, // moccasins
  /^CNS\d+/, // slippers, scuffs and wraps
  /^FL5\d{3}/, // men's slippers
  /^RB[GBN]\d+/, // Robeez
  /^\d{6,7}(?:-N)?$/, // baby shoes
  /^PIOPIO/,
  /^1400$/, // overshoe work boot
];
/** The brands above also sell socks and booties, all priced under this. */
const LETTER_SIZED_MIN_PRICE = 20;

export function isPair(
  sku: string,
  name: string,
  size: string,
  price: number
): boolean {
  const id = sku.trim().toUpperCase();
  const sz = size.trim().toUpperCase().replace(/\s+/g, " ");
  if (NOT_A_SHOE.test(name.toUpperCase())) return false;
  if (SHOE_SIZE.test(sz)) return true;
  if (/^\d{1,2}$/.test(sz)) return id.startsWith("UKCL"); // kids' clogs
  return (
    LETTER_SIZE.test(sz) &&
    price >= LETTER_SIZED_MIN_PRICE &&
    LETTER_SIZED_FOOTWEAR.some((re) => re.test(id))
  );
}

// ─── Reading the file ────────────────────────────────────────────────────────

const LAYAWAY = new Set(["Layaway Sale", "Layaway Cancel"]);
const LINE_TYPES = new Set([
  "Regular Sale",
  "Return",
  "Special Order Pickup",
  ...LAYAWAY,
]);
/** Shoe-club credit movements, recorded by RICS as returns. */
const CLUB_REASONS = new Set([
  "5-Club Transfer",
  "6-Captains Credits",
  "7-club advance",
]);

export interface JournalLine {
  ticket: string; // see ticketKey
  number: string;
  date: string; // YYYY-MM-DD
  time: string; // "2:28 PM"
  cashier: string;
  salesperson: string;
  type: string; // "Regular Sale", "Return", ...
  sku: string;
  name: string;
  size: string;
  price: number; // per pair
  pair: boolean;
  sold: number;
  returned: number;
  net: number; // dollars after markdowns; negative for returns
  outlet: boolean; // $1 perk per pair
}

/** Ticket numbers alone are not unique; see the note at the top. */
export const ticketKey = (date: string, time: string, number: string) =>
  `${date}#${time}#${number}`;

const text = (v: unknown) =>
  v == null ? "" : String(v).replace(/\s+/g, " ").trim();
const num = (v: unknown) => (typeof v === "number" ? v : 0);

export async function readJournal(
  buffer: ArrayBuffer,
  onProgress?: (current: number, total: number) => void
): Promise<JournalLine[]> {
  const wb = XLSX.read(buffer, {
    type: "array",
    dense: true,
    cellHTML: false,
    cellText: false,
    cellFormula: false,
  });
  const lines: JournalLine[] = [];
  let cols: Record<string, number> | null = null;
  let ticket: Pick<
    JournalLine,
    "ticket" | "number" | "date" | "time" | "cashier"
  > | null = null;

  for (let s = 0; s < wb.SheetNames.length; s++) {
    onProgress?.(s, wb.SheetNames.length);
    await new Promise<void>((r) => setTimeout(r, 0));
    const rows = XLSX.utils.sheet_to_json<unknown[]>(
      wb.Sheets[wb.SheetNames[s]],
      { header: 1, defval: null }
    );

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const kind = text(row[0]);
      if (!kind) {
        const labels = Array.from(row, text);
        if (labels.includes("Retail") && labels.includes("Net Sale")) {
          cols = {};
          for (let c = 0; c < labels.length; c++) {
            if (labels[c]) cols[labels[c]] = c;
          }
        }
        continue;
      }
      if (!cols) continue;

      const header = kind.match(
        /^Ticket (\d+) on (\d\d)\/(\d\d)\/(\d{4}) (\d{1,2}:\d\d [AP]M)/
      );
      if (header) {
        const date = `${header[4]}-${header[2]}-${header[3]}`;
        ticket = row.some((v) => typeof v === "string" && v.includes("Ticket VOIDED"))
          ? null
          : {
              ticket: ticketKey(date, header[5], header[1]),
              number: header[1],
              date,
              time: header[5],
              cashier:
                kind.match(/by Cashier: (.*?)(?: for Customer:|$)/)?.[1] ?? "",
            };
        continue;
      }
      if (!ticket || !LINE_TYPES.has(kind)) continue;

      if (kind === "Return") {
        // The reason sits on a following "Return:" row, sometimes after a
        // "Discount:" row, and its column varies by sheet.
        let reason = "";
        for (let j = i + 1; j < Math.min(i + 4, rows.length); j++) {
          const next = Array.from(rows[j] ?? [], text);
          if (next[0] === "Return:") {
            reason = next.slice(1).find(Boolean) ?? "";
            break;
          }
          if (next[0] !== "Discount:") break;
        }
        if (CLUB_REASONS.has(reason)) continue;
      }

      const item = row
        .slice(1, 10)
        .find((v) => typeof v === "string" && v.includes("\n"));
      const [sku = "", name = "", size = ""] = String(item ?? "")
        .split("\n")
        .map(text);
      const price = num(row[cols["Price"]]);
      const seller = row
        .slice(1, 16)
        .find((v) => typeof v === "string" && v.trim().startsWith("Sales:"));

      let sold = num(row[cols["Sold"]]);
      let returned = num(row[cols["Ret."]]);
      const perks = num(row[cols["Perks"]]);
      if (LAYAWAY.has(kind)) {
        // A cancelled layaway undoes the sale; it is not a customer return.
        sold -= returned;
        returned = 0;
      }

      lines.push({
        ...ticket,
        type: kind,
        sku,
        name,
        size,
        price,
        salesperson: text(seller).replace(/^Sales:\s*/, ""),
        pair: isPair(sku, name, size, Math.max(num(row[cols["Retail"]]), price)),
        sold,
        returned,
        net: num(row[cols["Net Sale"]]),
        outlet: sold > 0 && perks / sold === 1,
      });
    }
  }
  onProgress?.(1, 1);
  return lines;
}
