"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  getDoc,
  query,
  where,
  doc,
  updateDoc,
  deleteField,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import type { HrEmployee, HrYearEnd } from "@/lib/hr/types";
import {
  comparisonYears,
  shortDate,
  stopsEarly,
  type YearRecords,
} from "@/lib/hr/history";
import {
  buildSheet,
  forStorage,
  type SheetData,
} from "@/lib/hr/sheet";
import PrintSteps from "@/components/hr/PrintSteps";
import Sheet, { SheetStyles } from "@/components/hr/Sheet";
import { Printer, ArrowLeft, Lock } from "lucide-react";

export default function SheetPage() {
  const params = useParams<{ employeeId: string; year: string }>();
  const employeeId = params.employeeId;
  const year = Number(params.year);
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetData | null>(null);
  const [finalizedAt, setFinalizedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // A finalized sheet is shown exactly as it was handed out.
      const ownSnap = await getDoc(
        doc(db, "hrYearEnd", `${employeeId}_${year}`)
      );
      const own = ownSnap.data() as HrYearEnd | undefined;
      if (own?.final) {
        setSheet(own.final.sheet);
        setFinalizedAt(own.final.at);
        return;
      }
      setFinalizedAt(null);

      const [rosterSnap, yearSnap] = await Promise.all([
        getDocs(collection(db, "hrEmployees")),
        getDocs(query(collection(db, "hrYearEnd"), where("year", "==", year))),
      ]);
      const roster = rosterSnap.docs.map(
        (d) => ({ id: d.id, ...d.data() } as HrEmployee)
      );
      const me = roster.find((e) => e.id === employeeId);
      if (!me) {
        setSheet(null);
        return;
      }
      const yearRecords = new Map(
        yearSnap.docs.map((d) => {
          const rec = d.data() as HrYearEnd;
          return [rec.employeeId, rec] as const;
        })
      );
      const ownRecords: YearRecords = { [year]: own };
      for (const y of comparisonYears(year).filter((y) => y !== year)) {
        const s = await getDoc(doc(db, "hrYearEnd", `${employeeId}_${y}`));
        ownRecords[y] = s.data() as HrYearEnd | undefined;
      }
      setSheet(buildSheet(me, year, roster, yearRecords, ownRecords));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the sheet.");
    } finally {
      setLoading(false);
    }
  }, [employeeId, year]);

  useEffect(() => {
    if (owner) load();
  }, [owner, load]);

  useEffect(() => {
    if (sheet) document.title = `${sheet.emp.name} · ${year} Review`;
  }, [sheet, year]);

  async function setFinal(on: boolean) {
    if (!sheet) return;
    const name = sheet.emp.name;
    const through = sheet.record?.selling?.through;
    const question = on
      ? `Finalize ${name}'s ${year} sheet?\n\nIt will stay exactly as it is now, no matter what changes later.${
          stopsEarly(through, year)
            ? `\n\nNote: the ${year} sales only run through ${shortDate(through!)}.`
            : ""
        }`
      : `Unlock ${name}'s ${year} sheet?\n\nIt will go back to showing current numbers and may no longer match the copy you gave them.`;
    if (!confirm(question)) return;
    setBusy(true);
    setError(null);
    try {
      await updateDoc(doc(db, "hrYearEnd", `${employeeId}_${year}`), {
        final: on
          ? { at: new Date().toISOString(), sheet: forStorage(sheet) }
          : deleteField(),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't save.");
    } finally {
      setBusy(false);
    }
  }

  // ─── Guards ────────────────────────────────────────────────────────────────
  if (authLoading || loading) {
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
  if (error || !sheet) {
    return (
      <div className="font-body text-sm text-brand-text/60">
        {error ?? "Employee not found."}{" "}
        <Link href="/employee-review/overview" className="text-brand-green underline">
          Back
        </Link>
      </div>
    );
  }

  const { record } = sheet;

  return (
    <div className="hr-sheet-wrap">
      {/* Controls — screen only */}
      <div className="print:hidden flex items-center gap-3 mb-4">
        <Link
          href="/employee-review/overview"
          className="flex items-center gap-1.5 font-body text-sm text-brand-text/60 hover:text-brand-text"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to editor
        </Link>
        {finalizedAt ? (
          <>
            <span className="flex items-center gap-1.5 font-body text-sm text-brand-green">
              <Lock className="w-4 h-4" />
              Finalized {new Date(finalizedAt).toLocaleDateString()}
            </span>
            <button
              onClick={() => setFinal(false)}
              disabled={busy}
              className="font-body text-sm text-brand-text/60 underline hover:text-brand-text disabled:opacity-50"
            >
              Unlock
            </button>
          </>
        ) : (
          record && (
            <button
              onClick={() => setFinal(true)}
              disabled={busy}
              className="flex items-center gap-1.5 font-body text-sm border border-brand-cream-dark rounded px-4 py-1.5 bg-white hover:bg-brand-cream transition-colors disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {busy ? "Finalizing…" : "Finalize"}
            </button>
          )
        )}
        <button
          onClick={() => window.print()}
          className="flex items-center gap-1.5 bg-brand-green text-brand-cream font-body text-sm px-4 py-1.5 rounded hover:bg-brand-green-mid transition-colors ml-auto"
        >
          <Printer className="w-4 h-4" />
          Print / Save as PDF
        </button>
      </div>

      {record && <PrintSteps />}

      <Sheet sheet={sheet} />

      <SheetStyles />
    </div>
  );
}
