"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  getDoc,
  query,
  orderBy,
  doc,
  setDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import { readJournal } from "@/lib/parsers/salesJournal";
import {
  sellingStat,
  importedHighlights,
  totalsByName,
  type PersonTotals,
} from "@/lib/hr/journal";
import {
  defaultReviewYear,
  onTeam,
  reviewYears,
  shortDate,
  stopsEarly,
} from "@/lib/hr/history";
import type { HrEmployee, HrYearEnd } from "@/lib/hr/types";
import { readHighlights } from "@/lib/hr/types";
import { Upload, Check } from "lucide-react";

const INPUT =
  "border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green";

/** "$1,064.5" and "$1,064.50" are the same highlight. */
const sameValue = (a: string, b: string) => {
  const plain = (v: string) =>
    v.replace(/[$,]/g, "").replace(/(\.\d)$/m, "$10").trim();
  return plain(a) === plain(b);
};

interface NameRow {
  name: string;
  pairs: number; // net pairs as salesperson
  tickets: number; // rung as cashier
}

export default function ImportSalesPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [year, setYear] = useState(defaultReviewYear);
  const [parsing, setParsing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [rows, setRows] = useState<NameRow[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [fileName, setFileName] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const totalsRef = useRef<Map<string, PersonTotals>>(new Map());
  const fileYearsRef = useRef<string[]>([]);
  const team = employees.filter((e) => onTeam(e, year));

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
    setRange(null);
    try {
      const buffer = await file.arrayBuffer();
      const lines = await readJournal(buffer, (c, t) =>
        setProgress(Math.round((c / t) * 100))
      );
      if (lines.length === 0) {
        throw new Error(
          "No sales found in this file. Use the .xlsx export of the Sales Journal."
        );
      }
      fileYearsRef.current = [
        ...new Set(lines.map((l) => l.date.slice(0, 4))),
      ].sort();

      let from = lines[0].date;
      let to = from;
      for (const { date } of lines) {
        if (date < from) from = date;
        if (date > to) to = date;
      }
      setRange({ from, to });

      const totals = totalsByName(lines);
      totalsRef.current = totals;
      const nameRows: NameRow[] = [...totals]
        .map(([name, p]) => ({
          name,
          pairs: p.sold - p.returned,
          tickets: p.rung.size,
        }))
        .sort((a, b) => b.pairs - a.pairs || b.tickets - a.tickets);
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
    setError(null);
    setStatus(null);
    const fileYears = fileYearsRef.current;
    if (fileYears.length !== 1 || fileYears[0] !== String(year)) {
      setError(
        `This file covers ${fileYears.join(" and ")}, but the year is set to ${year}. Nothing was saved.`
      );
      return;
    }
    setSaving(true);
    try {
      let saved = 0;
      const locked: string[] = [];
      for (const emp of team) {
        const mappedNames = rows
          .filter((r) => mapping[r.name] === emp.id)
          .map((r) => r.name);
        if (mappedNames.length === 0) continue;

        const selling = {
          ...sellingStat(
            mappedNames.flatMap((n) => totalsRef.current.get(n) ?? [])
          ),
          ...(range ? { through: range.to } : {}),
        };

        // Highlights already added from an earlier import are copies, so
        // refresh the ones that were left exactly as suggested.
        const ref = doc(db, "hrYearEnd", `${emp.id}_${year}`);
        const existing = (await getDoc(ref)).data() as HrYearEnd | undefined;
        if (existing?.final) {
          locked.push(emp.name);
          continue;
        }
        const before = importedHighlights(existing?.selling);
        const after = importedHighlights(selling);
        const highlights =
          existing?.highlights &&
          readHighlights(existing.highlights).map((h) => {
            const untouched = before.some(
              (b) => b.cap === h.cap && sameValue(b.value, h.value)
            );
            return untouched
              ? { ...h, ...after.find((a) => a.cap === h.cap) }
              : h;
          });

        await setDoc(
          ref,
          {
            employeeId: emp.id,
            year,
            selling,
            ...(highlights ? { highlights } : {}),
            updatedAt: serverTimestamp(),
          },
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
        }.${
          locked.length > 0
            ? ` Finalized sheets were left alone: ${locked.join(", ")}.`
            : ""
        }`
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

  const assignedCount = Object.values(mapping).filter((id) =>
    team.some((e) => e.id === id)
  ).length;

  return (
    <div className="max-w-3xl">
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        Import Sales
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-5">
        Upload the full-year RICS Sales Journal. Match each name to a roster
        employee, then save. Only pairs of shoes count: socks, insoles, clothing,
        fees and voided tickets are left out. Only the totals are stored, never
        the raw journal.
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
            {reviewYears().map((y) => (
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
            accept=".xlsx"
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

      {range && (
        <p className="font-body text-sm text-brand-text/70 mb-4">
          This file covers {shortDate(range.from)} to {shortDate(range.to)}.
          {stopsEarly(range.to, Number(range.to.slice(0, 4))) && (
            <span className="text-amber-700">
              {" "}
              It stops before the end of the year, so totals will be low next to
              a full year.
            </span>
          )}
        </p>
      )}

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
                  <th className="px-3 py-2 font-normal text-right">Pairs</th>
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
                      {r.pairs.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {r.tickets.toLocaleString()}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={
                          team.some((e) => e.id === mapping[r.name])
                            ? mapping[r.name]
                            : ""
                        }
                        onChange={(ev) =>
                          setMapping((m) => ({
                            ...m,
                            [r.name]: ev.target.value,
                          }))
                        }
                        className={`${INPUT} w-full`}
                      >
                        <option value="">— ignore —</option>
                        {team.map((emp) => (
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
