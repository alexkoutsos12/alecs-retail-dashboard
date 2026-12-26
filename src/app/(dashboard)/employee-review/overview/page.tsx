"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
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
  serverTimestamp,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import {
  HR_GOAL_TYPES,
  type HrEmployee,
  type HrYearEnd,
  type HrComp,
  type HrRetirement,
  type HrSellingStat,
  type HrGoal,
  type HrHighlight,
  type HrGoalType,
} from "@/lib/hr/types";
import { Plus, Trash2, Check } from "lucide-react";

const INPUT =
  "w-full border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green";

const THIS_YEAR = new Date().getFullYear();
const YEARS = [THIS_YEAR, THIS_YEAR - 1, THIS_YEAR - 2];

interface Draft {
  comp: HrComp;
  retirement: HrRetirement;
  selling?: HrSellingStat; // read-only; from the Sales import
  stockRecognition: string;
  buyingCategories: string; // comma-separated in the form
  buyingRecognition: string;
  highlights: HrHighlight[];
  goals: HrGoal[];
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

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
function fmtDate(d?: string) {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  if (!y || !m || !day) return d;
  return `${MONTHS_SHORT[Number(m) - 1]} ${Number(day)}, ${y}`;
}

export default function OverviewPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [loadingEmps, setLoadingEmps] = useState(true);
  const [empId, setEmpId] = useState("");
  const [year, setYear] = useState(THIS_YEAR);

  const [draft, setDraft] = useState<Draft>(blankDraft());
  const [loadingRecord, setLoadingRecord] = useState(false);
  const [recordExists, setRecordExists] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedEmp = useMemo(
    () => employees.find((e) => e.id === empId) ?? null,
    [employees, empId]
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
        const emps = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as HrEmployee))
          .filter((e) => e.active);
        setEmployees(emps);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load roster.");
      } finally {
        setLoadingEmps(false);
      }
    })();
  }, [owner]);

  // Load the selected employee+year record
  const loadRecord = useCallback(async () => {
    if (!empId) return;
    setLoadingRecord(true);
    setError(null);
    setStatus(null);
    try {
      const ref = doc(db, "hrYearEnd", `${empId}_${year}`);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const d = snap.data() as HrYearEnd;
        setDraft({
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
          goals: d.goals ?? [],
          note: d.note ?? "",
        });
        setRecordExists(true);
      } else {
        setDraft(blankDraft());
        setRecordExists(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load record.");
    } finally {
      setLoadingRecord(false);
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
        goals: draft.goals,
        note: draft.note.trim(),
        updatedAt: serverTimestamp(),
      };
      // merge:true preserves `selling` (written by the Sales import, never here).
      await setDoc(doc(db, "hrYearEnd", `${empId}_${year}`), payload, {
        merge: true,
      });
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

  // Highlights auto-suggested from the imported sales data — the owner chooses
  // which to add, and can edit them afterward like any highlight.
  const suggestions: HrHighlight[] = [];
  if (draft.selling?.biggestSale) {
    suggestions.push({
      cap: "Biggest single sale",
      value: money(draft.selling.biggestSale),
      detail: fmtDate(draft.selling.biggestSaleDate),
    });
  }
  if (draft.selling?.standoutMonth) {
    suggestions.push({
      cap: "Standout month",
      value: draft.selling.standoutMonth,
      detail: draft.selling.standoutMonthUnits
        ? `${draft.selling.standoutMonthUnits.toLocaleString()} pairs — your strongest month`
        : "",
    });
  }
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
    setDraft((d) => ({
      ...d,
      goals: [...d.goals, { type: "grow", title: "", detail: "" }],
    }));
  }
  function setGoal(i: number, patch: Partial<HrGoal>) {
    setDraft((d) => ({
      ...d,
      goals: d.goals.map((g, j) => (j === i ? { ...g, ...patch } : g)),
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
            onChange={(e) => setEmpId(e.target.value)}
            className={INPUT}
            disabled={loadingEmps}
          >
            <option value="">
              {loadingEmps ? "Loading…" : "Select an employee…"}
            </option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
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
        {empId && (
          <span className="font-body text-xs text-brand-text/50 pb-2">
            {recordExists ? "Editing saved record" : "New record"}
          </span>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-3 mb-4 font-body text-sm text-red-600">
          {error}
        </div>
      )}

      {!empId ? (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center">
          <p className="text-brand-text/50 font-body text-sm">
            {employees.length === 0 && !loadingEmps
              ? "No active employees yet — add them on the Roster."
              : "Select an employee above to begin."}
          </p>
        </div>
      ) : loadingRecord ? (
        <p className="text-brand-text/50 font-body text-sm">Loading record…</p>
      ) : (
        <div className="space-y-5">
          {/* COMPENSATION */}
          <Section title="Total compensation">
            <div className="grid grid-cols-2 gap-4">
              <MoneyField
                label="Wages"
                value={draft.comp.wages}
                onChange={(v) => setComp("wages", v)}
              />
              <MoneyField
                label="Health insurance (employer-paid)"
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
                  label="Units sold"
                  value={draft.selling.unitsSold?.toLocaleString() ?? "—"}
                />
                <ReadStat
                  label="Cashiering tickets"
                  value={
                    draft.selling.cashieringTickets?.toLocaleString() ?? "—"
                  }
                />
                <ReadStat
                  label="Outlet items"
                  value={draft.selling.outletItems?.toLocaleString() ?? "—"}
                />
                <ReadStat
                  label="Returns"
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
            title="Looking ahead — goals"
            action={<AddButton label="Add goal" onClick={addGoal} />}
          >
            {draft.goals.length === 0 ? (
              <div className="font-body text-sm text-brand-text/50">
                <p className="mb-2">
                  Pick a goal type, then write the specifics. The type sets the
                  tone — so a capacity player gets &ldquo;Sustain,&rdquo; not
                  &ldquo;sell more&rdquo;:
                </p>
                <ul className="space-y-1">
                  {HR_GOAL_TYPES.map((t) => (
                    <li key={t.id}>
                      <span className="font-semibold text-brand-text/70">
                        {t.label}
                      </span>{" "}
                      — {t.desc}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="space-y-3">
                {draft.goals.map((g, i) => (
                  <div
                    key={i}
                    className="border border-brand-cream-dark rounded-lg p-3"
                  >
                    <div className="grid grid-cols-[140px_1fr] gap-3">
                      <Field label="Type">
                        <select
                          value={g.type}
                          onChange={(e) =>
                            setGoal(i, {
                              type: e.target.value as HrGoalType,
                            })
                          }
                          className={INPUT}
                        >
                          {HR_GOAL_TYPES.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Goal">
                        <input
                          type="text"
                          value={g.title}
                          onChange={(e) =>
                            setGoal(i, { title: e.target.value })
                          }
                          placeholder="e.g. 3,400 units sold"
                          className={INPUT}
                        />
                      </Field>
                    </div>
                    <p className="font-body text-xs text-brand-text/50 mt-1.5">
                      {HR_GOAL_TYPES.find((t) => t.id === g.type)?.desc}
                    </p>
                    <div className="flex items-end gap-3 mt-3">
                      <div className="flex-1">
                        <Field label="Detail">
                          <input
                            type="text"
                            value={g.detail}
                            onChange={(e) =>
                              setGoal(i, { detail: e.target.value })
                            }
                            className={INPUT}
                          />
                        </Field>
                      </div>
                      <button
                        onClick={() => removeGoal(i)}
                        className="text-brand-text/40 hover:text-red-600 mb-1.5"
                        aria-label="Remove goal"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          {/* NOTE */}
          <Section title="A note from the owner">
            <TextArea
              label=""
              placeholder="Two or three sentences, owner to employee."
              rows={4}
              value={draft.note}
              onChange={(v) => setDraft((d) => ({ ...d, note: v }))}
            />
          </Section>

          {/* Save bar */}
          <div className="sticky bottom-0 bg-brand-cream pt-3 pb-1 flex items-center gap-3">
            <button
              onClick={save}
              disabled={saving}
              className="bg-brand-green text-brand-cream font-body text-sm px-5 py-2 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save record"}
            </button>
            {status && (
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
        </div>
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
