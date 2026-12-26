"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  query,
  orderBy,
  doc,
  setDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import { parseSalesJournalPerformance } from "@/lib/parsers/parseSalesJournalPerformance";
import type { HrEmployee, HrSellingStat } from "@/lib/hr/types";
import { Upload, Check } from "lucide-react";

const INPUT =
  "border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green";

const THIS_YEAR = new Date().getFullYear();
const YEARS = [THIS_YEAR, THIS_YEAR - 1, THIS_YEAR - 2];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface SalesAgg {
  sales: number;
  returns: number;
}
interface Aggregates {
  sales: Map<string, SalesAgg>; // by salesperson name
  tickets: Map<string, Set<string>>; // by cashier name → distinct tickets
  monthly: Map<string, Map<string, number>>; // salesperson → "YYYY-MM" → units
  ticketTotals: Map<string, Map<string, { amt: number; date: string }>>; // salesperson → ticket → total
  outlet: Map<string, number>; // salesperson → outlet items (perks === 1)
}

interface NameRow {
  name: string;
  units: number; // as salesperson (net)
  tickets: number; // as cashier (distinct)
}

function emptyAgg(): Aggregates {
  return {
    sales: new Map(),
    tickets: new Map(),
    monthly: new Map(),
    ticketTotals: new Map(),
    outlet: new Map(),
  };
}

export default function ImportSalesPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [year, setYear] = useState(THIS_YEAR);
  const [parsing, setParsing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [rows, setRows] = useState<NameRow[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [fileName, setFileName] = useState("");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const aggRef = useRef<Aggregates>(emptyAgg());

  useEffect(() => {
    document.title = "Import Sales · Employee Review";
  }, []);

  useEffect(() => {
    if (!owner) return;
    (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, "hrEmployees"), orderBy("name"))
        );
        setEmployees(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as HrEmployee))
            .filter((e) => e.active)
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load roster.");
      }
    })();
  }, [owner]);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParsing(true);
    setProgress(0);
    setError(null);
    setStatus(null);
    setRows([]);
    try {
      const buffer = await file.arrayBuffer();
      const txns = await parseSalesJournalPerformance(buffer, "hr", (c, t) =>
        setProgress(t > 0 ? Math.round((c / t) * 100) : 0)
      );

      const agg = emptyAgg();
      for (const t of txns) {
        if (t.salesperson) {
          const s = agg.sales.get(t.salesperson) ?? { sales: 0, returns: 0 };
          if (t.isReturn) s.returns++;
          else s.sales++;
          agg.sales.set(t.salesperson, s);
          if (!t.isReturn) {
            if (t.perks === 1) {
              agg.outlet.set(
                t.salesperson,
                (agg.outlet.get(t.salesperson) ?? 0) + 1
              );
            }
            const mo = (t.date || "").slice(0, 7);
            if (mo) {
              const mm: Map<string, number> =
                agg.monthly.get(t.salesperson) ?? new Map();
              mm.set(mo, (mm.get(mo) ?? 0) + 1);
              agg.monthly.set(t.salesperson, mm);
            }
            if (t.ticketNumber) {
              const tt: Map<string, { amt: number; date: string }> =
                agg.ticketTotals.get(t.salesperson) ?? new Map();
              const cur = tt.get(t.ticketNumber) ?? { amt: 0, date: t.date };
              cur.amt += t.salePrice || 0;
              tt.set(t.ticketNumber, cur);
              agg.ticketTotals.set(t.salesperson, tt);
            }
          }
        }
        if (t.cashier && t.ticketNumber) {
          const set = agg.tickets.get(t.cashier) ?? new Set<string>();
          set.add(t.ticketNumber);
          agg.tickets.set(t.cashier, set);
        }
      }
      aggRef.current = agg;

      const names = new Set<string>([
        ...agg.sales.keys(),
        ...agg.tickets.keys(),
      ]);
      const nameRows: NameRow[] = [...names]
        .map((name) => {
          const s = agg.sales.get(name);
          return {
            name,
            units: s ? s.sales - s.returns : 0,
            tickets: agg.tickets.get(name)?.size ?? 0,
          };
        })
        .sort((a, b) => b.units - a.units || b.tickets - a.tickets);
      setRows(nameRows);

      // Auto-match from each employee's saved salesNames.
      const nameToEmp = new Map<string, string>();
      for (const emp of employees) {
        for (const n of emp.salesNames ?? []) {
          nameToEmp.set(n.toLowerCase().trim(), emp.id);
        }
      }
      const initial: Record<string, string> = {};
      for (const r of nameRows) {
        initial[r.name] = nameToEmp.get(r.name.toLowerCase().trim()) ?? "";
      }
      setMapping(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read the file.");
    } finally {
      setParsing(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const agg = aggRef.current;
      let saved = 0;
      for (const emp of employees) {
        const mappedNames = rows
          .filter((r) => mapping[r.name] === emp.id)
          .map((r) => r.name);
        if (mappedNames.length === 0) continue;

        let totSales = 0;
        let totReturns = 0;
        let outlet = 0;
        const tset = new Set<string>();
        const mo = new Map<string, number>();
        let biggest = { amt: 0, date: "" };
        for (const name of mappedNames) {
          const s = agg.sales.get(name);
          if (s) {
            totSales += s.sales;
            totReturns += s.returns;
          }
          outlet += agg.outlet.get(name) ?? 0;
          agg.tickets.get(name)?.forEach((x) => tset.add(x));
          agg.monthly
            .get(name)
            ?.forEach((v, k) => mo.set(k, (mo.get(k) ?? 0) + v));
          agg.ticketTotals.get(name)?.forEach((v) => {
            if (v.amt > biggest.amt) biggest = { amt: v.amt, date: v.date };
          });
        }
        let bestMo = "";
        let bestUnits = 0;
        mo.forEach((v, k) => {
          if (v > bestUnits) {
            bestUnits = v;
            bestMo = k;
          }
        });
        const selling: HrSellingStat = {
          unitsSold: totSales - totReturns,
          cashieringTickets: tset.size,
          returnsPct: totSales > 0 ? (totReturns / totSales) * 100 : 0,
          outletItems: outlet,
          ...(biggest.amt > 0
            ? {
                biggestSale: Math.round(biggest.amt * 100) / 100,
                biggestSaleDate: biggest.date,
              }
            : {}),
          ...(bestMo
            ? {
                standoutMonth: MONTHS[Number(bestMo.slice(5, 7)) - 1],
                standoutMonthUnits: bestUnits,
              }
            : {}),
        };

        await setDoc(
          doc(db, "hrYearEnd", `${emp.id}_${year}`),
          { employeeId: emp.id, year, selling, updatedAt: serverTimestamp() },
          { merge: true }
        );
        // Remember these name spellings so next year auto-matches.
        await updateDoc(doc(db, "hrEmployees", emp.id), {
          salesNames: arrayUnion(...mappedNames),
        });
        saved++;
      }
      setStatus(
        `Saved ${year} selling metrics for ${saved} employee${
          saved === 1 ? "" : "s"
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  // ─── Guards ──────────────────────────────────────────────────────────────
  if (authLoading) {
    return <p className="text-brand-text/50 font-body">Loading…</p>;
  }
  if (!owner) {
    return (
      <div className="bg-white border-l-[3px] border-red-500 rounded p-6 max-w-lg">
        <h1 className="font-heading text-lg font-bold text-brand-green mb-1">
          Access denied
        </h1>
        <p className="font-body text-sm text-brand-text/60">
          This area is restricted to the store owners.
        </p>
      </div>
    );
  }

  const assignedCount = Object.values(mapping).filter(Boolean).length;

  return (
    <div className="max-w-3xl">
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        Import Sales
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-5">
        Upload the full-year RICS Sales Journal. Match each name to a roster
        employee, then save — units sold, cashiering tickets, returns, biggest
        sale, and standout month are written to that year&apos;s records. Only
        the totals are stored, never the raw journal.
      </p>

      {error && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-3 mb-4 font-body text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Upload bar */}
      <div className="bg-white border border-brand-cream-dark rounded-lg p-4 mb-5 flex flex-wrap gap-4 items-end">
        <label className="block">
          <span className="font-body text-xs text-brand-text/50 mb-1 block">
            Year
          </span>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className={INPUT}
          >
            {YEARS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex items-center gap-2 bg-brand-green text-brand-cream font-body text-sm px-4 py-2 rounded cursor-pointer hover:bg-brand-green-mid transition-colors">
          <Upload className="w-4 h-4" />
          {parsing ? `Parsing… ${progress}%` : "Choose Sales Journal"}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFile}
            disabled={parsing}
            className="hidden"
          />
        </label>
        {fileName && !parsing && (
          <span className="font-body text-xs text-brand-text/50 pb-2">
            {fileName}
          </span>
        )}
      </div>

      {/* Matching table */}
      {rows.length > 0 && (
        <>
          <div className="flex items-center justify-between mb-2">
            <p className="font-body text-sm text-brand-text/60">
              {rows.length} names found · {assignedCount} assigned
            </p>
          </div>
          <div className="bg-white border-l-[3px] border-brand-green rounded overflow-hidden overflow-x-auto mb-5">
            <table className="w-full text-sm font-body min-w-[560px]">
              <thead>
                <tr className="border-b border-brand-cream-dark text-left text-brand-text/50">
                  <th className="px-3 py-2 font-normal">Name in journal</th>
                  <th className="px-3 py-2 font-normal text-right">Units</th>
                  <th className="px-3 py-2 font-normal text-right">Tickets</th>
                  <th className="px-3 py-2 font-normal">Assign to</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.name}
                    className="border-b border-brand-cream last:border-0"
                  >
                    <td className="px-3 py-2 font-medium">{r.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.units.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.tickets.toLocaleString()}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={mapping[r.name] ?? ""}
                        onChange={(ev) =>
                          setMapping((m) => ({
                            ...m,
                            [r.name]: ev.target.value,
                          }))
                        }
                        className={`${INPUT} w-full`}
                      >
                        <option value="">— ignore —</option>
                        {employees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sticky bottom-0 bg-brand-cream pt-3 pb-1 flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving || assignedCount === 0}
              className="bg-brand-green text-brand-cream font-body text-sm px-5 py-2 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-50"
            >
              {saving ? "Saving…" : `Save ${year} metrics`}
            </button>
            {status && (
              <span className="flex items-center gap-1 font-body text-sm text-brand-green">
                <Check className="w-4 h-4" />
                {status}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
