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
  changeLabel,
  comparisonYears,
  shortDate,
  stopsEarly,
  type YearRecords,
} from "@/lib/hr/history";
import {
  buildSheet,
  forStorage,
  FIRST_RUNGS,
  type MetricView,
  type SheetData,
} from "@/lib/hr/sheet";
import { Printer, ArrowLeft, Lock } from "lucide-react";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const money = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;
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

  const { emp, record, units, cashiering, storeAvgReturns } = sheet;
  const sell = record?.selling;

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
  const goals = record?.goals ?? [];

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
                  rungs={sheet.rungs ?? FIRST_RUNGS}
                />
                <MetricBlock
                  title="Cashiering tickets"
                  unit={`tickets rung in ${year}`}
                  m={cashiering}
                  rungs={sheet.rungs ?? FIRST_RUNGS}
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
          {goals.length > 0 && (
            <section className="sec">
              <div className="eyebrow">Looking ahead — {year + 1}</div>
              <div className="goals">
                {goals.map((g, i) => (
                  <div className="goal" key={i}>
                    {g}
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
                — <b>{sheet.signedBy}</b>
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
  rungs,
}: {
  title: string;
  unit: string;
  m: MetricView;
  rungs: string[];
}) {
  // The year row already shows the change, unless last year is missing.
  const delta = m.years.at(-1)?.pct === undefined ? m.delta : null;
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
      {m.years.length > 1 && (
        <div className="years">
          {m.years.map((y, i) => (
            <div key={y.year} className={i === m.years.length - 1 ? "now" : ""}>
              <span>{y.year}</span>
              <b>{y.value.toLocaleString()}</b>
              {y.pct !== undefined && (
                <i className={y.pct > 0 ? "up" : ""}>{changeLabel(y.pct)}</i>
              )}
            </div>
          ))}
        </div>
      )}
      {(delta || m.isBest) && (
        <div className="trend">
          {delta && (
            <span>
              vs {delta.prevYear}{" "}
              <span className={`d ${delta.pct > 0 ? "up" : ""}`}>
                {changeLabel(delta.pct)}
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
            {rungs.map((r) => (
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
    .hr-sheet .years{display:flex;gap:22px;margin-top:12px;padding-top:10px;border-top:1px solid #e5ddcc;}
    .hr-sheet .years div{display:flex;flex-direction:column;font-size:11px;color:#6c6f63;}
    .hr-sheet .years b{font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;}
    .hr-sheet .years i{font-style:normal;font-size:11px;font-weight:600;white-space:nowrap;}
    .hr-sheet .years i.up{color:#2f7d4f;}
    .hr-sheet .years .now b{color:#1f3b2e;font-weight:700;}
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
    .hr-sheet .goals{display:flex;flex-wrap:wrap;gap:14px;}
    .hr-sheet .goal{flex:1 1 40%;break-inside:avoid;background:#1f3b2e;color:#fbf7ec;border-radius:12px;padding:16px 20px;font-family:"Fraunces",serif;font-weight:600;font-size:18px;line-height:1.3;}
    .hr-sheet .note{margin-top:24px;background:#f0ebdd;border-left:3px solid #9c7b43;border-radius:0 10px 10px 0;padding:18px 22px;}
    .hr-sheet .note p{margin:0;font-family:"Fraunces",serif;font-size:16px;line-height:1.55;color:#232419;}
    .hr-sheet .sign{margin-top:10px;font-size:13px;color:#6c6f63;}
    .hr-sheet .sign b{color:#232419;font-weight:600;}
    .hr-sheet .foot{margin-top:22px;padding-top:14px;border-top:1px solid #e5ddcc;display:flex;justify-content:space-between;font-size:11px;color:#6c6f63;}
    @media (max-width:620px){
      .hr-sheet .comp,.hr-sheet .perf,.hr-sheet .hls{grid-template-columns:1fr;}
      .hr-sheet .goals{flex-direction:column;}
      .hr-sheet .pad{padding:24px;}.hr-sheet .mast{padding:20px 24px;}.hr-sheet .mast h1{font-size:30px;}
    }
    .hr-sheet,.hr-sheet *{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    @media print{
      .hr-sheet{box-shadow:none;max-width:none;border:none;border-radius:0;}
      .hr-sheet .sec,.hr-sheet .note{break-inside:avoid;}
    }
    `}</style>
  );
}
