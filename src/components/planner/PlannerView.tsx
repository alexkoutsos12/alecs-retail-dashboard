"use client";

import { useState, useEffect, useMemo, useCallback, Fragment } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { db, storage } from "@/lib/firebase";
import {
  collection,
  query,
  where,
  orderBy,
  getDocs,
} from "firebase/firestore";
import { ref as storageRef, getDownloadURL } from "firebase/storage";
import { mergeOnOrder } from "@/lib/planner/parsePurchaseOrders";
import type {
  PlannerSku,
  SizeCell,
  Signal,
  PlannerProfile,
  OnOrderSku,
  PurchaseOrder,
} from "@/lib/planner/types";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}
function fmtCov(sold: number, cover: number): string {
  if (sold <= 0) return "—";
  if (!Number.isFinite(cover)) return "∞";
  return `${cover.toFixed(1)}×`;
}
function coverageOf(onHand: number, onOrder: number, sold: number): number {
  if (sold > 0) return (onHand + onOrder) / sold;
  return onHand + onOrder > 0 ? Infinity : 0;
}

// Family-level signal from aggregate totals, reusing the profile thresholds.
function familySignal(
  profile: PlannerProfile,
  sold: number,
  cover: number
): Signal {
  if (sold < profile.minSoldForSignal) return "none";
  if (cover < profile.buyCoverage) return "buy";
  if (cover > profile.coolCoverage) return "cool";
  return "balanced";
}

const SIGNAL_META: Record<
  Signal,
  { label: string; cls: string; dot: string } | null
> = {
  buy: { label: "Buy more", cls: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500" },
  cool: { label: "Cool off", cls: "bg-amber-100 text-amber-800", dot: "bg-amber-500" },
  dead: { label: "Dead stock", cls: "bg-slate-100 text-slate-500", dot: "bg-slate-400" },
  balanced: { label: "Balanced", cls: "bg-sky-50 text-sky-700", dot: "bg-sky-400" },
  none: null,
};

function SignalChip({ signal }: { signal: Signal }) {
  const m = SIGNAL_META[signal];
  if (!m) return null;
  return (
    <span
      className={`align-middle rounded-full px-2 py-0.5 text-[10px] font-medium ${m.cls}`}
    >
      {m.label}
    </span>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border-l-[3px] border-brand-green rounded p-4">
      <p className="font-heading text-brand-green text-2xl font-bold leading-none">
        {value}
      </p>
      <p className="font-body text-brand-text/50 text-xs mt-1">{label}</p>
    </div>
  );
}

// ─── Grouping ────────────────────────────────────────────────────────────────

interface FamilyGroup {
  family: string;
  category: string;
  skus: PlannerSku[];
  colorGroups: ColorGroup[];
  sold: number;
  onHand: number;
  onOrder: number;
  coverage: number;
  signal: Signal;
  deadCount: number;
}

// A single colorway (same shoe + same color), possibly spanning several width
// SKUs (Regular / Wide / X-Wide), which Hoka sells as separate SKUs.
interface ColorGroup {
  key: string;
  color: string;
  skus: PlannerSku[]; // one per width, width-sorted
  sold: number;
  onHand: number;
  onOrder: number;
  coverage: number;
  signal: Signal;
}

function agg(skus: PlannerSku[]) {
  const sold = skus.reduce((s, k) => s + k.sold, 0);
  const onHand = skus.reduce((s, k) => s + k.onHand, 0);
  const onOrder = skus.reduce((s, k) => s + k.onOrder, 0);
  return { sold, onHand, onOrder, coverage: coverageOf(onHand, onOrder, sold) };
}

/** Width label parsed from a style's description. */
function widthLabel(sku: PlannerSku): string {
  const d = sku.description.toUpperCase();
  if (/X[- ]?WIDE|\bXW\b/.test(d)) return "X-Wide";
  if (/\bWIDE\b|\bWID\b|\bWI\b|\b[2-6]E\b|\bE{2,4}\b/.test(d)) return "Wide";
  if (/\bNARROW\b/.test(d)) return "Narrow";
  return "Medium";
}
const WIDTH_RANK: Record<string, number> = {
  Medium: 0,
  Wide: 1,
  "X-Wide": 2,
  Narrow: 3,
};
function szLabel(code: number): string {
  const n = code / 10;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

interface ReportMeta {
  id: string;
  storagePath: string;
  uploadedAt?: { toDate: () => Date } | null;
  filename?: string;
}

const GRID =
  "grid grid-cols-[1.5rem_minmax(0,1fr)_3rem_3rem_3rem_3.5rem_6rem] items-center gap-x-2";

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PlannerView({ profile }: { profile: PlannerProfile }) {
  const MODULE = profile.firestoreModule;
  const [skus, setSkus] = useState<PlannerSku[]>([]);
  const [report, setReport] = useState<ReportMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [signalFilter, setSignalFilter] = useState<Signal | "All">("All");
  const [sortBy, setSortBy] = useState<"sold" | "coverage" | "name">("sold");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedSkus, setExpandedSkus] = useState<Set<string>>(new Set());

  useEffect(() => {
    document.title = `Planner · ${profile.name}`;
  }, [profile.name]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(
        query(
          collection(db, "reports"),
          where("module", "==", MODULE),
          orderBy("uploadedAt", "desc")
        )
      );
      const docs = snap.docs.map((d) => ({
        id: d.id,
        data: d.data() as ReportMeta & { kind?: string },
      }));
      const stockDoc = docs.find((d) => d.data.kind !== "on-order");
      const ooDoc = docs.find((d) => d.data.kind === "on-order");
      if (!stockDoc) {
        setReport(null);
        setSkus([]);
        return;
      }
      setReport({ id: stockDoc.id, ...stockDoc.data } as ReportMeta);
      const stockUrl = await getDownloadURL(
        storageRef(storage, stockDoc.data.storagePath)
      );
      const stockRes = await fetch(
        `/api/storage-proxy?url=${encodeURIComponent(stockUrl)}`
      );
      if (!stockRes.ok)
        throw new Error(`Download failed (HTTP ${stockRes.status})`);
      let merged = (await stockRes.json()) as PlannerSku[];
      if (ooDoc) {
        try {
          const ooUrl = await getDownloadURL(
            storageRef(storage, ooDoc.data.storagePath)
          );
          const ooRes = await fetch(
            `/api/storage-proxy?url=${encodeURIComponent(ooUrl)}`
          );
          if (ooRes.ok) {
            const onOrder = (await ooRes.json()) as OnOrderSku[];
            merged = mergeOnOrder(merged, onOrder, profile);
          }
        } catch (e) {
          console.error("on-order load error:", e);
        }
      }
      setSkus(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load report.");
    } finally {
      setLoading(false);
    }
  }, [MODULE, profile]);

  useEffect(() => {
    load();
  }, [load]);

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const k of skus) if (k.category) s.add(k.category);
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [skus]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return skus.filter((k) => {
      if (categoryFilter !== "All" && k.category !== categoryFilter) return false;
      if (signalFilter !== "All" && k.signal !== signalFilter) return false;
      if (
        q &&
        !k.styleFamily.toLowerCase().includes(q) &&
        !k.description.toLowerCase().includes(q) &&
        !k.color.toLowerCase().includes(q) &&
        !k.sku.toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [skus, categoryFilter, signalFilter, search]);

  const families = useMemo<FamilyGroup[]>(() => {
    // Resolve the family at render time (not from the stored value) so family
    // rule changes take effect on redeploy without re-importing.
    const byFam = new Map<string, PlannerSku[]>();
    for (const k of filtered) {
      const fam = profile.familyOf(k.description, k.className);
      if (!byFam.has(fam)) byFam.set(fam, []);
      byFam.get(fam)!.push(k);
    }
    const groups: FamilyGroup[] = [...byFam.entries()].map(([family, list]) => {
      const a = agg(list);
      // Combine width SKUs (Regular/Wide/X-Wide) of the same color into one
      // colorway, so the same shoe + color reads as a single entry.
      const byColor = new Map<string, PlannerSku[]>();
      for (const k of list) {
        const ckey = (k.color || k.description || k.sku).toUpperCase();
        if (!byColor.has(ckey)) byColor.set(ckey, []);
        byColor.get(ckey)!.push(k);
      }
      const colorGroups: ColorGroup[] = [...byColor.entries()]
        .map(([ckey, cs]) => {
          const ca = agg(cs);
          return {
            key: `${family}::${ckey}`,
            color: cs[0].color || cs[0].description || cs[0].sku,
            skus: [...cs].sort(
              (x, y) =>
                (WIDTH_RANK[widthLabel(x)] ?? 9) -
                (WIDTH_RANK[widthLabel(y)] ?? 9)
            ),
            ...ca,
            signal: familySignal(profile, ca.sold, ca.coverage),
          };
        })
        .sort((x, y) => y.sold - x.sold);
      return {
        family,
        category: list[0].category,
        skus: [...list].sort((x, y) => y.sold - x.sold),
        colorGroups,
        ...a,
        signal: familySignal(profile, a.sold, a.coverage),
        deadCount: list.filter((k) => k.signal === "dead").length,
      };
    });
    groups.sort((x, y) => {
      if (sortBy === "name") return x.family.localeCompare(y.family);
      if (sortBy === "coverage") {
        // Most under-covered (biggest buy opportunity) first, among sellers.
        const cx = x.sold > 0 ? x.coverage : Infinity;
        const cy = y.sold > 0 ? y.coverage : Infinity;
        return cx - cy || y.sold - x.sold;
      }
      return y.sold - x.sold || y.onHand - x.onHand;
    });
    return groups;
  }, [filtered, sortBy, profile]);

  const totals = useMemo(() => agg(filtered), [filtered]);

  const toggle = (set: "fam" | "sku", key: string) => {
    const [s, setS] = set === "fam" ? [expanded, setExpanded] : [expandedSkus, setExpandedSkus];
    const n = new Set(s);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    setS(n);
  };
  const expandAll = () => setExpanded(new Set(families.map((f) => f.family)));
  const collapseAll = () => {
    setExpanded(new Set());
    setExpandedSkus(new Set());
  };

  const noReport = !loading && !report;

  return (
    <div>
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        {profile.name} Planner
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-4">
        {profile.name} by model family — annual sell-through vs. on hand and on
        order, with buy-more / cool-off signals.
        {report?.filename && (
          <>
            {" "}
            · <strong>{report.filename}</strong>
          </>
        )}
      </p>

      {noReport && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center">
          <p className="text-brand-text/50 font-body text-sm mb-3">
            No stock imported yet.
          </p>
          <Link
            href={`${profile.basePath}/import`}
            className="inline-block bg-brand-green text-brand-cream font-body text-sm px-4 py-2 rounded hover:bg-brand-green-mid"
          >
            Import Stock Status →
          </Link>
        </div>
      )}

      {loading && (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center">
          <p className="text-brand-text/40 font-body text-sm">Loading…</p>
        </div>
      )}
      {error && !loading && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-5">
          <p className="font-body text-sm text-red-600">{error}</p>
        </div>
      )}

      {!loading && !error && skus.length > 0 && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
            <StatCard label="Families" value={families.length.toLocaleString()} />
            <StatCard
              label="Colorways"
              value={filtered.length.toLocaleString()}
            />
            <StatCard
              label="Units Sold (yr)"
              value={totals.sold.toLocaleString()}
            />
            <StatCard
              label="On Hand / Order"
              value={`${totals.onHand.toLocaleString()} / ${totals.onOrder.toLocaleString()}`}
            />
            <StatCard
              label="Sell-through"
              value={pct(
                totals.sold + totals.onHand > 0
                  ? totals.sold / (totals.sold + totals.onHand)
                  : 0
              )}
            />
          </div>

          {/* Filters */}
          <div className="bg-white border border-brand-cream-dark rounded px-3 py-2.5 flex flex-wrap gap-2 items-center mb-4">
            <div className="flex gap-1 flex-wrap">
              {["All", ...categories].map((c) => (
                <button
                  key={c}
                  onClick={() => setCategoryFilter(c)}
                  className={`font-body text-xs px-2.5 py-1 rounded transition-colors ${
                    categoryFilter === c
                      ? "bg-brand-green text-brand-cream"
                      : "bg-brand-cream text-brand-text/70 hover:bg-brand-cream-dark"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="flex gap-1 border-l border-brand-cream-dark pl-2 ml-1">
              {(
                [
                  ["All", "All"],
                  ["buy", "Buy more"],
                  ["cool", "Cool off"],
                  ["balanced", "Balanced"],
                  ["dead", "Dead"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  onClick={() => setSignalFilter(val as Signal | "All")}
                  className={`font-body text-xs px-2.5 py-1 rounded transition-colors ${
                    signalFilter === val
                      ? val === "buy"
                        ? "bg-emerald-600 text-white"
                        : val === "cool"
                        ? "bg-amber-600 text-white"
                        : "bg-brand-green text-brand-cream"
                      : "bg-brand-cream text-brand-text/70 hover:bg-brand-cream-dark"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 ml-auto border border-brand-cream-dark rounded px-2 py-1">
              <Search className="w-3.5 h-3.5 text-brand-text/40" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search model, color, SKU"
                className="font-body text-sm bg-transparent focus:outline-none w-44"
              />
            </label>
          </div>

          {/* Sort + expand controls */}
          <div className="flex items-center gap-3 mb-3 font-body text-xs">
            <span className="text-brand-text/40">Sort</span>
            {(
              [
                ["sold", "Top sellers"],
                ["coverage", "Most under-covered"],
                ["name", "Model A–Z"],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setSortBy(val)}
                className={`px-2.5 py-1 rounded transition-colors ${
                  sortBy === val
                    ? "bg-brand-green text-brand-cream"
                    : "bg-brand-cream text-brand-text/70 hover:bg-brand-cream-dark"
                }`}
              >
                {lbl}
              </button>
            ))}
            <div className="ml-auto flex gap-3">
              <button onClick={expandAll} className="text-brand-green hover:underline">
                Expand all
              </button>
              <button
                onClick={collapseAll}
                className="text-brand-text/50 hover:underline"
              >
                Collapse all
              </button>
            </div>
          </div>

          {/* Column header */}
          <div className="overflow-x-auto">
            <div className="min-w-[640px] text-sm font-body space-y-3">
              <div
                className={`${GRID} px-3 text-brand-text/50 text-xs border-2 border-transparent`}
              >
                <div />
                <div>Model / Colorway</div>
                <div className="text-right">Sold</div>
                <div className="text-right">Hand</div>
                <div className="text-right">Order</div>
                <div className="text-right">Cov</div>
                <div className="text-right">Signal</div>
              </div>

              {families.length === 0 ? (
                <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center text-brand-text/50">
                  Nothing matches these filters.
                </div>
              ) : (
                families.map((fg) => (
                  <FamilyBox
                    key={fg.family}
                    fg={fg}
                    open={expanded.has(fg.family)}
                    expandedSkus={expandedSkus}
                    onToggle={() => toggle("fam", fg.family)}
                    onToggleSku={(k) => toggle("sku", k)}
                  />
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Family box ──────────────────────────────────────────────────────────────

function Metric({ v, muted }: { v: number; muted?: boolean }) {
  return (
    <div
      className={`text-right tabular-nums ${muted ? "text-brand-text/50" : ""}`}
    >
      {v || ""}
    </div>
  );
}

function FamilyBox({
  fg,
  open,
  expandedSkus,
  onToggle,
  onToggleSku,
}: {
  fg: FamilyGroup;
  open: boolean;
  expandedSkus: Set<string>;
  onToggle: () => void;
  onToggleSku: (k: string) => void;
}) {
  const accent =
    fg.signal === "buy"
      ? "border-emerald-300"
      : fg.signal === "cool"
      ? "border-amber-300"
      : "border-brand-cream-dark";
  return (
    <div className={`rounded-lg border-2 ${accent} bg-white overflow-hidden`}>
      <div
        onClick={onToggle}
        className={`${GRID} px-3 py-2.5 cursor-pointer select-none hover:bg-brand-cream/30`}
      >
        <div className="text-brand-green/50">
          <ChevronRight
            className={`w-4 h-4 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </div>
        <div className="min-w-0">
          <span className="font-heading font-semibold text-brand-text">
            {fg.family}
          </span>{" "}
          <span className="font-body font-normal text-brand-text/40 text-xs">
            · {fg.category} · {fg.colorGroups.length} colorway
            {fg.colorGroups.length === 1 ? "" : "s"}
            {fg.deadCount > 0 ? ` · ${fg.deadCount} dead` : ""}
          </span>
        </div>
        <Metric v={fg.sold} />
        <Metric v={fg.onHand} muted />
        <Metric v={fg.onOrder} muted />
        <div className="text-right tabular-nums text-brand-text/70">
          {fmtCov(fg.sold, fg.coverage)}
        </div>
        <div className="text-right">
          <SignalChip signal={fg.signal} />
        </div>
      </div>

      {open && (
        <div className="border-t border-brand-cream-dark">
          <SizeSummary skus={fg.skus} />
          <IncomingSummary skus={fg.skus} />
          {fg.colorGroups.map((cg) => (
            <ColorGroupRow
              key={cg.key}
              cg={cg}
              open={expandedSkus.has(cg.key)}
              onToggle={() => onToggleSku(cg.key)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ColorGroupRow({
  cg,
  open,
  onToggle,
}: {
  cg: ColorGroup;
  open: boolean;
  onToggle: () => void;
}) {
  const m = SIGNAL_META[cg.signal];
  const multi = cg.skus.length > 1;
  const lastReceived = Math.min(...cg.skus.map((s) => s.daysLastReceived));
  return (
    <>
      <div
        onClick={onToggle}
        className={`${GRID} px-3 py-1.5 cursor-pointer select-none hover:bg-brand-cream/30 border-t border-brand-cream`}
      >
        <div className="pl-5 text-brand-text/30">
          <ChevronRight
            className={`w-3 h-3 transition-transform ${open ? "rotate-90" : ""}`}
          />
        </div>
        <div className="min-w-0 truncate text-brand-text/80">
          {m && (
            <span
              className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle ${m.dot}`}
            />
          )}
          {cg.color || "—"}{" "}
          {multi ? (
            <span className="text-brand-text/40 text-[11px]">
              · {cg.skus.length} widths
            </span>
          ) : (
            <span className="text-brand-text/40 font-mono text-[11px]">
              {cg.skus[0].sku}
            </span>
          )}
        </div>
        <Metric v={cg.sold} />
        <Metric v={cg.onHand} muted />
        <Metric v={cg.onOrder} muted />
        <div className="text-right tabular-nums text-brand-text/60">
          {fmtCov(cg.sold, cg.coverage)}
        </div>
        <div className="text-right text-[10px] text-brand-text/40">
          {lastReceived > 365
            ? `${Math.round(lastReceived / 365)}y old`
            : `${lastReceived}d`}
        </div>
      </div>
      {open && (
        <div className="border-t border-brand-cream">
          {cg.skus.map((sku) => (
            <SizeGrid
              key={sku.sku}
              sku={sku}
              width={multi ? widthLabel(sku) : undefined}
            />
          ))}
        </div>
      )}
    </>
  );
}

// ─── Size summary (family size curve) ────────────────────────────────────────

interface CurveCell {
  code: number;
  label: string;
  inRun: boolean;
  onHand: number;
  onOrder: number;
  sold: number;
}

function buildCurve(skus: PlannerSku[]): CurveCell[] {
  const m = new Map<number, CurveCell>();
  for (const k of skus) {
    for (const s of k.sizes) {
      const e =
        m.get(s.code) ??
        {
          code: s.code,
          label: s.label,
          inRun: s.inRun,
          onHand: 0,
          onOrder: 0,
          sold: 0,
        };
      e.onHand += s.onHand;
      e.onOrder += s.onOrder;
      e.sold += s.sold;
      m.set(s.code, e);
    }
  }
  return [...m.values()].sort(
    (a, b) => Number(b.inRun) - Number(a.inRun) || a.code - b.code
  );
}

function heat(n: number, scale: "stock" | "sold"): string {
  if (n <= 0) return "";
  const stock = ["bg-emerald-50", "bg-emerald-100", "bg-emerald-200", "bg-emerald-300", "bg-emerald-400"];
  const sold = ["bg-amber-50", "bg-amber-100", "bg-amber-200", "bg-amber-300", "bg-amber-400"];
  const arr = scale === "stock" ? stock : sold;
  const idx = n <= 2 ? 0 : n <= 5 ? 1 : n <= 12 ? 2 : n <= 30 ? 3 : 4;
  return arr[idx];
}

interface WCell {
  oh: number;
  oo: number;
  sold: number;
}

// The three curve rows (On hand / Sold / On order) for one width's cells,
// aligned to the shared size columns.
function SizeRows({
  cols,
  inRunLen,
  cells,
}: {
  cols: CurveCell[];
  inRunLen: number;
  cells: Map<number, WCell>;
}) {
  const g = (code: number): WCell => cells.get(code) ?? { oh: 0, oo: 0, sold: 0 };
  const div = (i: number, inRun: boolean) =>
    !inRun && i === inRunLen ? "border-l-2 border-brand-cream-dark" : "";
  const totOh = cols.reduce((a, c) => a + g(c.code).oh, 0);
  const totSo = cols.reduce((a, c) => a + g(c.code).sold, 0);
  const totOo = cols.reduce((a, c) => a + g(c.code).oo, 0);
  return (
    <>
      <tr>
        <td className="pr-3 py-0.5 text-right text-brand-text/50">On hand</td>
        {cols.map((c, i) => {
          const v = g(c.code);
          const gap = v.oh + v.oo === 0 && v.sold > 0;
          return (
            <td
              key={c.code}
              className={`px-1.5 py-1 text-center tabular-nums ${
                gap ? "bg-red-100 text-red-700 font-semibold" : heat(v.oh, "stock")
              } ${div(i, c.inRun)}`}
            >
              {gap ? "0" : v.oh || ""}
            </td>
          );
        })}
        <td className="pl-3 py-1 text-center tabular-nums font-semibold border-l border-brand-cream-dark">
          {totOh}
        </td>
      </tr>
      <tr>
        <td className="pr-3 py-0.5 text-right text-brand-text/50">Sold</td>
        {cols.map((c, i) => (
          <td
            key={c.code}
            className={`px-1.5 py-1 text-center tabular-nums ${heat(
              g(c.code).sold,
              "sold"
            )} ${div(i, c.inRun)}`}
          >
            {g(c.code).sold || ""}
          </td>
        ))}
        <td className="pl-3 py-1 text-center tabular-nums font-semibold border-l border-brand-cream-dark">
          {totSo}
        </td>
      </tr>
      <tr className="text-brand-text/50">
        <td className="pr-3 py-0.5 text-right">On order</td>
        {cols.map((c, i) => (
          <td
            key={c.code}
            className={`px-1.5 py-1 text-center tabular-nums ${div(i, c.inRun)}`}
          >
            {g(c.code).oo || ""}
          </td>
        ))}
        <td className="pl-3 py-1 text-center tabular-nums border-l border-brand-cream-dark">
          {totOo}
        </td>
      </tr>
    </>
  );
}

function SizeSummary({ skus }: { skus: PlannerSku[] }) {
  const curve = buildCurve(skus);
  if (curve.length === 0) return null;
  const inRun = curve.filter((c) => c.inRun);
  const other = curve.filter((c) => !c.inRun);
  const cols = [...inRun, ...other];

  // Per-width size cells (Medium / Wide / X-Wide sell as separate SKUs but a
  // buyer orders each width's curve on its own).
  const widthMap = new Map<string, Map<number, WCell>>();
  for (const k of skus) {
    const w = widthLabel(k);
    let wm = widthMap.get(w);
    if (!wm) {
      wm = new Map();
      widthMap.set(w, wm);
    }
    for (const s of k.sizes) {
      const e = wm.get(s.code) ?? { oh: 0, oo: 0, sold: 0 };
      e.oh += s.onHand;
      e.oo += s.onOrder;
      e.sold += s.sold;
      wm.set(s.code, e);
    }
  }
  const widths = [...widthMap.keys()].sort(
    (a, b) => (WIDTH_RANK[a] ?? 9) - (WIDTH_RANK[b] ?? 9)
  );
  const multi = widths.length > 1;

  return (
    <div className="bg-white px-4 py-3">
      <p className="font-body text-[11px] uppercase tracking-wider text-brand-text/40 mb-2">
        Size curve · {skus.length} colorway{skus.length === 1 ? "" : "s"}
        {multi ? " · split by width" : ""}
        {other.length > 0 ? " · right of divider = out-of-run sizes" : ""}
      </p>
      <div className="overflow-x-auto">
        <table className="text-xs font-body">
          <thead>
            <tr className="text-brand-text/40">
              <th className="pr-3 py-1 text-right font-normal" />
              {cols.map((c, i) => (
                <th
                  key={c.code}
                  className={`px-1.5 py-1 text-center font-semibold min-w-[32px] ${
                    c.inRun ? "text-brand-text/70" : "text-brand-text/40"
                  } ${!c.inRun && i === inRun.length ? "border-l-2 border-brand-cream-dark" : ""}`}
                >
                  {c.label}
                </th>
              ))}
              <th className="pl-3 py-1 text-center font-semibold text-brand-text/50 border-l border-brand-cream-dark">
                Tot
              </th>
            </tr>
          </thead>
          <tbody>
            {widths.map((w, wi) => (
              <Fragment key={w}>
                {multi && (
                  <tr>
                    <td
                      colSpan={cols.length + 2}
                      className={`pb-0.5 text-brand-green font-semibold text-[11px] ${
                        wi > 0 ? "pt-3" : ""
                      }`}
                    >
                      {w}
                    </td>
                  </tr>
                )}
                <SizeRows
                  cols={cols}
                  inRunLen={inRun.length}
                  cells={widthMap.get(w)!}
                />
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-brand-text/40 mt-2">
        Amber = units sold (darker = more) · green = on hand · red 0 = sold with
        nothing on hand or order (size gap to chase).
      </p>
    </div>
  );
}

// ─── Incoming purchase orders (what's coming and when) ───────────────────────

interface PoAgg {
  poNumber: string;
  shipDate: string;
  shipSort: string;
  bySize: Map<number, number>;
  total: number;
}

function IncomingSummary({ skus }: { skus: PlannerSku[] }) {
  const poMap = new Map<string, PoAgg>();
  const codes = new Set<number>();
  for (const k of skus) {
    for (const po of k.pos ?? []) {
      let r = poMap.get(po.poNumber);
      if (!r) {
        r = {
          poNumber: po.poNumber,
          shipDate: po.shipDate,
          shipSort: po.shipSort,
          bySize: new Map(),
          total: 0,
        };
        poMap.set(po.poNumber, r);
      }
      for (const z of po.sizes) {
        if (z.open <= 0) continue;
        r.bySize.set(z.code, (r.bySize.get(z.code) ?? 0) + z.open);
        r.total += z.open;
        codes.add(z.code);
      }
    }
  }
  if (poMap.size === 0) return null;
  const cols = [...codes].sort((a, b) => a - b);
  const rows = [...poMap.values()].sort(
    (a, b) =>
      a.shipSort.localeCompare(b.shipSort) ||
      a.poNumber.localeCompare(b.poNumber)
  );
  const totalBySize = new Map<number, number>();
  let grand = 0;
  for (const r of rows)
    for (const [c, q] of r.bySize) {
      totalBySize.set(c, (totalBySize.get(c) ?? 0) + q);
      grand += q;
    }
  return (
    <div className="bg-indigo-50/60 px-4 py-3 border-t-2 border-indigo-200">
      <p className="font-body text-[11px] uppercase tracking-wider text-indigo-500 mb-2 flex items-center gap-2">
        <span className="inline-block w-2 h-2 rounded-full bg-indigo-500" />
        Incoming · {rows.length} purchase order{rows.length === 1 ? "" : "s"} ·{" "}
        {grand} pairs
      </p>
      <div className="overflow-x-auto">
        <table className="text-xs font-body">
          <thead>
            <tr className="text-indigo-400">
              <th className="pr-3 py-1 text-left font-normal">PO · ship date</th>
              {cols.map((c) => (
                <th
                  key={c}
                  className="px-1.5 py-1 text-center font-semibold text-indigo-600 min-w-[32px]"
                >
                  {szLabel(c)}
                </th>
              ))}
              <th className="pl-3 py-1 text-center font-semibold text-indigo-500">
                Tot
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.poNumber} className="border-t border-indigo-100">
                <td className="pr-3 py-0.5 text-left whitespace-nowrap text-indigo-700">
                  <span className="font-semibold">{r.poNumber}</span>
                  {r.shipDate && (
                    <span className="text-indigo-400"> · {r.shipDate}</span>
                  )}
                </td>
                {cols.map((c) => {
                  const q = r.bySize.get(c) || 0;
                  return (
                    <td
                      key={c}
                      className={`px-1.5 py-1 text-center tabular-nums ${
                        q > 0
                          ? "bg-indigo-100 text-indigo-800 font-medium"
                          : "text-indigo-200"
                      }`}
                    >
                      {q || ""}
                    </td>
                  );
                })}
                <td className="pl-3 py-1 text-center tabular-nums font-semibold text-indigo-800 border-l border-indigo-200">
                  {r.total}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-indigo-200 font-semibold text-indigo-800">
              <td className="pr-3 py-1 text-left">All POs</td>
              {cols.map((c) => (
                <td key={c} className="px-1.5 py-1 text-center tabular-nums">
                  {totalBySize.get(c) || ""}
                </td>
              ))}
              <td className="pl-3 py-1 text-center tabular-nums border-l border-indigo-200">
                {grand}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-indigo-400 mt-2">
        Each row is one open purchase order — pairs coming in by size, with its
        ship date.
      </p>
    </div>
  );
}

// ─── Per-colorway size grid ──────────────────────────────────────────────────

function SizeGrid({ sku, width }: { sku: PlannerSku; width?: string }) {
  const inRun = sku.sizes.filter((s) => s.inRun);
  const other = sku.sizes.filter((s) => !s.inRun);
  const cols: SizeCell[] = [...inRun, ...other];
  const ohTot = sku.sizes.reduce((a, s) => a + s.onHand, 0);
  const soldTot = sku.sizes.reduce((a, s) => a + s.sold, 0);
  const ooTot = sku.sizes.reduce((a, s) => a + s.onOrder, 0);
  const pos: PurchaseOrder[] = sku.pos ?? [];
  return (
    <div className="bg-brand-cream/30 px-4 py-3 border-t border-brand-cream first:border-t-0">
      <div className="flex flex-wrap gap-4 text-xs font-body text-brand-text/50 mb-2">
        {width && (
          <span className="font-semibold text-brand-green">{width}</span>
        )}
        <span>
          SKU <span className="text-brand-text/70">{sku.sku}</span>
        </span>
        <span>
          Retail{" "}
          <span className="text-brand-text/70">
            ${sku.retailPrice.toFixed(2)}
          </span>
        </span>
        <span>
          Cost <span className="text-brand-text/70">${sku.cost.toFixed(2)}</span>
        </span>
        <span>
          Margin <span className="text-brand-text/70">{pct(sku.marginPct)}</span>
        </span>
        <span>
          Last received{" "}
          <span className="text-brand-text/70">{sku.daysLastReceived}d ago</span>
        </span>
        <span>
          Class <span className="text-brand-text/70">{sku.className}</span>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="text-xs font-body">
          <tbody>
            <tr>
              <td className="pr-2 py-0.5 text-brand-text/40 text-right">Size</td>
              {cols.map((s, i) => (
                <td
                  key={s.code}
                  className={`px-2 py-0.5 text-center font-medium min-w-[32px] ${
                    s.inRun ? "text-brand-text" : "text-brand-text/40"
                  } ${!s.inRun && i === inRun.length ? "border-l-2 border-brand-cream-dark" : ""}`}
                >
                  {s.label}
                </td>
              ))}
              <td className="pl-3 py-0.5 text-center font-semibold text-brand-text/50 border-l border-brand-cream-dark">
                Tot
              </td>
            </tr>
            <tr>
              <td className="pr-2 py-0.5 text-brand-text/40 text-right">On hand</td>
              {cols.map((s, i) => {
                const gap = s.onHand + s.onOrder === 0 && s.sold > 0;
                return (
                  <td
                    key={s.code}
                    className={`px-2 py-0.5 text-center tabular-nums ${
                      gap ? "bg-red-100 text-red-700 font-semibold rounded" : "text-brand-text/70"
                    } ${!s.inRun && i === inRun.length ? "border-l-2 border-brand-cream-dark" : ""}`}
                  >
                    {gap ? "0" : s.onHand || ""}
                  </td>
                );
              })}
              <td className="pl-3 py-0.5 text-center tabular-nums font-semibold border-l border-brand-cream-dark">
                {ohTot}
              </td>
            </tr>
            <tr>
              <td className="pr-2 py-0.5 text-brand-text/40 text-right">Sold</td>
              {cols.map((s, i) => (
                <td
                  key={s.code}
                  className={`px-2 py-0.5 text-center tabular-nums ${heat(s.sold, "sold")} ${
                    !s.inRun && i === inRun.length ? "border-l-2 border-brand-cream-dark" : ""
                  }`}
                >
                  {s.sold || ""}
                </td>
              ))}
              <td className="pl-3 py-0.5 text-center tabular-nums font-semibold border-l border-brand-cream-dark">
                {soldTot}
              </td>
            </tr>
            {pos.length > 0 ? (
              pos.map((po, pi) => {
                const open = new Map(
                  po.sizes.map((z) => [z.code, z.open] as [number, number])
                );
                return (
                  <tr
                    key={`${po.poNumber}-${pi}`}
                    className="bg-indigo-50/70 border-t border-indigo-100"
                  >
                    <td className="pr-2 py-0.5 text-right text-indigo-700 whitespace-nowrap">
                      <span className="font-semibold">{po.poNumber}</span>
                      {po.shipDate && (
                        <span className="text-indigo-400"> · {po.shipDate}</span>
                      )}
                    </td>
                    {cols.map((s, i) => {
                      const q = open.get(s.code) || 0;
                      return (
                        <td
                          key={s.code}
                          className={`px-2 py-0.5 text-center tabular-nums ${
                            q > 0
                              ? "bg-indigo-100 text-indigo-800 font-medium rounded"
                              : "text-indigo-300"
                          } ${
                            !s.inRun && i === inRun.length
                              ? "border-l-2 border-brand-cream-dark"
                              : ""
                          }`}
                        >
                          {q || ""}
                        </td>
                      );
                    })}
                    <td className="pl-3 py-0.5 text-center tabular-nums font-semibold text-indigo-800 border-l border-indigo-200">
                      {po.total}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td className="pr-2 py-0.5 text-brand-text/40 text-right">
                  On order
                </td>
                {cols.map((s, i) => (
                  <td
                    key={s.code}
                    className={`px-2 py-0.5 text-center tabular-nums text-brand-text/50 ${
                      !s.inRun && i === inRun.length ? "border-l-2 border-brand-cream-dark" : ""
                    }`}
                  >
                    {s.onOrder || ""}
                  </td>
                ))}
                <td className="pl-3 py-0.5 text-center tabular-nums font-semibold text-brand-text/60 border-l border-brand-cream-dark">
                  {ooTot || ""}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
