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
} from "firebase/firestore";
import { isHrOwner } from "@/lib/hr/access";
import type { HrEmployee, HrYearEnd, HrGoalType } from "@/lib/hr/types";
import { HR_GOAL_TYPES } from "@/lib/hr/types";
import { Printer, ArrowLeft } from "lucide-react";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const money = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;
const isFull = (emp: HrEmployee, y: number) =>
  !emp.hireDate || emp.hireDate < `${y}-01-01`;

const RUNGS = ["Developing", "Solid", "Strong", "Top"] as const;
type Rung = (typeof RUNGS)[number];

interface MetricView {
  value: number | null;
  firstYear: boolean; // partial first year → no tier
  tier: Rung | null;
  dotPct: number | null;
  delta: { pct: number; prevYear: number } | null;
  isBest: boolean;
}

export default function SheetPage() {
  const params = useParams<{ employeeId: string; year: string }>();
  const employeeId = params.employeeId;
  const year = Number(params.year);
  const { user, loading: authLoading } = useAuth();
  const owner = isHrOwner(user?.uid);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emp, setEmp] = useState<HrEmployee | null>(null);
  const [record, setRecord] = useState<HrYearEnd | null>(null);
  const [prior, setPrior] = useState<Record<number, HrYearEnd>>({});
  const [cohortByMetric, setCohortByMetric] = useState<{
    units: number[];
    cashiering: number[];
    returns: number[];
  }>({ units: [], cashiering: [], returns: [] });
  const [inCohort, setInCohort] = useState(false);

  useEffect(() => {
    // Load the premium display fonts used by the mock.
    const id = "hr-sheet-fonts";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,900&family=Libre+Franklin:wght@400;500;600;700&display=swap";
      document.head.appendChild(link);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rosterSnap = await getDocs(collection(db, "hrEmployees"));
      const roster = rosterSnap.docs.map(
        (d) => ({ id: d.id, ...d.data() } as HrEmployee)
      );
      const me = roster.find((e) => e.id === employeeId) ?? null;
      setEmp(me);
      if (me) document.title = `${me.name} · ${year} Review`;

      // All records for the year → cohort tier math.
      const yearSnap = await getDocs(
        query(collection(db, "hrYearEnd"), where("year", "==", year))
      );
      const yearRecs = new Map<string, HrYearEnd>();
      yearSnap.docs.forEach((d) => {
        const data = d.data() as HrYearEnd;
        yearRecs.set(data.employeeId, data);
      });
      setRecord(yearRecs.get(employeeId) ?? null);

      // Prior-year records for this employee (trend / personal best).
      const priorMap: Record<number, HrYearEnd> = {};
      for (const y of [year - 1, year - 2, year - 3]) {
        const s = await getDoc(doc(db, "hrYearEnd", `${employeeId}_${y}`));
        if (s.exists()) priorMap[y] = s.data() as HrYearEnd;
      }
      setPrior(priorMap);

      // Cohort = active full-time employees employed the whole year, with data.
      const cohort = roster.filter(
        (e) => e.active && e.fullTime && isFull(e, year)
      );
      const pick = (k: "unitsSold" | "cashieringTickets" | "returnsPct") =>
        cohort
          .map((e) => yearRecs.get(e.id)?.selling?.[k])
          .filter((v): v is number => typeof v === "number");
      setCohortByMetric({
        units: pick("unitsSold"),
        cashiering: pick("cashieringTickets"),
        returns: pick("returnsPct"),
      });
      setInCohort(!!me && me.active && me.fullTime && isFull(me, year));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the sheet.");
    } finally {
      setLoading(false);
    }
  }, [employeeId, year]);

  useEffect(() => {
    if (owner) load();
  }, [owner, load]);

  // ─── Metric computation ────────────────────────────────────────────────────
  function buildMetric(
    key: "unitsSold" | "cashieringTickets",
    cohortVals: number[]
  ): MetricView {
    const value = record?.selling?.[key] ?? null;
    const curFull = emp ? isFull(emp, year) : false;

    // Full years (incl. current) with data, newest first.
    const fy: { y: number; v: number }[] = [];
    for (const y of [year, year - 1, year - 2, year - 3]) {
      if (!emp || !isFull(emp, y)) continue;
      const rec = y === year ? record : prior[y];
      const v = rec?.selling?.[key];
      if (typeof v === "number") fy.push({ y, v });
    }
    fy.sort((a, b) => b.y - a.y);

    let delta: MetricView["delta"] = null;
    let isBest = false;
    if (curFull && typeof value === "number") {
      const priorFull = fy.filter((x) => x.y < year);
      if (priorFull.length && priorFull[0].v > 0) {
        delta = {
          pct: ((value - priorFull[0].v) / priorFull[0].v) * 100,
          prevYear: priorFull[0].y,
        };
      }
      if (fy.length > 1) {
        const best = Math.max(...fy.map((x) => x.v));
        isBest = value === best;
      }
    }

    // Tier only for full-year full-timers with a cohort.
    let tier: Rung | null = null;
    let dotPct: number | null = null;
    if (inCohort && typeof value === "number" && cohortVals.length >= 2) {
      const below = cohortVals.filter((v) => v < value).length;
      const p = below / (cohortVals.length - 1);
      tier = p >= 0.75 ? "Top" : p >= 0.5 ? "Strong" : p >= 0.25 ? "Solid" : "Developing";
      const min = Math.min(...cohortVals);
      const max = Math.max(...cohortVals);
      dotPct = max > min ? ((value - min) / (max - min)) * 100 : 50;
    }

    return { value, firstYear: !curFull, tier, dotPct, delta, isBest };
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
  if (error || !emp) {
    return (
      <div className="font-body text-sm text-brand-text/60">
        {error ?? "Employee not found."}{" "}
        <Link href="/employee-review/overview" className="text-brand-green underline">
          Back
        </Link>
      </div>
    );
  }

  const sell = record?.selling;
  const units = buildMetric("unitsSold", cohortByMetric.units);
  const cashiering = buildMetric("cashieringTickets", cohortByMetric.cashiering);
  const storeAvgReturns =
    cohortByMetric.returns.length > 0
      ? cohortByMetric.returns.reduce((a, b) => a + b, 0) /
        cohortByMetric.returns.length
      : null;

  const comp = record?.comp;
  const compItems = comp
    ? [
        { k: "Wages", v: comp.wages || 0, c: "#1f3b2e", sub: "" },
        {
          k: "Health insurance",
          v: comp.healthEmployer || 0,
          c: "#35594a",
          sub: "(employer-paid)",
        },
        { k: "401(k) contribution", v: comp.retirement || 0, c: "#9c7b43", sub: "" },
        { k: "Profit sharing", v: comp.profitSharing || 0, c: "#c7a569", sub: "" },
        ...(comp.ptoPayout
          ? [
              {
                k: "Unused PTO paid out",
                v: comp.ptoPayout,
                c: "#5f8c6b",
                sub: "",
              },
            ]
          : []),
      ].filter((i) => i.v > 0)
    : [];
  const compTotal = compItems.reduce((s, i) => s + i.v, 0);

  const tenure =
    emp.hireDate && /^\d{4}/.test(emp.hireDate)
      ? year - Number(emp.hireDate.slice(0, 4))
      : null;

  const doesBuying = emp.activities?.includes("buying");
  const doesStock = emp.activities?.includes("stock");
  const goalLabel = (t: HrGoalType) =>
    HR_GOAL_TYPES.find((g) => g.id === t)?.label ?? t;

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
        <button
          onClick={() => window.print()}
          className="flex items-center gap-1.5 bg-brand-green text-brand-cream font-body text-sm px-4 py-1.5 rounded hover:bg-brand-green-mid transition-colors ml-auto"
        >
          <Printer className="w-4 h-4" />
          Print / Save as PDF
        </button>
      </div>

      <div className="hr-sheet">
        {/* Masthead */}
        <div className="mast">
          <div className="wordmark">
            ALEC&apos;S <span>SHOES</span>
          </div>
          <h1>
            {year} <em>Year in Review</em>
          </h1>
          <div className="who">
            <span>
              Prepared for <b>{emp.name}</b>
            </span>
            {tenure != null && tenure >= 0 && (
              <span>
                <b>{tenure}</b> {tenure === 1 ? "year" : "years"} with Alec&apos;s
                Shoes
              </span>
            )}
            {units.firstYear && <span className="chip">First year</span>}
          </div>
        </div>

        <div className="pad">
          {!record && (
            <p className="empty">
              No saved record for {emp.name} in {year} yet.
            </p>
          )}

          {/* COMPENSATION */}
          {compItems.length > 0 && (
            <section className="sec">
              <div className="eyebrow">Your total compensation</div>
              <div className="comp">
                <div>
                  <div className="hero-label">
                    What Alec&apos;s Shoes invested in you
                  </div>
                  <div className="hero-num">{money(compTotal)}</div>
                  <div className="hero-sub">
                    Your complete {year} compensation — the full value of your
                    role, not just take-home pay.
                  </div>
                </div>
                <div>
                  <div className="breakdown">
                    {compItems.map((i) => (
                      <div className="brow" key={i.k}>
                        <span className="bk">
                          <span
                            className="swatch"
                            style={{ background: i.c }}
                          />
                          {i.k}
                          {i.sub && <small> {i.sub}</small>}
                        </span>
                        <span className="bv">{money(i.v)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="bar">
                    {compItems.map((i) => (
                      <i
                        key={i.k}
                        style={{
                          background: i.c,
                          width: `${(i.v / compTotal) * 100}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* RETIREMENT */}
          {record?.retirement &&
            (record.retirement.balance > 0 ||
              record.retirement.employerToDate > 0) && (
              <section className="sec">
                <div className="eyebrow">Retirement savings</div>
                <div className="retire">
                  {record.retirement.balance > 0 && (
                    <div className="rstat">
                      <span className="cap">401(k) balance · year-end</span>
                      <b>{money(record.retirement.balance)}</b>
                    </div>
                  )}
                  {record.retirement.employerToDate > 0 && (
                    <div className="rstat">
                      <span className="cap">
                        Contributed by Alec&apos;s Shoes, to date
                      </span>
                      <b>{money(record.retirement.employerToDate)}</b>
                    </div>
                  )}
                  <div className="rnote">
                    Reflects your savings plus our contributions and market
                    growth — it moves with the market year to year.
                  </div>
                </div>
              </section>
            )}

          {/* SELLING */}
          {sell && (
            <section className="sec">
              <div className="eyebrow">Selling</div>
              <div className="perf">
                <MetricBlock
                  title="Pairs sold"
                  unit={`pairs sold in ${year}`}
                  m={units}
                />
                <MetricBlock
                  title="Cashiering tickets"
                  unit={`tickets rung in ${year}`}
                  m={cashiering}
                />
              </div>
              {(sell.outletItems ?? 0) > 0 || sell.returnsPct != null ? (
                <div className="quiet">
                  {(sell.outletItems ?? 0) > 0 && (
                    <div className="qstat">
                      <b>{(sell.outletItems ?? 0).toLocaleString()}</b>
                      <span>outlet pairs sold — pitching in across the store</span>
                    </div>
                  )}
                  {sell.returnsPct != null && (
                    <div className="qstat">
                      <b>{sell.returnsPct.toFixed(1)}%</b>
                      <span>
                        returns and exchanges, as a share of pairs sold
                        {storeAvgReturns != null
                          ? ` · store average ${storeAvgReturns.toFixed(1)}%`
                          : ""}
                      </span>
                    </div>
                  )}
                </div>
              ) : null}
            </section>
          )}

          {/* STOCK */}
          {doesStock && record?.stockRecognition && (
            <section className="sec">
              <div className="eyebrow">Stock</div>
              <div className="recog-box">{record.stockRecognition}</div>
            </section>
          )}

          {/* BUYING */}
          {doesBuying &&
            (record?.buyingRecognition ||
              (record?.buyingCategories?.length ?? 0) > 0) && (
              <section className="sec">
                <div className="eyebrow">Buying</div>
                <div className="actrow">
                  {(record?.buyingCategories?.length ?? 0) > 0 && (
                    <div className="owns">
                      <span className="cap">Categories owned</span>
                      <div>{record!.buyingCategories!.join(" · ")}</div>
                    </div>
                  )}
                  {record?.buyingRecognition && (
                    <div className="recog">
                      <span className="cap">Recognition</span>
                      <div>{record.buyingRecognition}</div>
                    </div>
                  )}
                </div>
              </section>
            )}

          {/* HIGHLIGHTS */}
          {(record?.highlights?.length ?? 0) > 0 && (
            <section className="sec">
              <div className="eyebrow">Highlights of your year</div>
              <div className="hls">
                {record!.highlights.map((h, i) => (
                  <div className={`hl${h.written ? " written" : ""}`} key={i}>
                    <div className="cap">{h.cap || "Highlight"}</div>
                    <div className="hbig">{h.value}</div>
                    {h.detail && <div className="hd">{h.detail}</div>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* GOALS */}
          {(record?.goals?.length ?? 0) > 0 && (
            <section className="sec">
              <div className="eyebrow">Looking ahead — {year + 1}</div>
              <div className="goals">
                {record!.goals.map((g, i) => (
                  <div className="goal" key={i}>
                    <span className="gtype">{goalLabel(g.type)}</span>
                    <div className="gtitle">{g.title}</div>
                    {g.detail && <div className="gdesc">{g.detail}</div>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* NOTE */}
          {record?.note && (
            <div className="note">
              <p>{record.note}</p>
              <div className="sign">
                — <b>Alec</b>, Owner, Alec&apos;s Shoes
              </div>
            </div>
          )}

          <div className="foot">
            <span>Confidential — prepared individually for {emp.name}</span>
            <span>Alec&apos;s Shoes · {year}</span>
          </div>
        </div>
      </div>

      <SheetStyles />
    </div>
  );
}

// ─── Metric block (gauge + trend) ────────────────────────────────────────────

function MetricBlock({
  title,
  unit,
  m,
}: {
  title: string;
  unit: string;
  m: MetricView;
}) {
  return (
    <div className="metric">
      <div className="mtop">
        <h3>{title}</h3>
        {m.tier ? (
          <span className={`tier ${m.tier === "Top" ? "top" : "strong"}`}>
            {m.tier}
          </span>
        ) : m.firstYear ? (
          <span className="tier first">First year</span>
        ) : null}
      </div>
      <div className="big">
        {m.value != null ? m.value.toLocaleString() : "—"}
      </div>
      <div className="unit">{unit}</div>
      {(m.delta || m.isBest) && (
        <div className="trend">
          {m.delta && (
            <span>
              vs {m.delta.prevYear}{" "}
              <span className={`d ${m.delta.pct >= 0 ? "up" : "flat"}`}>
                {m.delta.pct >= 0 ? "▲" : "▼"} {Math.abs(m.delta.pct).toFixed(1)}%
              </span>
            </span>
          )}
          {m.isBest && <span className="star">★ Your personal best</span>}
        </div>
      )}
      {m.tier && m.dotPct != null && (
        <div className="gauge-wrap">
          <div className="gauge-cap">
            <span>Full-time team</span>
            <span>Where you land</span>
          </div>
          <div className="gauge">
            <span className="tick" style={{ left: "25%" }} />
            <span className="tick" style={{ left: "50%" }} />
            <span className="tick" style={{ left: "75%" }} />
            <span
              className="dot"
              style={{ left: `${Math.max(2, Math.min(98, m.dotPct))}%` }}
            />
          </div>
          <div className="rungs">
            {RUNGS.map((r) => (
              <span key={r} className={r === m.tier ? "on" : ""}>
                {r}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Scoped styles (adapted from the approved mock) ──────────────────────────

function SheetStyles() {
  return (
    <style>{`
    .hr-sheet{max-width:850px;margin:0 auto;background:#f7f3ea;color:#232419;
      font-family:"Libre Franklin",system-ui,sans-serif;font-size:14px;line-height:1.5;
      border:1px solid #e5ddcc;border-radius:4px;overflow:hidden;}
    .hr-sheet h1,.hr-sheet h2,.hr-sheet h3{margin:0;font-family:"Fraunces",Georgia,serif;font-weight:600;}
    .hr-sheet .pad{padding:30px 40px;}
    .hr-sheet .mast{background:#1f3b2e;color:#f4efe2;padding:24px 40px 22px;}
    .hr-sheet .wordmark{font-family:"Fraunces",serif;font-weight:900;letter-spacing:.3px;font-size:17px;}
    .hr-sheet .wordmark span{color:#9c7b43;}
    .hr-sheet .mast h1{font-size:38px;line-height:1.02;margin-top:12px;color:#fbf7ec;}
    .hr-sheet .mast h1 em{font-style:normal;color:#9c7b43;}
    .hr-sheet .who{display:flex;gap:20px;margin-top:14px;flex-wrap:wrap;font-size:13px;color:#cfd8cd;align-items:center;}
    .hr-sheet .who b{color:#f4efe2;font-weight:600;}
    .hr-sheet .chip{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:#e8d4a6;
      border:1px solid rgba(199,165,105,.5);border-radius:999px;padding:3px 9px;}
    .hr-sheet .empty{font-size:13px;color:#6c6f63;}
    .hr-sheet .sec{padding-top:22px;}
    .hr-sheet .eyebrow{display:flex;align-items:center;gap:10px;margin-bottom:12px;font-size:11px;
      letter-spacing:.16em;text-transform:uppercase;color:#35594a;font-weight:700;}
    .hr-sheet .eyebrow::after{content:"";flex:1;height:1px;background:#e5ddcc;}
    .hr-sheet .comp{display:grid;grid-template-columns:1fr 1.15fr;gap:28px;align-items:center;}
    .hr-sheet .hero-label{font-size:13px;color:#6c6f63;font-weight:600;}
    .hr-sheet .hero-num{font-family:"Fraunces",serif;font-weight:600;font-size:56px;line-height:1;color:#1f3b2e;margin:6px 0 10px;font-variant-numeric:tabular-nums;}
    .hr-sheet .hero-sub{font-size:12.5px;color:#6c6f63;max-width:30ch;}
    .hr-sheet .breakdown{display:flex;flex-direction:column;}
    .hr-sheet .brow{display:flex;justify-content:space-between;align-items:center;padding:10px 2px;border-bottom:1px solid #e5ddcc;}
    .hr-sheet .brow:last-child{border-bottom:none;}
    .hr-sheet .bk{display:flex;align-items:center;gap:10px;font-size:13.5px;}
    .hr-sheet .bk small{color:#6c6f63;}
    .hr-sheet .swatch{width:10px;height:10px;border-radius:3px;flex:none;display:inline-block;}
    .hr-sheet .bv{font-weight:600;font-size:15px;font-variant-numeric:tabular-nums;}
    .hr-sheet .bar{display:flex;height:9px;border-radius:999px;overflow:hidden;margin-top:4px;}
    .hr-sheet .bar i{display:block;}
    .hr-sheet .retire,.hr-sheet .actrow{display:flex;flex-wrap:wrap;align-items:center;gap:14px 30px;
      background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:16px 20px;}
    .hr-sheet .rstat{display:flex;flex-direction:column;}
    .hr-sheet .rstat b{font-family:"Fraunces",serif;font-size:28px;color:#1f3b2e;font-weight:600;line-height:1;margin-top:5px;font-variant-numeric:tabular-nums;}
    .hr-sheet .cap{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#9c7b43;font-weight:700;}
    .hr-sheet .rnote{flex:1;min-width:230px;font-size:12px;color:#6c6f63;line-height:1.5;padding-left:16px;border-left:2px solid #e5ddcc;}
    .hr-sheet .perf{display:grid;grid-template-columns:1fr 1fr;gap:18px;}
    .hr-sheet .metric{background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:16px 18px;}
    .hr-sheet .mtop{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;}
    .hr-sheet .metric h3{font-size:15px;font-weight:600;color:#232419;}
    .hr-sheet .metric .big{font-family:"Fraunces",serif;font-size:38px;font-weight:600;color:#1f3b2e;line-height:1;margin:10px 0 2px;font-variant-numeric:tabular-nums;}
    .hr-sheet .metric .unit{font-size:12px;color:#6c6f63;}
    .hr-sheet .tier{font-size:11px;font-weight:700;letter-spacing:.04em;padding:4px 10px;border-radius:999px;white-space:nowrap;}
    .hr-sheet .tier.top{background:#eaf2ec;color:#2f7d4f;border:1px solid #cfe3d5;}
    .hr-sheet .tier.strong{background:#f3eede;color:#9c7b43;border:1px solid #e6d9b8;}
    .hr-sheet .tier.first{background:#f0ebdd;color:#6c6f63;border:1px solid #e5ddcc;}
    .hr-sheet .trend{display:flex;gap:14px;margin-top:12px;font-size:12px;color:#6c6f63;align-items:center;flex-wrap:wrap;}
    .hr-sheet .trend .d{font-weight:700;}
    .hr-sheet .trend .up{color:#2f7d4f;}
    .hr-sheet .star{color:#9c7b43;font-weight:600;}
    .hr-sheet .gauge-wrap{margin-top:14px;}
    .hr-sheet .gauge-cap{display:flex;justify-content:space-between;font-size:10px;color:#6c6f63;margin-bottom:6px;letter-spacing:.04em;}
    .hr-sheet .gauge{position:relative;height:8px;border-radius:999px;background:linear-gradient(90deg,#e7e1d1,#d7e3d8);}
    .hr-sheet .gauge .tick{position:absolute;top:-2px;width:1px;height:12px;background:rgba(31,59,46,.14);}
    .hr-sheet .gauge .dot{position:absolute;top:50%;width:15px;height:15px;border-radius:50%;background:#1f3b2e;border:3px solid #fff;transform:translate(-50%,-50%);box-shadow:0 1px 3px rgba(0,0,0,.25);}
    .hr-sheet .rungs{display:flex;margin-top:8px;}
    .hr-sheet .rungs span{flex:1;text-align:center;font-size:9.5px;color:#6c6f63;}
    .hr-sheet .rungs span.on{color:#1f3b2e;font-weight:700;}
    .hr-sheet .quiet{display:flex;flex-wrap:wrap;gap:14px 28px;margin-top:14px;background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:14px 20px;}
    .hr-sheet .qstat{display:flex;align-items:baseline;gap:8px;}
    .hr-sheet .qstat b{font-family:"Fraunces",serif;font-size:22px;color:#1f3b2e;font-weight:600;font-variant-numeric:tabular-nums;}
    .hr-sheet .qstat span{font-size:12px;color:#6c6f63;}
    .hr-sheet .recog-box{background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:14px 18px;font-size:13px;color:#232419;line-height:1.5;}
    .hr-sheet .owns div{font-weight:600;font-size:14px;color:#232419;margin-top:5px;}
    .hr-sheet .recog{flex:1;min-width:240px;font-size:13px;color:#232419;line-height:1.5;padding-left:16px;border-left:2px solid #9c7b43;}
    .hr-sheet .recog div{margin-top:5px;}
    .hr-sheet .hls{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;}
    .hr-sheet .hl{background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:15px;}
    .hr-sheet .hl.written{background:#fbf8ef;border-color:#ece2c8;}
    .hr-sheet .hl .cap{color:#9c7b43;}
    .hr-sheet .hbig{font-family:"Fraunces",serif;font-size:21px;color:#1f3b2e;font-weight:600;margin:7px 0 4px;line-height:1.05;}
    .hr-sheet .hd{font-size:12px;color:#6c6f63;}
    .hr-sheet .hl.written .hd{font-size:13px;color:#232419;}
    .hr-sheet .goals{display:grid;grid-template-columns:1fr 1fr;gap:14px;}
    .hr-sheet .goal{background:#1f3b2e;color:#f1ece0;border-radius:12px;padding:15px 18px;}
    .hr-sheet .gtype{display:inline-block;font-size:10px;letter-spacing:.12em;text-transform:uppercase;font-weight:700;padding:4px 9px;border-radius:999px;margin-bottom:9px;background:rgba(199,165,105,.25);color:#ecd9ad;border:1px solid rgba(199,165,105,.45);}
    .hr-sheet .gtitle{font-family:"Fraunces",serif;font-weight:600;font-size:20px;color:#fbf7ec;line-height:1.1;}
    .hr-sheet .gdesc{font-size:12.5px;color:#cfd8cd;margin-top:6px;}
    .hr-sheet .note{margin-top:24px;background:#f0ebdd;border-left:3px solid #9c7b43;border-radius:0 10px 10px 0;padding:18px 22px;}
    .hr-sheet .note p{margin:0;font-family:"Fraunces",serif;font-size:16px;line-height:1.55;color:#232419;}
    .hr-sheet .sign{margin-top:10px;font-size:13px;color:#6c6f63;}
    .hr-sheet .sign b{color:#232419;font-weight:600;}
    .hr-sheet .foot{margin-top:22px;padding-top:14px;border-top:1px solid #e5ddcc;display:flex;justify-content:space-between;font-size:11px;color:#6c6f63;}
    @media (max-width:620px){
      .hr-sheet .comp,.hr-sheet .perf,.hr-sheet .hls,.hr-sheet .goals{grid-template-columns:1fr;}
      .hr-sheet .pad{padding:24px;}.hr-sheet .mast{padding:20px 24px;}.hr-sheet .mast h1{font-size:30px;}
    }
    @media print{
      .hr-sheet{box-shadow:none;max-width:none;border:none;border-radius:0;}
      .hr-sheet .sec,.hr-sheet .note{break-inside:avoid;}
    }
    `}</style>
  );
}
