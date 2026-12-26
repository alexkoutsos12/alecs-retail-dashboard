"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  collection,
  getDocs,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { ArrowLeft, Printer } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import { isHrOwner } from "@/lib/hr/access";
import { onTeam } from "@/lib/hr/history";
import type { SheetData } from "@/lib/hr/sheet";
import type { HrEmployee, HrYearEnd } from "@/lib/hr/types";
import Sheet, { SheetStyles } from "@/components/hr/Sheet";

/** Every finalized sheet for a year, each person starting on a new page. */
export default function PrintAllPage() {
  const year = Number(useParams<{ year: string }>().year);
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [sheets, setSheets] = useState<
    { id: string; sheet: SheetData }[] | null
  >(null);
  const [missing, setMissing] = useState<HrEmployee[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = `Employee Reviews ${year}`;
  }, [year]);

  useEffect(() => {
    if (!owner) return;
    Promise.all([
      getDocs(query(collection(db, "hrYearEnd"), where("year", "==", year))),
      getDocs(query(collection(db, "hrEmployees"), orderBy("name"))),
    ])
      .then(([records, roster]) => {
        const done = records.docs.flatMap((d) => {
          const rec = d.data() as HrYearEnd;
          return rec.final
            ? [{ id: rec.employeeId, sheet: rec.final.sheet }]
            : [];
        });
        done.sort((a, b) => a.sheet.emp.name.localeCompare(b.sheet.emp.name));
        const ids = new Set(done.map((s) => s.id));
        setSheets(done);
        setMissing(
          roster.docs
            .map((d) => ({ id: d.id, ...d.data() } as HrEmployee))
            .filter((e) => onTeam(e, year) && !ids.has(e.id))
        );
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load sheets.")
      );
  }, [owner, year]);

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

  return (
    <div>
      <div className="print:hidden mb-5 font-body text-sm">
        <div className="flex items-center gap-3 mb-4">
          <Link
            href="/employee-review/overview"
            className="flex items-center gap-1.5 text-brand-text/60 hover:text-brand-text"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to editor
          </Link>
          <button
            onClick={() => window.print()}
            disabled={!sheets?.length}
            className="flex items-center gap-1.5 bg-brand-green text-brand-cream px-4 py-1.5 rounded hover:bg-brand-green-mid transition-colors ml-auto disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            {sheets?.length
              ? `Print ${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"}`
              : "Print"}
          </button>
        </div>
        {error ? (
          <p className="text-red-600">{error}</p>
        ) : !sheets ? (
          <p className="text-brand-text/50">Loading sheets…</p>
        ) : (
          <div className="bg-white border border-brand-cream-dark rounded-lg p-4 text-brand-text/70 space-y-1">
            <p>
              {sheets.length === 0
                ? `No ${year} sheets are finalized yet.`
                : `Finalized for ${year}: ${sheets
                    .map((s) => s.sheet.emp.name)
                    .join(", ")}.`}
            </p>
            {sheets.length > 1 && (
              <p>
                Each person starts on a new page.{" "}
                <span className="text-amber-700">
                  Print one-sided. Double-sided can put one person&apos;s pay on
                  the back of someone else&apos;s sheet.
                </span>
              </p>
            )}
            {missing.length > 0 && (
              <p>
                Not finalized, so not included:{" "}
                {missing.map((e, i) => (
                  <span key={e.id}>
                    {i > 0 && ", "}
                    <Link
                      href={`/employee-review/sheet/${e.id}/${year}`}
                      className="text-brand-green underline"
                    >
                      {e.name}
                    </Link>
                  </span>
                ))}
                .
              </p>
            )}
          </div>
        )}
      </div>

      <div className="hr-sheets">
        {sheets?.map((s) => (
          <Sheet key={s.id} sheet={s.sheet} />
        ))}
      </div>
      <SheetStyles />
    </div>
  );
}
