import * as XLSX from "xlsx";
import type { PlannerProfile, PlannerSku, SizeCell, Signal } from "./types";

/**
 * Generic RICS Stock Status parser for the buying planner.
 *
 * One row per SKU per size, with OnHand / OnOrder* / Sales1 (the annual sales
 * window) plus price, cost and age. Collapses to one record per style-color
 * with a size grid, resolves the model family and category from the profile,
 * and computes the buy / cool / dead signal from coverage and stock age.
 */

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/[^0-9.\-]/g, ""));
    return Number.isNaN(n) ? 0 : n;
  }
  return 0;
}
function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function sizeLabel(code: number): string {
  const size = code / 10;
  return Number.isInteger(size) ? String(size) : size.toFixed(1);
}

/** Read a column value by header name, tolerating a BOM / whitespace. */
export function columnValue(
  row: Record<string, unknown>,
  name: string
): unknown {
  for (const k of Object.keys(row)) {
    if (k.replace(/^\ufeff/, "").trim() === name) return row[k];
  }
  return null;
}

/**
 * Guard against importing the wrong brand's export into a planner (e.g. a Nike
 * PO into a Hoka planner). RICS exports carry the vendor in a Supplier /
 * SupplierName column; if none of the sampled rows mention the profile's brand,
 * throw a clear, actionable error instead of silently blending the data.
 */
export function assertBrand(
  rows: Record<string, unknown>[],
  brand: string
): void {
  if (!brand || rows.length === 0) return;
  const want = brand.toUpperCase();
  let total = 0;
  let match = 0;
  let sample = "";
  for (const row of rows.slice(0, 400)) {
    const a = String(columnValue(row, "SupplierName") ?? "").trim();
    const b = String(columnValue(row, "Supplier") ?? "").trim();
    const sup = (a || b).toUpperCase();
    if (!sup) continue;
    total++;
    if (sup.includes(want)) match++;
    else if (!sample) sample = sup;
  }
  if (total >= 3 && match === 0) {
    throw new Error(
      `This looks like a "${sample}" export, not ${brand}. Please upload the ${brand} report on this planner.`
    );
  }
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** Strip size/segment tags and squash whitespace, for family matching. */
function normalizeDescription(summary: string): string {
  let s = summary.toUpperCase().trim();
  s = s.replace(/\((BG|GS|PS|TD|BP|BT)\)/g, " ");
  s = s.replace(/\b(BG|GS|PS|TD|BP|BT)\b/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

export function resolveFamily(
  summary: string,
  className: string,
  rules: [RegExp, string][]
): string {
  const norm = normalizeDescription(summary);
  if (norm === "") {
    const cn = className.replace(/^\d+\s*-\s*/, "").trim();
    return cn ? titleCase(cn) : "Uncategorized";
  }
  for (const [re, family] of rules) {
    if (re.test(norm)) return family;
  }
  return titleCase(norm);
}

interface RawAccum {
  first: Record<string, unknown>;
  sizes: Map<
    number,
    {
      onHand: number;
      onOrder: number;
      onOrderAtOnce: number;
      onOrderFuture: number;
      sold: number;
    }
  >;
}

export function coverageOf(
  onHand: number,
  onOrder: number,
  sold: number
): number {
  if (sold > 0) return (onHand + onOrder) / sold;
  return onHand + onOrder > 0 ? Infinity : 0;
}

export function computeSignal(
  profile: PlannerProfile,
  sold: number,
  coverage: number,
  daysLastReceived: number
): Signal {
  // Dead stock: aged on the shelf and barely selling — a markdown candidate,
  // kept out of the buy/cool math so it doesn't pollute reorder signals.
  if (
    sold <= profile.deadStockMaxSold &&
    daysLastReceived > profile.deadStockDays
  ) {
    return "dead";
  }
  if (sold < profile.minSoldForSignal) return "none";
  if (coverage < profile.buyCoverage) return "buy";
  if (coverage > profile.coolCoverage) return "cool";
  return "balanced";
}

export async function parseStockStatus(
  buffer: ArrayBuffer,
  profile: PlannerProfile,
  onProgress?: (current: number, total: number) => void
): Promise<PlannerSku[]> {
  const wb = XLSX.read(buffer, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: null,
  });

  assertBrand(rows, profile.brand);

  const keyOf = (row: Record<string, unknown>, name: string): unknown =>
    columnValue(row, name);

  const bySku = new Map<string, RawAccum>();
  const total = rows.length;
  let i = 0;
  for (const row of rows) {
    if (i % 500 === 0) {
      onProgress?.(i, total);
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    i++;

    const sku = str(keyOf(row, "SKU"));
    if (!sku) continue;
    const code = Math.round(num(keyOf(row, "COL")));
    if (code <= 0) continue;

    const onHand = num(keyOf(row, "OnHand"));
    const onOrderAtOnce = num(keyOf(row, "OnOrderAtOnce"));
    const onOrderFuture = num(keyOf(row, "OnOrderFuture"));
    let onOrder = num(keyOf(row, "OnOrderTotal"));
    if (onOrder === 0) onOrder = onOrderAtOnce + onOrderFuture;
    const sold = num(keyOf(row, "Sales1"));

    let acc = bySku.get(sku);
    if (!acc) {
      acc = { first: row, sizes: new Map() };
      bySku.set(sku, acc);
    }
    const cell = acc.sizes.get(code) ?? {
      onHand: 0,
      onOrder: 0,
      onOrderAtOnce: 0,
      onOrderFuture: 0,
      sold: 0,
    };
    cell.onHand += onHand;
    cell.onOrder += onOrder;
    cell.onOrderAtOnce += onOrderAtOnce;
    cell.onOrderFuture += onOrderFuture;
    cell.sold += sold;
    acc.sizes.set(code, cell);
  }

  const result: PlannerSku[] = [];
  for (const [sku, acc] of bySku) {
    const row = acc.first;
    const description = str(keyOf(row, "Summary"));
    const className = str(keyOf(row, "Class")).replace(/^\d+\s*-\s*/, "").trim();
    const classCode = (str(keyOf(row, "Class")).match(/^\d+/) ?? [""])[0];

    const sizes: SizeCell[] = [...acc.sizes.entries()]
      .map(([code, c]) => ({
        code,
        label: sizeLabel(code),
        order: code,
        inRun: code >= profile.runMin && code <= profile.runMax,
        onHand: c.onHand,
        onOrder: c.onOrder,
        onOrderAtOnce: c.onOrderAtOnce,
        onOrderFuture: c.onOrderFuture,
        sold: c.sold,
      }))
      // In-run sizes first (by size), then the "other" tail.
      .sort(
        (a, b) =>
          Number(b.inRun) - Number(a.inRun) || a.order - b.order
      );

    const onHand = sizes.reduce((s, c) => s + c.onHand, 0);
    const onOrder = sizes.reduce((s, c) => s + c.onOrder, 0);
    const onOrderAtOnce = sizes.reduce((s, c) => s + c.onOrderAtOnce, 0);
    const onOrderFuture = sizes.reduce((s, c) => s + c.onOrderFuture, 0);
    const sold = sizes.reduce((s, c) => s + c.sold, 0);
    const retailPrice = num(keyOf(row, "RetailPrice"));
    const cost = num(keyOf(row, "CurrentCost"));
    const daysLastReceived = num(keyOf(row, "DaysAgoLastReceived"));
    const coverage = coverageOf(onHand, onOrder, sold);

    result.push({
      sku,
      supplierSku: str(keyOf(row, "SupplierSKU")),
      description,
      styleFamily: profile.familyOf(description, className),
      color: str(keyOf(row, "Color")),
      classCode,
      className,
      category: profile.categoryOf(className),
      retailPrice,
      cost,
      marginPct: retailPrice > 0 ? (retailPrice - cost) / retailPrice : 0,
      daysFirstReceived: num(keyOf(row, "DaysAgoFirstReceived")),
      daysLastReceived,
      sizes,
      onHand,
      onOrder,
      onOrderAtOnce,
      onOrderFuture,
      sold,
      coverage,
      sellThrough: sold + onHand > 0 ? sold / (sold + onHand) : 0,
      signal: computeSignal(profile, sold, coverage, daysLastReceived),
    });
  }

  onProgress?.(total, total);
  return result;
}
