"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  collection,
  getDocs,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { db } from "@/lib/firebase";
import { isHrOwner } from "@/lib/hr/access";
import {
  changeLabel,
  comparisonYears,
  defaultReviewYear,
  reviewYears,
} from "@/lib/hr/history";
import type { MetricView, Rating } from "@/lib/hr/sheet";
import { buildTeam, middleOf, type TeamRow } from "@/lib/hr/team";
import type { HrEmployee, HrYearEnd } from "@/lib/hr/types";

type SortKey =
  | "name"
  | "overall"
  | "pairs"
  | "outlet"
  | "cashiering"
  | "returns";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "overall", label: "Overall" },
  { key: "pairs", label: "Pairs sold" },
  { key: "outlet", label: "Outlet pairs" },
  { key: "cashiering", label: "Cashiering tickets" },
  { key: "returns", label: "Returns & exchanges" },
];

/** What to sort by; null always goes last. */
function sortValue({ sheet }: TeamRow, key: SortKey): number | string | null {
  switch (key) {
    case "name":
      return sheet.emp.name;
    case "overall":
      return sheet.overall?.dotPct ?? null;
    case "pairs":
      return sheet.units.value;
    case "outlet":
      return sheet.outlet?.value ?? null;
    case "cashiering":
      return sheet.cashiering.value;
    case "returns":
      return sheet.record?.selling?.returnsPct ?? null;
  }
}

function sortRows(rows: TeamRow[], key: SortKey, down: boolean) {
  return [...rows].sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    if (x === null || y === null) {
      // Unrated people stay together at the bottom, best sellers first.
      if (x === y) return (b.sheet.units.value ?? 0) - (a.sheet.units.value ?? 0);
      return x === null ? 1 : -1;
    }
    const order =
      typeof x === "string" ? x.localeCompare(String(y)) : x - Number(y);
    return down ? -order : order;
  });
}

export default function TeamPage() {
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [year, setYear] = useState(defaultReviewYear);
  const [team, setTeam] = useState<{ year: number; rows: TeamRow[] } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({
    key: "overall",
    down: true,
  });

  useEffect(() => {
    document.title = "Team · Employee Review";
  }, []);

  useEffect(() => {
    if (!owner) return;
    let current = true;
    Promise.all([
      getDocs(query(collection(db, "hrEmployees"), orderBy("name"))),
      getDocs(
        query(
          collection(db, "hrYearEnd"),
          where("year", "in", comparisonYears(year))
        )
      ),
    ])
      .then(([roster, records]) => {
        if (!current) return;
        setError(null);
        setTeam({
          year,
          rows: buildTeam(
            year,
            roster.docs.map((d) => ({ id: d.id, ...d.data() } as HrEmployee)),
            records.docs.map((d) => d.data() as HrYearEnd)
          ),
        });
      })
      .catch((err) => {
        if (!current) return;
        setError(err instanceof Error ? err.message : "Failed to load the team.");
      });
    return () => {
      current = false;
    };
  }, [owner, year]);

  const rows = useMemo(
    () =>
      team?.year === year ? sortRows(team.rows, sort.key, sort.down) : null,
    [team, year, sort]
  );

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

  const middle = rows && {
    pairs: middleOf(rows, (s) => s.units),
    outlet: middleOf(rows, (s) => s.outlet),
    cashiering: middleOf(rows, (s) => s.cashiering),
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 className="font-heading text-brand-green text-2xl font-bold mb-1">
            Team
          </h1>
          <p className="text-brand-text/50 font-body text-sm">
            Everyone side by side. Click a heading to sort, or a name to open
            their sheet.
          </p>
        </div>
        <label className="block">
          <span className="font-body text-xs text-brand-text/50 mb-1 block">
            Year
          </span>
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="border border-brand-cream-dark rounded px-2.5 py-1.5 text-sm bg-white text-brand-text focus:outline-none focus:border-brand-green"
          >
            {reviewYears().map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? (
        <div className="bg-red-50 border-l-[3px] border-red-500 rounded p-3 font-body text-sm text-red-600">
          {error}
        </div>
      ) : !rows || !middle ? (
        <p className="text-brand-text/50 font-body text-sm">Loading team…</p>
      ) : rows.length === 0 ? (
        <p className="text-brand-text/50 font-body text-sm">
          Nobody was on the team at the end of {year}.
        </p>
      ) : (
        <div className="bg-white border-l-[3px] border-brand-green rounded overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm font-body">
            <thead>
              <tr className="border-b border-brand-cream-dark text-left">
                {COLUMNS.map((c) => {
                  const active = sort.key === c.key;
                  return (
                    <th
                      key={c.key}
                      aria-sort={
                        active
                          ? sort.down
                            ? "descending"
                            : "ascending"
                          : undefined
                      }
                      className="px-4 py-2.5 font-normal"
                    >
                      <button
                        onClick={() =>
                          setSort({
                            key: c.key,
                            down: active ? !sort.down : c.key !== "name",
                          })
                        }
                        className={`inline-flex items-center gap-1 hover:text-brand-green ${
                          active ? "text-brand-green" : "text-brand-text/50"
                        }`}
                      >
                        {c.label}
                        {active &&
                          (sort.down ? (
                            <ArrowDown className="w-3 h-3" />
                          ) : (
                            <ArrowUp className="w-3 h-3" />
                          ))}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id, sheet, finalized }) => (
                <tr
                  key={id}
                  className="border-b border-brand-cream align-top hover:bg-brand-cream/40"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/employee-review/sheet/${id}/${year}`}
                      className="font-medium text-brand-text hover:text-brand-green hover:underline"
                    >
                      {sheet.emp.name}
                    </Link>
                    {finalized && (
                      <span className="flex items-center gap-1 text-xs text-brand-text/50 mt-0.5">
                        <Lock className="w-3 h-3" />
                        Finalized
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {sheet.overall ? (
                      <Rated rating={sheet.overall} />
                    ) : (
                      <span className="text-brand-text/50">
                        {sheet.units.firstYear ? "First year" : "Not rated"}
                      </span>
                    )}
                  </td>
                  <Metric m={sheet.units} />
                  <Metric m={sheet.outlet} />
                  <Metric m={sheet.cashiering} />
                  <td className="px-4 py-3 tabular-nums">
                    {sheet.record?.selling?.returnsPct != null
                      ? `${sheet.record.selling.returnsPct.toFixed(1)}%`
                      : "—"}
                  </td>
                </tr>
              ))}
              <tr className="bg-brand-cream/60 text-brand-text/70">
                <td className="px-4 py-3" colSpan={2}>
                  Middle of the team
                </td>
                {[middle.pairs, middle.outlet, middle.cashiering].map((v, i) => (
                  <td key={i} className="px-4 py-3 tabular-nums">
                    {v > 0 ? Math.round(v).toLocaleString() : "—"}
                  </td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** One number with its change from last year and its rating. */
function Metric({ m }: { m?: MetricView }) {
  const pct = m?.years.at(-1)?.pct;
  return (
    <td className="px-4 py-3">
      <div className="flex items-baseline gap-2">
        <span className="font-medium tabular-nums">
          {m?.value?.toLocaleString() ?? "—"}
        </span>
        {pct !== undefined && (
          <span
            className={`text-xs tabular-nums ${
              pct > 0 ? "text-brand-green" : "text-brand-text/50"
            }`}
          >
            {changeLabel(pct)}
          </span>
        )}
      </div>
      {m?.tier && m.dotPct !== null && (
        <Rated rating={{ tier: m.tier, dotPct: m.dotPct }} small />
      )}
    </td>
  );
}

function Rated({ rating, small }: { rating: Rating; small?: boolean }) {
  const top = rating.tier === "Top";
  return (
    <div className={small ? "mt-1.5 w-28" : "w-36"}>
      <span
        className={`${small ? "text-xs" : "font-semibold"} ${
          top ? "text-[#2f7d4f]" : "text-[#80632f]"
        }`}
      >
        {rating.tier}
      </span>
      <div
        className="relative h-1.5 rounded-full mt-1"
        style={{ background: "linear-gradient(90deg,#e7e1d1,#d7e3d8)" }}
      >
        {[25, 50, 75].map((x) => (
          <span
            key={x}
            className="absolute top-0 h-full w-px bg-white"
            style={{ left: `${x}%` }}
          />
        ))}
        <span
          className="absolute top-1/2 w-2.5 h-2.5 rounded-full bg-brand-green border-2 border-white -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${Math.max(3, Math.min(97, rating.dotPct))}%` }}
        />
      </div>
    </div>
  );
}
