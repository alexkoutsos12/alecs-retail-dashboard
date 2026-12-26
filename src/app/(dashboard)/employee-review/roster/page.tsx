"use client";

import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  query,
  orderBy,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import {
  HR_ACTIVITIES,
  type HrEmployee,
  type HrActivity,
} from "@/lib/hr/types";
import { Plus, Pencil, Trash2, X } from "lucide-react";

const INPUT_CLASS =
  "w-full border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green";

const BLANK: Omit<HrEmployee, "id"> = {
  name: "",
  title: "",
  hireDate: "",
  fullTime: true,
  activities: ["selling"],
  salesNames: [],
  active: true,
};

export default function RosterPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit panel state
  const [editing, setEditing] = useState<HrEmployee | null>(null);
  const [draft, setDraft] = useState<Omit<HrEmployee, "id">>(BLANK);
  const [salesNamesText, setSalesNamesText] = useState("");
  const [saving, setSaving] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    document.title = "Roster · Employee Review";
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(
        query(collection(db, "hrEmployees"), orderBy("name"))
      );
      setEmployees(
        snap.docs.map((d) => ({ id: d.id, ...d.data() } as HrEmployee))
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load the roster."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (owner) load();
  }, [owner, load]);

  function openNew() {
    setEditing(null);
    setDraft(BLANK);
    setSalesNamesText("");
    setPanelOpen(true);
  }

  function openEdit(emp: HrEmployee) {
    setEditing(emp);
    const { id: _id, ...rest } = emp;
    void _id;
    setDraft({ ...BLANK, ...rest });
    setSalesNamesText((emp.salesNames ?? []).join(", "));
    setPanelOpen(true);
  }

  function closePanel() {
    setDraft(BLANK);
    setSalesNamesText("");
    setEditing(null);
    setPanelOpen(false);
  }

  function toggleActivity(a: HrActivity) {
    setDraft((d) => ({
      ...d,
      activities: d.activities.includes(a)
        ? d.activities.filter((x) => x !== a)
        : [...d.activities, a],
    }));
  }

  async function save() {
    if (!draft.name.trim()) {
      setError("Name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = editing?.id ?? doc(collection(db, "hrEmployees")).id;
      const salesNames = salesNamesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await setDoc(
        doc(db, "hrEmployees", id),
        {
          ...draft,
          name: draft.name.trim(),
          title: draft.title.trim(),
          salesNames,
          updatedAt: serverTimestamp(),
          ...(editing ? {} : { createdAt: serverTimestamp() }),
        },
        { merge: true }
      );
      closePanel();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(emp: HrEmployee) {
    if (
      !confirm(
        `Remove ${emp.name} from the roster? This does not delete any saved year-end records.`
      )
    )
      return;
    try {
      await deleteDoc(doc(db, "hrEmployees", emp.id));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove.");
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

  // ─── Render ──────────────────────────────────────────────────────────────
  const activityLabel = (a: HrActivity) =>
    HR_ACTIVITIES.find((x) => x.id === a)?.label ?? a;

  return (
    <div className="max-w-4xl">
      <div className="flex items-center justify-between mb-1">
        <h1 className="font-heading text-brand-green text-2xl font-bold">
          Roster
        </h1>
        <button
          onClick={openNew}
          className="flex items-center gap-1.5 bg-brand-green text-brand-cream font-body text-sm px-3 py-1.5 rounded hover:bg-brand-green-mid transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add employee
        </button>
      </div>
      <p className="text-brand-text/50 font-body text-sm mb-5">
        Who&apos;s on the team, what they do, and how their name appears in the
        Sales Journal.
      </p>

      {error && (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-3 mb-4 font-body text-sm text-red-600">
          {error}
        </div>
      )}

      {/* Edit panel */}
      {panelOpen && (
        <div className="bg-white border border-brand-cream-dark rounded-lg p-5 mb-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-heading font-bold text-brand-green">
              {editing ? `Edit ${editing.name}` : "New employee"}
            </h2>
            <button
              onClick={closePanel}
              className="text-brand-text/40 hover:text-brand-text"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Name">
              <input
                type="text"
                value={draft.name}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, name: e.target.value }))
                }
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="Job title">
              <input
                type="text"
                value={draft.title}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, title: e.target.value }))
                }
                placeholder="e.g. Senior Associate"
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="Hire date">
              <input
                type="date"
                value={draft.hireDate}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, hireDate: e.target.value }))
                }
                className={INPUT_CLASS}
              />
            </Field>
            <Field label="Sales Journal name(s)">
              <input
                type="text"
                value={salesNamesText}
                onChange={(e) => setSalesNamesText(e.target.value)}
                placeholder="Exact name(s), comma-separated"
                className={INPUT_CLASS}
              />
            </Field>
          </div>

          <div className="mt-4">
            <p className="font-body text-xs text-brand-text/50 mb-1.5">
              Activities
            </p>
            <div className="flex flex-wrap gap-3">
              {HR_ACTIVITIES.map((a) => (
                <label
                  key={a.id}
                  className="flex items-center gap-1.5 font-body text-sm"
                >
                  <input
                    type="checkbox"
                    checked={draft.activities.includes(a.id)}
                    onChange={() => toggleActivity(a.id)}
                    className="accent-brand-green"
                  />
                  {a.label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-5 mt-4">
            <label className="flex items-center gap-1.5 font-body text-sm">
              <input
                type="checkbox"
                checked={draft.fullTime}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, fullTime: e.target.checked }))
                }
                className="accent-brand-green"
              />
              Full-time
            </label>
            <label className="flex items-center gap-1.5 font-body text-sm">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, active: e.target.checked }))
                }
                className="accent-brand-green"
              />
              Active
            </label>
          </div>

          <div className="flex gap-2 mt-5">
            <button
              onClick={save}
              disabled={saving}
              className="bg-brand-green text-brand-cream font-body text-sm px-4 py-1.5 rounded hover:bg-brand-green-mid transition-colors disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              onClick={closePanel}
              className="font-body text-sm text-brand-text/50 hover:text-brand-text px-3 py-1.5"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <p className="text-brand-text/50 font-body text-sm">Loading roster…</p>
      ) : employees.length === 0 ? (
        <div className="bg-white border-l-[3px] border-brand-green rounded p-6 text-center">
          <p className="text-brand-text/50 font-body text-sm">
            No employees yet. Add your first above.
          </p>
        </div>
      ) : (
        <div className="bg-white border-l-[3px] border-brand-green rounded overflow-hidden overflow-x-auto">
          <table className="w-full text-sm font-body min-w-[640px]">
            <thead>
              <tr className="border-b border-brand-cream-dark text-left text-brand-text/50">
                <th className="px-3 py-2 font-normal">Name</th>
                <th className="px-3 py-2 font-normal">Title</th>
                <th className="px-3 py-2 font-normal">Activities</th>
                <th className="px-3 py-2 font-normal">FT</th>
                <th className="px-3 py-2 font-normal">Active</th>
                <th className="px-3 py-2 font-normal w-20" />
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr
                  key={emp.id}
                  className="border-b border-brand-cream last:border-0"
                >
                  <td className="px-3 py-2.5 font-medium">{emp.name}</td>
                  <td className="px-3 py-2.5 text-brand-text/70">
                    {emp.title || "—"}
                  </td>
                  <td className="px-3 py-2.5 text-brand-text/70">
                    {emp.activities.length
                      ? emp.activities.map(activityLabel).join(", ")
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5">{emp.fullTime ? "Yes" : "No"}</td>
                  <td className="px-3 py-2.5">
                    {emp.active ? (
                      <span className="text-brand-green">Active</span>
                    ) : (
                      <span className="text-brand-text/40">Inactive</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => openEdit(emp)}
                        className="text-brand-text/40 hover:text-brand-green"
                        aria-label={`Edit ${emp.name}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => remove(emp)}
                        className="text-brand-text/40 hover:text-red-600"
                        aria-label={`Remove ${emp.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
      <span className="font-body text-xs text-brand-text/50 mb-1 block">
        {label}
      </span>
      {children}
    </label>
  );
}
