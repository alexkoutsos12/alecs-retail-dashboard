import * as XLSX from "xlsx";
import type {
  OnOrderSku,
  PurchaseOrder,
  PlannerSku,
  PlannerProfile,
  SizeCell,
} from "./types";
import { sizeLabel, coverageOf, computeSignal, assertBrand } from "./parseStock";

/**
 * Generic RICS Purchase Order parser for the buying planner.
 *
 * RICS exports one row per (PO, SKU, size). This collapses to one record per
 * SKU with its purchase orders broken out — each PO carries its name, ship
 * date and open (still-to-receive) quantity by size. Keyed by SKU so the
 * planner can merge it onto the matching stock item. Brand/segment agnostic:
 * family and size run come from the stock side at merge time.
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

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
function excelSerialToDate(n: number): Date {
  return new Date((Math.round(n) - 25569) * 86400000);
}
/** Normalize a RICS date (text, Date, or Excel serial) to display + sort. */
function formatDate(v: unknown): { display: string; sort: string } {
  let d: Date | null = null;
  if (typeof v === "number" && v > 0) d = excelSerialToDate(v);
  else if (v instanceof Date) d = v;
  else {
    const s = String(v ?? "").trim();
    if (!s) return { display: "", sort: "" };
    const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
    else if (/^\d+$/.test(s) && +s >= 40000 && +s <= 60000)
      d = excelSerialToDate(+s);
    else return { display: s, sort: s };
  }
  if (!d || Number.isNaN(d.getTime())) {
    const s = String(v ?? "");
    return { display: s, sort: s };
  }
  return {
    display: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`,
    sort: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(
      2,
      "0"
    )}-${String(d.getUTCDate()).padStart(2, "0")}`,
  };
}

interface Accum {
  first: Record<string, unknown>;
  pos: Map<
    string,
    { shipDisplay: string; shipSort: string; sizes: Map<number, number> }
  >;
}

export async function parsePurchaseOrders(
  buffer: ArrayBuffer,
  profile?: PlannerProfile
): Promise<OnOrderSku[]> {
  // raw:true keeps a date-formatted PO name ("04-01-2027") as literal text.
  const wb = XLSX.read(buffer, { type: "array", raw: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: null,
  });
  if (profile) assertBrand(rows, profile.brand);
  const keyOf = (row: Record<string, unknown>, name: string): unknown => {
    for (const k of Object.keys(row))
      if (k.replace(/^\ufeff/, "").trim() === name) return row[k];
    return null;
  };
  // OpenQty, when present, is authoritative (blank = fully received = 0 open).
  const hasOpenCol =
    rows.length > 0 &&
    Object.keys(rows[0]).some((k) => k.replace(/^\ufeff/, "").trim() === "OpenQty");

  const bySku = new Map<string, Accum>();
  for (const row of rows) {
    const sku = str(keyOf(row, "SKU"));
    if (!sku) continue;
    const code = Math.round(num(keyOf(row, "COL")));
    if (code <= 0) continue;
    let open: number;
    if (hasOpenCol) {
      const raw = keyOf(row, "OpenQty");
      open = raw == null || String(raw).trim() === "" ? 0 : num(raw);
    } else {
      open = Math.max(
        0,
        num(keyOf(row, "OrderedQty")) - num(keyOf(row, "RcvdQty"))
      );
    }
    if (open <= 0) continue;

    let acc = bySku.get(sku);
    if (!acc) {
      acc = { first: row, pos: new Map() };
      bySku.set(sku, acc);
    }
    const poName = str(keyOf(row, "PONumber")) || "(no PO)";
    let po = acc.pos.get(poName);
    if (!po) {
      const ship = formatDate(keyOf(row, "ShipDate"));
      po = { shipDisplay: ship.display, shipSort: ship.sort, sizes: new Map() };
      acc.pos.set(poName, po);
    }
    po.sizes.set(code, (po.sizes.get(code) ?? 0) + open);
  }

  const out: OnOrderSku[] = [];
  for (const [sku, acc] of bySku) {
    const row = acc.first;
    const className = str(keyOf(row, "Class3"));
    const pos: PurchaseOrder[] = [...acc.pos.entries()]
      .map(([poNumber, p]) => {
        const sizes = [...p.sizes.entries()]
          .map(([code, open]) => ({ code, label: sizeLabel(code), open }))
          .sort((a, b) => a.code - b.code);
        return {
          poNumber,
          shipDate: p.shipDisplay,
          shipSort: p.shipSort,
          sizes,
          total: sizes.reduce((s, c) => s + c.open, 0),
        };
      })
      .sort((a, b) => a.shipSort.localeCompare(b.shipSort));

    out.push({
      sku,
      description: str(keyOf(row, "Description")),
      color: str(keyOf(row, "Color")),
      className: className.replace(/^\d+\s*-\s*/, "").trim(),
      retailPrice: num(keyOf(row, "SkuRetail")),
      cost: num(keyOf(row, "SkuCost")),
      pos,
      onOrder: pos.reduce((s, p) => s + p.total, 0),
    });
  }
  return out;
}

/**
 * Merge purchase-order detail onto stock SKUs by SKU. When any on-order data is
 * present it is authoritative for on-order (the stock report's on-order column
 * is disregarded), so a SKU with no open PO shows nothing on order. Also
 * surfaces on-order-only SKUs (on a PO but not yet in stock).
 */
export function mergeOnOrder(
  stock: PlannerSku[],
  onOrder: OnOrderSku[],
  profile: PlannerProfile
): PlannerSku[] {
  if (onOrder.length === 0) return stock;
  const ooMap = new Map(onOrder.map((o) => [o.sku, o]));
  const seen = new Set<string>();
  const out: PlannerSku[] = [];

  const recompute = (sku: PlannerSku): PlannerSku => {
    const onOrderTot = sku.sizes.reduce((a, s) => a + s.onOrder, 0);
    const coverage = coverageOf(sku.onHand, onOrderTot, sku.sold);
    return {
      ...sku,
      onOrder: onOrderTot,
      coverage,
      signal: computeSignal(profile, sku.sold, coverage, sku.daysLastReceived),
    };
  };

  for (const s of stock) {
    seen.add(s.sku);
    const oo = ooMap.get(s.sku);
    if (!oo) {
      // No open PO → nothing on order (PO report is authoritative).
      const sizes = s.sizes.map((z) => ({ ...z, onOrder: 0 }));
      out.push(recompute({ ...s, sizes, pos: undefined }));
      continue;
    }
    const byCode = new Map<number, number>();
    for (const po of oo.pos)
      for (const z of po.sizes)
        byCode.set(z.code, (byCode.get(z.code) ?? 0) + z.open);
    const sizeMap = new Map(s.sizes.map((z) => [z.code, { ...z, onOrder: 0 }]));
    for (const [code, open] of byCode) {
      const ex = sizeMap.get(code);
      if (ex) ex.onOrder = open;
      else
        sizeMap.set(code, {
          code,
          label: sizeLabel(code),
          order: code,
          inRun: code >= profile.runMin && code <= profile.runMax,
          onHand: 0,
          onOrder: open,
          onOrderAtOnce: 0,
          onOrderFuture: 0,
          sold: 0,
        });
    }
    const sizes = [...sizeMap.values()].sort(
      (a, b) => Number(b.inRun) - Number(a.inRun) || a.order - b.order
    );
    out.push(recompute({ ...s, sizes, pos: oo.pos }));
  }

  // On-order-only SKUs (on a PO, not in the stock report).
  for (const oo of onOrder) {
    if (seen.has(oo.sku)) continue;
    const byCode = new Map<number, number>();
    for (const po of oo.pos)
      for (const z of po.sizes)
        byCode.set(z.code, (byCode.get(z.code) ?? 0) + z.open);
    const sizes: SizeCell[] = [...byCode.entries()]
      .map(([code, open]) => ({
        code,
        label: sizeLabel(code),
        order: code,
        inRun: code >= profile.runMin && code <= profile.runMax,
        onHand: 0,
        onOrder: open,
        onOrderAtOnce: 0,
        onOrderFuture: 0,
        sold: 0,
      }))
      .sort((a, b) => Number(b.inRun) - Number(a.inRun) || a.order - b.order);
    const onOrderTot = oo.onOrder;
    out.push({
      sku: oo.sku,
      supplierSku: "",
      description: oo.description,
      styleFamily: profile.familyOf(oo.description, oo.className),
      color: oo.color,
      classCode: "",
      className: oo.className,
      category: profile.categoryOf(oo.className),
      retailPrice: oo.retailPrice,
      cost: oo.cost,
      marginPct:
        oo.retailPrice > 0 ? (oo.retailPrice - oo.cost) / oo.retailPrice : 0,
      daysFirstReceived: 0,
      daysLastReceived: 0,
      sizes,
      onHand: 0,
      onOrder: onOrderTot,
      onOrderAtOnce: 0,
      onOrderFuture: 0,
      sold: 0,
      coverage: coverageOf(0, onOrderTot, 0),
      sellThrough: 0,
      signal: "none",
      pos: oo.pos,
    });
  }

  return out;
}
