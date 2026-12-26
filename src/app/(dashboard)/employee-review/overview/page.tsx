"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  getDoc,
  query,
  orderBy,
  where,
  doc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import { suggestedHighlights } from "@/lib/hr/journal";
import {
  changeLabel,
  comparisonNotes,
  comparisonYears,
  defaultReviewYear,
  onTeam,
  reviewYears,
  yearValues,
  type YearRecords,
} from "@/lib/hr/history";
import { LEAVE_MESSAGE, useUnsavedWarning } from "@/lib/hr/useUnsavedWarning";
import {
  readGoals,
  type HrEmployee,
  type HrYearEnd,
  type HrComp,
  type HrRetirement,
  type HrSellingStat,
  type HrHighlight,
} from "@/lib/hr/types";
import { Plus, Trash2, Check, Lock } from "lucide-react";

const INPUT =
  "w-full border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green";

interface Draft {
  comp: HrComp;
  retirement: HrRetirement;
  selling?: HrSellingStat; // read-only; from the Sales import
  stockRecognition: string;
  buyingCategories: string; // comma-separated in the form
  buyingRecognition: string;
  highlights: HrHighlight[];
  goals: string[];
  note: string;
}

function blankDraft(): Draft {
  return {
    comp: {
      wages: 0,
      healthEmployer: 0,
      retirement: 0,
      profitSharing: 0,
      ptoPayout: 0,
    },
    retirement: { balance: 0, employerToDate: 0 },
    stockRecognition: "",
    buyingCategories: "",
    buyingRecognition: "",
    highlights: [],
    goals: [],
    note: "",
  };
}

function money(n: number) {
  return `$${(n || 0).toLocaleString("en-US")}`;
}

export default function OverviewPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [loadingEmps, setLoadingEmps] = useState(true);
  const [empId, setEmpId] = useState("");
  const [year, setYear] = useState(defaultReviewYear);

  const [draft, setDraft] = useState<Draft>(blankDraft());
  const [loadingRecord, setLoadingRecord] = useState(false);
  const [recordExists, setRecordExists] = useState(false);
  const [history, setHistory] = useState<YearRecords>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Who has a finalized sheet for the year, so people who left stay listed.
  const [finals, setFinals] = useState<{ year: number; ids: Set<string> }>({
    year: 0,
    ids: new Set(),
  });

  // The draft as last loaded or saved, to tell when there are unsaved changes.
  const [savedDraft, setSavedDraft] = useState(() =>
    JSON.stringify(blankDraft())
  );
  const finalized = !!history[year]?.final;
  const dirty =
    !!empId &&
    !loadingRecord &&
    !finalized &&
    JSON.stringify(draft) !== savedDraft;
  useUnsavedWarning(dirty);
  const okToLeave = () => !dirty || confirm(LEAVE_MESSAGE);
  const latestLoad = useRef(0);

  const people = useMemo(
    () =>
      employees.filter(
        (e) =>
          onTeam(e, year) || (finals.year === year && finals.ids.has(e.id))
      ),
    [employees, year, finals]
  );
  const selectedEmp = useMemo(
    () => people.find((e) => e.id === empId) ?? null,
    [people, empId]
  );
  const doesBuying = selectedEmp?.activities.includes("buying") ?? false;

  useEffect(() => {
    document.title = "Employee Review";
  }, []);

  // Load roster
  useEffect(() => {
    if (!owner) return;
    (async () => {
      setLoadingEmps(true);
      try {
        const snap = await getDocs(
          query(collection(db, "hrEmployees"), orderBy("name"))
        );
        setEmployees(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as HrEmployee))
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load roster.");
      } finally {
        setLoadingEmps(false);
      }
    })();
  }, [owner]);

  useEffect(() => {
    if (!owner) return;
    let current = true;
    getDocs(query(collection(db, "hrYearEnd"), where("year", "==", year)))
      .then((snap) => {
        if (!current) return;
        const records = snap.docs.map((d) => d.data() as HrYearEnd);
        setFinals({
          year,
          ids: new Set(
            records.filter((rec) => rec.final).map((rec) => rec.employeeId)
          ),
        });
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load records.")
      );
    return () => {
      current = false;
    };
  }, [owner, year]);

  // Load the selected employee+year record
  const loadRecord = useCallback(async () => {
    if (!empId) return;
    const thisLoad = ++latestLoad.current;
    setLoadingRecord(true);
    setError(null);
    setStatus(null);
    try {
      const years = comparisonYears(year);
      const snaps = await Promise.all(
        years.map((y) => getDoc(doc(db, "hrYearEnd", `${empId}_${y}`)))
      );
      // A newer selection was made while this one was loading.
      if (thisLoad !== latestLoad.current) return;
      setHistory(
        Object.fromEntries(
          years.map((y, i) => [y, snaps[i].data() as HrYearEnd | undefined])
        )
      );
      const snap = snaps[years.indexOf(year)];
      if (snap.exists()) {
        const d = snap.data() as HrYearEnd;
        const loaded: Draft = {
          comp: {
            wages: d.comp?.wages ?? 0,
            healthEmployer: d.comp?.healthEmployer ?? 0,
            retirement: d.comp?.retirement ?? 0,
            profitSharing: d.comp?.profitSharing ?? 0,
            ptoPayout: d.comp?.ptoPayout ?? 0,
          },
          retirement: {
            balance: d.retirement?.balance ?? 0,
            employerToDate: d.retirement?.employerToDate ?? 0,
          },
          selling: d.selling,
          stockRecognition: d.stockRecognition ?? "",
          buyingCategories: (d.buyingCategories ?? []).join(", "),
          buyingRecognition: d.buyingRecognition ?? "",
          highlights: d.highlights ?? [],
          goals: readGoals(d.goals),
          note: d.note ?? "",
        };
        setDraft(loaded);
        setSavedDraft(JSON.stringify(loaded));
        setRecordExists(true);
      } else {
        setDraft(blankDraft());
        setSavedDraft(JSON.stringify(blankDraft()));
        setRecordExists(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load record.");
    } finally {
      if (thisLoad === latestLoad.current) setLoadingRecord(false);
    }
  }, [empId, year]);

  useEffect(() => {
    if (empId) loadRecord();
  }, [empId, year, loadRecord]);

  async function save() {
    if (!empId) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const payload: Partial<HrYearEnd> = {
        employeeId: empId,
        year,
        comp: draft.comp,
        retirement: draft.retirement,
        stockRecognition: draft.stockRecognition.trim(),
        buyingCategories: draft.buyingCategories
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        buyingRecognition: draft.buyingRecognition.trim(),
        highlights: draft.highlights,
        goals: readGoals(draft.goals.map((g) => g.trim())),
        note: draft.note.trim(),
        updatedAt: serverTimestamp(),
      };
      // merge:true preserves `selling` (written by the Sales import, never here).
      const ref = doc(db, "hrYearEnd", `${empId}_${year}`);
      if ((await getDoc(ref)).data()?.final) {
        throw new Error("This sheet was finalized, so nothing was saved.");
      }
      await setDoc(ref, payload, { merge: true });
      setSavedDraft(JSON.stringify(draft));
      setRecordExists(true);
      setStatus("Saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  // ─── Field helpers ───────────────────────────────────────────────────────
  const compTotal =
    (draft.comp.wages || 0) +
    (draft.comp.healthEmployer || 0) +
    (draft.comp.retirement || 0) +
    (draft.comp.profitSharing || 0) +
    (draft.comp.ptoPayout || 0);

  // Always show one box to write in.
  const goals = draft.goals.length > 0 ? draft.goals : [""];

  // Highlights auto-suggested from the imported sales data — the owner chooses
  // which to add, and can edit them afterward like any highlight.
  const suggestions = suggestedHighlights(draft.selling);
  const existingHl = new Set(draft.highlights.map((h) => `${h.cap}|${h.value}`));
  const openSuggestions = suggestions.filter(
    (s) => !existingHl.has(`${s.cap}|${s.value}`)
  );

  function setComp(k: keyof HrComp, v: number) {
    setDraft((d) => ({ ...d, comp: { ...d.comp, [k]: v } }));
  }
  function setRet(k: keyof HrRetirement, v: number) {
    setDraft((d) => ({ ...d, retirement: { ...d.retirement, [k]: v } }));
  }

  // Highlights
  function addHighlight() {
    setDraft((d) => ({
      ...d,
      highlights: [...d.highlights, { cap: "", value: "", detail: "" }],
    }));
  }
  function addSuggested(h: HrHighlight) {
    setDraft((d) => ({ ...d, highlights: [...d.highlights, h] }));
  }
  function setHighlight(i: number, patch: Partial<HrHighlight>) {
    setDraft((d) => ({
      ...d,
      highlights: d.highlights.map((h, j) => (j === i ? { ...h, ...patch } : h)),
    }));
  }
  function removeHighlight(i: number) {
    setDraft((d) => ({
      ...d,
      highlights: d.highlights.filter((_, j) => j !== i),
    }));
  }

  // Goals
  function addGoal() {
    setDraft((d) => ({ ...d, goals: [...goals, ""] }));
  }
  function setGoal(i: number, text: string) {
    setDraft((d) => ({
      ...d,
      goals: goals.map((g, j) => (j === i ? text : g)),
    }));
  }
  function removeGoal(i: number) {
    setDraft((d) => ({ ...d, goals: d.goals.filter((_, j) => j !== i) }));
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

  return (
    <div className="max-w-3xl">
      <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
        Employee Review
      </h1>
      <p className="text-brand-text/50 font-body text-sm mb-5">
        Pick an employee and year, fill in their year-end record, and save.
      </p>

      {/* Selectors */}
      <div className="bg-white border border-brand-cream-dark rounded-lg p-4 mb-5 flex flex-wrap gap-4 items-end">
        <label className="block">
          <span className="font-body text-xs text-brand-text/50 mb-1 block">
            Employee
          </span>
          <select
            value={empId}
            onChange={(e) => okToLeave() && setEmpId(e.target.value)}
            className={INPUT}
            disabled={loadingEmps}
          >
            <option value="">
              {loadingEmps ? "Loading…" : "Select an employee…"}
            </option>
            {people.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {finals.year === year && finals.ids.has(e.id) && " (finalized)"}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="font-body text-xs text-brand-text/50 mb-1 block">
            Year
          </span>
          <select
            value={year}
            onChange={(e) => okToLeave() && setYear(Number(e.target.value))}
            className={INPUT}
          >
            {reviewYears().map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {selectedEmp && (
          <span className="font-body text-xs text-brand-text/50 pb-2">
            {finalized
              ? "Finalized"
              : recordExists
                ? "Editing saved record"
                : "New record"}
          </span>
        )}
        <Link
          href={`/employee-review/print/${year}`}
          className="ml-auto pb-2 font-body text-sm text-brand-green underline"
        >
          Print all {year} sheets
        </Link>
      </div>

      {error && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-3 mb-4 font-body text-sm text-red-600">
          {error}
        </div>
      )}

      {!selectedEmp ? (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center">
          <p className="text-brand-text/50 font-body text-sm">
            {employees.length === 0 && !loadingEmps
              ? "No employees yet. Add them on the Roster."
              : empId && !loadingEmps
                ? `${employees.find((e) => e.id === empId)?.name ?? "This person"} isn't on the ${year} list. Pick someone else, or another year.`
                : "Select an employee above to begin."}
          </p>
        </div>
      ) : loadingRecord ? (
        <p className="text-brand-text/50 font-body text-sm">Loading record…</p>
      ) : (
        <fieldset disabled={finalized} className="space-y-5 min-w-0">
          {finalized && (
            <div className="bg-white border-l-[3px] border-brand-green rounded p-4 font-body text-sm text-brand-text/70 flex flex-wrap items-center gap-2">
              <Lock className="w-4 h-4 text-brand-green" />
              This sheet is finalized, so it can&apos;t be edited.
              <Link
                href={`/employee-review/sheet/${empId}/${year}`}
                className="text-brand-green underline"
              >
                Open the sheet
              </Link>
            </div>
          )}

          {/* COMPENSATION */}
          <Section title="Total compensation">
            <div className="grid grid-cols-2 gap-4">
              <MoneyField
                label="Gross wages"
                value={draft.comp.wages}
                onChange={(v) => setComp("wages", v)}
              />
              <MoneyField
                label="Health insurance coverage / stipend (employer-paid)"
                value={draft.comp.healthEmployer}
                onChange={(v) => setComp("healthEmployer", v)}
              />
              <MoneyField
                label="401(k) contribution"
                value={draft.comp.retirement}
                onChange={(v) => setComp("retirement", v)}
              />
              <MoneyField
                label="Profit sharing"
                value={draft.comp.profitSharing}
                onChange={(v) => setComp("profitSharing", v)}
              />
              <MoneyField
                label="Unused PTO paid out (optional)"
                value={draft.comp.ptoPayout ?? 0}
                onChange={(v) => setComp("ptoPayout", v)}
              />
            </div>
            <p className="font-body text-sm text-brand-text/60 mt-3">
              Total compensation:{" "}
              <span className="font-bold text-brand-green">
                {money(compTotal)}
              </span>
            </p>
          </Section>

          {/* RETIREMENT */}
          <Section title="Retirement savings">
            <div className="grid grid-cols-2 gap-4">
              <MoneyField
                label="401(k) balance (year-end snapshot)"
                value={draft.retirement.balance}
                onChange={(v) => setRet("balance", v)}
              />
              <MoneyField
                label="Contributed by Alec's Shoes, to date"
                value={draft.retirement.employerToDate}
                onChange={(v) => setRet("employerToDate", v)}
              />
            </div>
          </Section>

          {/* SELLING (read-only, from import) */}
          <Section title="Selling">
            {draft.selling ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-body text-sm">
                <ReadStat
                  label="Pairs sold"
                  value={draft.selling.unitsSold?.toLocaleString() ?? "—"}
                />
                <ReadStat
                  label="Cashiering tickets"
                  value={
                    draft.selling.cashieringTickets?.toLocaleString() ?? "—"
                  }
                />
                <ReadStat
                  label="Outlet pairs (included in pairs sold)"
                  value={draft.selling.outletItems?.toLocaleString() ?? "—"}
                />
                <ReadStat
                  label="Returns & exchanges"
                  value={
                    draft.selling.returnsPct != null
                      ? `${draft.selling.returnsPct.toFixed(1)}%`
                      : "—"
                  }
                />
              </div>
            ) : (
              <p className="font-body text-sm text-brand-text/50">
                No selling data yet — this fills in automatically when you import
                the Sales Journal for {year}.
              </p>
            )}
            {selectedEmp && draft.selling && (
              <YearComparison emp={selectedEmp} year={year} records={history} />
            )}
          </Section>

          {/* STOCK */}
          <Section title="Stock">
            <TextArea
              label="Recognition"
              placeholder="What they contribute on stock — receiving, discount resets, keeping the back tight…"
              value={draft.stockRecognition}
              onChange={(v) =>
                setDraft((d) => ({ ...d, stockRecognition: v }))
              }
            />
          </Section>

          {/* BUYING — only if they buy */}
          {doesBuying && (
            <Section title="Buying">
              <Field label="Categories owned">
                <input
                  type="text"
                  value={draft.buyingCategories}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      buyingCategories: e.target.value,
                    }))
                  }
                  placeholder="e.g. Women's Hoka, Men's Hoka"
                  className={INPUT}
                />
              </Field>
              <div className="mt-4">
                <TextArea
                  label="Recognition"
                  placeholder="How their buy performed — the right shoes, in stock when customers come looking…"
                  value={draft.buyingRecognition}
                  onChange={(v) =>
                    setDraft((d) => ({ ...d, buyingRecognition: v }))
                  }
                />
              </div>
            </Section>
          )}

          {/* HIGHLIGHTS */}
          <Section
            title="Highlights"
            action={
              <AddButton label="Add highlight" onClick={addHighlight} />
            }
          >
            {openSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className="font-body text-xs text-brand-text/40">
                  Suggested from sales:
                </span>
                {openSuggestions.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => addSuggested(s)}
                    className="font-body text-xs border border-brand-cream-dark rounded-full px-3 py-1 bg-white hover:bg-brand-cream transition-colors"
                  >
                    + {s.cap}: {s.value}
                  </button>
                ))}
              </div>
            )}
            {draft.highlights.length === 0 ? (
              <p className="font-body text-sm text-brand-text/40">
                None yet. Add the suggested ones above, or write your own — like
                a &ldquo;beyond the numbers&rdquo; card for what the stats miss.
              </p>
            ) : (
              <div className="space-y-3">
                {draft.highlights.map((h, i) => (
                  <div
                    key={i}
                    className="border border-brand-cream-dark rounded-lg p-3"
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Label">
                        <input
                          type="text"
                          value={h.cap}
                          onChange={(e) =>
                            setHighlight(i, { cap: e.target.value })
                          }
                          placeholder="e.g. Biggest single sale"
                          className={INPUT}
                        />
                      </Field>
                      <Field label="Value">
                        <input
                          type="text"
                          value={h.value}
                          onChange={(e) =>
                            setHighlight(i, { value: e.target.value })
                          }
                          placeholder="e.g. $890 / November / Our go-to"
                          className={INPUT}
                        />
                      </Field>
                    </div>
                    <div className="mt-3">
                      <Field label="Detail">
                        <input
                          type="text"
                          value={h.detail}
                          onChange={(e) =>
                            setHighlight(i, { detail: e.target.value })
                          }
                          className={INPUT}
                        />
                      </Field>
                    </div>
                    <div className="flex items-center justify-between mt-3">
                      <label className="flex items-center gap-1.5 font-body text-sm text-brand-text/70">
                        <input
                          type="checkbox"
                          checked={!!h.written}
                          onChange={(e) =>
                            setHighlight(i, { written: e.target.checked })
                          }
                          className="accent-brand-green"
                        />
                        Written (“beyond the numbers”)
                      </label>
                      <button
                        onClick={() => removeHighlight(i)}
                        className="text-brand-text/40 hover:text-red-600"
                        aria-label="Remove highlight"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* GOALS */}
          <Section
            title={`Looking ahead to ${year + 1}`}
            action={<AddButton label="Add another" onClick={addGoal} />}
          >
            <div className="space-y-3">
              {goals.map((g, i) => (
                <div key={i} className="flex items-start gap-3">
                  <textarea
                    value={g}
                    onChange={(e) => setGoal(i, e.target.value)}
                    rows={2}
                    placeholder="What you want from them next year"
                    aria-label={`Goal ${i + 1}`}
                    className={`${INPUT} resize-y`}
                  />
                  <button
                    onClick={() => removeGoal(i)}
                    className="text-brand-text/40 hover:text-red-600 mt-2"
                    aria-label={`Remove goal ${i + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </Section>

          {/* NOTE */}
          <Section title="A note from John and Alex">
            <TextArea
              label=""
              placeholder="Two or three sentences. The sheet signs it from John and Alex."
              rows={4}
              value={draft.note}
              onChange={(v) => setDraft((d) => ({ ...d, note: v }))}
            />
          </Section>

          {/* Save bar */}
          {!finalized && (
            <div className="sticky bottom-0 bg-brand-cream pt-3 pb-1 flex items-center gap-3">
              <button
                onClick={save}
                disabled={saving}
                className="bg-brand-green text-brand-cream font-body text-sm px-5 py-2 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save record"}
              </button>
              {dirty ? (
                <span className="font-body text-sm text-amber-700">
                  Unsaved changes
                </span>
              ) : status && (
                <span className="flex items-center gap-1 font-body text-sm text-brand-green">
                  <Check className="w-4 h-4" />
                  {status}
                </span>
              )}
              <Link
                href={`/employee-review/sheet/${empId}/${year}`}
                className="ml-auto flex items-center gap-1.5 font-body text-sm border border-brand-cream-dark rounded px-4 py-2 bg-white hover:bg-brand-cream transition-colors"
              >
                Preview sheet →
              </Link>
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

// ─── Small components ────────────────────────────────────────────────────────

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white border border-brand-cream-dark rounded-lg p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-heading font-bold text-brand-green text-sm uppercase tracking-wide">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      {label && (
        <span className="font-body text-xs text-brand-text/50 mb-1 block">
          {label}
        </span>
      )}
      {children}
    </label>
  );
}

function MoneyField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <Field label={label}>
      <div className="relative">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-brand-text/40 text-sm">
          $
        </span>
        <input
          type="number"
          min={0}
          step={100}
          value={value === 0 ? "" : value}
          onChange={(e) => onChange(Number(e.target.value) || 0)}
          placeholder="0"
          className={`${INPUT} pl-6`}
        />
      </div>
    </Field>
  );
}

function TextArea({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  return (
    <Field label={label}>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={rows}
        className={`${INPUT} resize-y`}
      />
    </Field>
  );
}

/** Their own last three years, with the reason for any gap. */
function YearComparison({
  emp,
  year,
  records,
}: {
  emp: HrEmployee;
  year: number;
  records: YearRecords;
}) {
  const rows = [
    { label: "Pairs sold", values: yearValues(emp, year, records, "unitsSold") },
    {
      label: "Outlet pairs",
      values: yearValues(emp, year, records, "outletItems"),
    },
    {
      label: "Cashiering tickets",
      values: yearValues(emp, year, records, "cashieringTickets"),
    },
  ];
  const years = comparisonYears(year);
  const notes = comparisonNotes(emp, year, records);
  return (
    <div className="mt-5 pt-4 border-t border-brand-cream-dark font-body text-sm">
      <table className="w-full max-w-md">
        <thead>
          <tr className="text-xs text-brand-text/50">
            <th className="text-left font-normal pb-1">Year by year</th>
            {years.map((y) => (
              <th key={y} className="text-right font-normal pb-1">
                {y}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="py-1 align-top">{row.label}</td>
              {years.map((y) => {
                const v = row.values.find((x) => x.year === y);
                return (
                  <td key={y} className="py-1 text-right align-top tabular-nums">
                    {v?.value.toLocaleString() ?? "—"}
                    {v?.pct !== undefined && (
                      <span
                        className={`block text-xs ${
                          v.pct > 0 ? "text-brand-green" : "text-brand-text/50"
                        }`}
                      >
                        {changeLabel(v.pct)}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {notes.map((n) => (
        <p key={n} className="text-xs text-brand-text/60 mt-2">
          {n}
        </p>
      ))}
    </div>
  );
}

function ReadStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-heading text-brand-green text-xl font-bold leading-none">
        {value}
      </p>
      <p className="font-body text-brand-text/50 text-xs mt-1">{label}</p>
    </div>
  );
}

function AddButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1 font-body text-xs text-brand-green hover:text-brand-green-mid transition-colors"
    >
      <Plus className="w-3.5 h-3.5" />
      {label}
    </button>
  );
}
