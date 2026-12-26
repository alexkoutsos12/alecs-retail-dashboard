"use client";

import { useEffect } from "react";
import { changeLabel } from "@/lib/hr/history";
import {
  FIRST_RUNGS,
  type MetricView,
  type Rating,
  type SheetData,
} from "@/lib/hr/sheet";

const money = (n: number) => `$${Math.round(n || 0).toLocaleString("en-US")}`;

/** One person's printed sheet. Render SheetStyles once on the same page. */
export default function Sheet({ sheet }: { sheet: SheetData }) {
  const { year } = sheet;
  const { emp, record, units, cashiering, storeAvgReturns } = sheet;
  const sell = record?.selling;
  const rungs = sheet.rungs ?? FIRST_RUNGS;
  // Sheets finalized before the overall rating keep their original layout.
  const { outlet, overall } = sheet;

  const comp = record?.comp;
  const compItems = comp
    ? [
        { k: "Gross wages", v: comp.wages || 0, c: "#1f3b2e", sub: "" },
        {
          k: "Health insurance coverage / stipend",
          v: comp.healthEmployer || 0,
          c: "#35594a",
          sub: "",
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
          {tenure != null && tenure > 0 && (
            <span>
              <b>{tenure}</b>
              {/* One string: the build drops a space before an entity. */}
              {tenure === 1 ? " year with Alec's Shoes" : " years with Alec's Shoes"}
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
            {overall && (
              <div className="metric overall">
                <div className="mtop">
                  <h3>Overall on the floor</h3>
                  <TierBadge tier={overall.tier} />
                </div>
                <Gauge rating={overall} rungs={rungs} />
                <p>
                  Looks at pairs sold, outlet pairs and cashiering together.
                </p>
              </div>
            )}
            <div className={outlet ? "perf three" : "perf"}>
              <MetricBlock
                title="Pairs sold"
                unit={`pairs sold in ${year}`}
                m={units}
                rungs={rungs}
                captions={!outlet}
              />
              {outlet && (
                <MetricBlock
                  title="Outlet pairs"
                  unit="of those were outlet pairs"
                  m={outlet}
                  rungs={rungs}
                />
              )}
              <MetricBlock
                title="Cashiering tickets"
                unit={`tickets rung in ${year}`}
                m={cashiering}
                rungs={rungs}
                captions={!outlet}
              />
            </div>
            {(!outlet && (sell.outletItems ?? 0) > 0) ||
            sell.returnsPct != null ? (
              <div className="quiet">
                {!outlet && (sell.outletItems ?? 0) > 0 && (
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
              {/* Only sheets finalized early on list categories. */}
              {(record?.buyingCategories?.length ?? 0) > 0 && (
                <div className="actrow">
                  <div className="owns">
                    <span className="cap">Categories owned</span>
                    <div>{record!.buyingCategories!.join(" · ")}</div>
                  </div>
                </div>
              )}
              {record?.buyingRecognition && (
                <div className="recog-box">{record.buyingRecognition}</div>
              )}
            </section>
          )}

        {/* HIGHLIGHTS */}
        {(record?.highlights?.length ?? 0) > 0 && (
          <section className="sec">
            <div className="eyebrow">Highlights of your year</div>
            <div className="hls">
              {record!.highlights.map((h, i) => {
                // Sheets finalized early on still have a separate detail.
                const words = h.written && !h.detail;
                const [first, ...rest] = h.value.split("\n");
                return (
                  <div className="hl" key={i}>
                    <div className="cap">{h.cap || "Highlight"}</div>
                    {words ? (
                      <div className="hwords">{h.value}</div>
                    ) : (
                      <>
                        <div className="hbig">{first}</div>
                        {[...rest, h.detail].filter(Boolean).map((line, j) => (
                          <div className="hd" key={j}>
                            {line}
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* GOALS */}
        {goals.length > 0 && (
          <section className="sec">
            <div className="eyebrow">Looking ahead — {year + 1}</div>
            <div className="recog-box">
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
          <section className="sec">
            <div className="eyebrow">A note from us</div>
            <div className="recog-box note">
              <p>{record.note}</p>
              <div className="sign">
                — <b>{sheet.signedBy}</b>
              </div>
            </div>
          </section>
        )}

        <div className="foot">
          <span>Confidential — prepared individually for {emp.name}</span>
          <span>Alec&apos;s Shoes · {year}</span>
        </div>
      </div>
    </div>
  );
}

// ─── Metric block (gauge + trend) ────────────────────────────────────────────

function MetricBlock({
  title,
  unit,
  m,
  rungs,
  captions = false,
}: {
  title: string;
  unit: string;
  m: MetricView;
  rungs: string[];
  captions?: boolean;
}) {
  // The year row already shows the change, unless last year is missing.
  const delta = m.years.at(-1)?.pct === undefined ? m.delta : null;
  // Sales only go back a few years, so say how many this is the best of. A
  // missing year in between would make the claim unproven.
  const span = m.years.length;
  const isBest =
    m.isBest && m.years[span - 1].year - m.years[0].year === span - 1;
  return (
    <div className="metric">
      <div className="mtop">
        <h3>{title}</h3>
        {m.tier ? (
          <TierBadge tier={m.tier} />
        ) : captions && m.firstYear ? (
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
      {(delta || isBest) && (
        <div className="trend">
          {delta && (
            <span>
              vs {delta.prevYear}{" "}
              <span className={`d ${delta.pct > 0 ? "up" : ""}`}>
                {changeLabel(delta.pct)}
              </span>
            </span>
          )}
          {isBest && <span className="star">★ Best in {span} years</span>}
        </div>
      )}
      {m.tier && m.dotPct != null && (
        <Gauge
          rating={{ tier: m.tier, dotPct: m.dotPct }}
          rungs={rungs}
          captions={captions}
        />
      )}
    </div>
  );
}

function TierBadge({ tier }: { tier: string }) {
  return (
    <span className={`tier ${tier === "Top" ? "top" : "strong"}`}>{tier}</span>
  );
}

function Gauge({
  rating,
  rungs,
  captions = true,
}: {
  rating: Rating;
  rungs: string[];
  captions?: boolean;
}) {
  return (
    <div className="gauge-wrap">
      {captions && (
        <div className="gauge-cap">
          <span>Full-time team</span>
          <span>Where you land</span>
        </div>
      )}
      <div className="gauge">
        <span className="tick" style={{ left: "25%" }} />
        <span className="tick" style={{ left: "50%" }} />
        <span className="tick" style={{ left: "75%" }} />
        <span
          className="dot"
          style={{ left: `${Math.max(2, Math.min(98, rating.dotPct))}%` }}
        />
      </div>
      <div className="rungs">
        {rungs.map((r) => (
          <span key={r} className={r === rating.tier ? "on" : ""}>
            {r}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Scoped styles (adapted from the approved mock) ──────────────────────────

export function SheetStyles() {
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
    .hr-sheet .perf.three{grid-template-columns:repeat(3,1fr);gap:14px;}
    .hr-sheet .perf.three .metric{padding:16px 15px;}
    .hr-sheet .perf.three .metric{display:flex;flex-direction:column;}
    .hr-sheet .perf.three .gauge-wrap{margin-top:auto;padding-top:16px;}
    .hr-sheet .perf.three .rungs span{font-size:9.5px;letter-spacing:-.01em;}
    .hr-sheet .perf.three h3{white-space:nowrap;}
    .hr-sheet .perf.three .years{gap:6px;justify-content:space-between;}
    .hr-sheet .perf.three .years b{font-size:14px;}
    .hr-sheet .overall{margin-bottom:14px;}
    .hr-sheet .overall h3{font-size:19px;}
    .hr-sheet .overall .tier{font-size:13px;padding:5px 14px;}
    .hr-sheet .overall .rungs span{font-size:12px;}
    .hr-sheet .overall p{margin:10px 0 0;font-size:12px;color:#6c6f63;}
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
    .hr-sheet .recog-box{background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:15px 18px;font-size:14px;color:#232419;line-height:1.55;}
    .hr-sheet .owns div{font-weight:600;font-size:14px;color:#232419;margin-top:5px;}
    .hr-sheet .recog{flex:1;min-width:240px;font-size:13px;color:#232419;line-height:1.5;padding-left:16px;border-left:2px solid #9c7b43;}
    .hr-sheet .recog div{margin-top:5px;}
    .hr-sheet .hls{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;}
    .hr-sheet .hl{background:#fff;border:1px solid #e5ddcc;border-radius:12px;padding:15px;}
    .hr-sheet .hl .cap{color:#9c7b43;}
    .hr-sheet .hbig{font-family:"Fraunces",serif;font-size:21px;color:#1f3b2e;font-weight:600;margin:7px 0 4px;line-height:1.05;}
    .hr-sheet .hd{font-size:12px;color:#6c6f63;}
    .hr-sheet .hwords{font-family:"Fraunces",serif;font-size:16px;color:#1f3b2e;font-weight:600;margin-top:7px;line-height:1.35;white-space:pre-line;}
    .hr-sheet .goal + .goal{margin-top:12px;padding-top:12px;border-top:1px solid #e5ddcc;}
    .hr-sheet .note p{margin:0;font-family:"Fraunces",serif;font-size:16px;line-height:1.55;color:#232419;}
    .hr-sheet .sign{margin-top:10px;font-size:13px;color:#6c6f63;}
    .hr-sheet .sign b{color:#232419;font-weight:600;}
    .hr-sheet .foot{margin-top:22px;padding-top:14px;border-top:1px solid #e5ddcc;display:flex;justify-content:space-between;font-size:11px;color:#6c6f63;}
    @media (max-width:620px){
      .hr-sheet .comp,.hr-sheet .perf,.hr-sheet .perf.three,.hr-sheet .hls{grid-template-columns:1fr;}
      .hr-sheet .pad{padding:24px;}.hr-sheet .mast{padding:20px 24px;}.hr-sheet .mast h1{font-size:30px;}
    }
    .hr-sheets{display:flow-root;}
    .hr-sheets .hr-sheet + .hr-sheet{margin-top:28px;}
    .hr-sheet .note p,.hr-sheet .goal,.hr-sheet .recog-box,.hr-sheet .recog div{white-space:pre-line;}
    .hr-sheet,.hr-sheet *{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    @media print{
      @page{size:letter;margin:.4in;}
      /* The app's own padding would push the first sheet down the page. */
      main > div:has(.hr-sheet){padding:0 !important;}
      body,main:has(.hr-sheet){background:#f7f3ea !important;}
      .hr-sheet{zoom:.92;overflow:visible;max-width:none;border:none;border-radius:0;}
      /* Tight enough that pay and all of Selling share page one. The padding
         repeats on each page, so nothing touches the top edge. */
      .hr-sheet .pad{padding:12px 32px;-webkit-box-decoration-break:clone;box-decoration-break:clone;}
      .hr-sheet .mast{padding:14px 32px 12px;}
      .hr-sheet .mast h1{font-size:32px;margin-top:6px;}
      .hr-sheet .who{margin-top:8px;}
      .hr-sheet .sec{padding-top:15px;}
      .hr-sheet .sec:first-child{padding-top:2px;}
      .hr-sheet .eyebrow{margin-bottom:9px;}
      .hr-sheet .brow{padding:5px 2px;}
      .hr-sheet .hero-num{font-size:48px;}
      .hr-sheet .retire{padding:12px 18px;gap:8px 30px;}
      .hr-sheet .metric{padding-top:12px;padding-bottom:12px;}
      .hr-sheet .perf.three .metric{padding:13px 15px 12px;}
      .hr-sheet .metric .big{font-size:34px;margin-top:6px;}
      .hr-sheet .years{margin-top:9px;padding-top:8px;}
      .hr-sheet .trend{margin-top:8px;}
      .hr-sheet .overall{margin-bottom:11px;}
      .hr-sheet .overall .gauge-wrap{margin-top:6px;}
      .hr-sheet .overall p{margin-top:7px;}
      .hr-sheet .perf.three .gauge-wrap{padding-top:11px;}
      .hr-sheet .quiet{margin-top:11px;padding:9px 18px;}
      .hr-sheet .foot{margin-top:16px;padding-top:10px;break-inside:avoid;break-before:avoid;}
      .hr-sheet .rungs span,.hr-sheet .gauge-cap,.hr-sheet .years i,.hr-sheet .years div{font-size:11.5px;}
      .hr-sheet .perf.three .rungs span{font-size:10px;}
      /* Keep each card whole, but let a section run on to the next page. */
      .hr-sheet .comp,.hr-sheet .retire,.hr-sheet .metric,.hr-sheet .perf,.hr-sheet .quiet,.hr-sheet .actrow,.hr-sheet .recog-box,.hr-sheet .hls{break-inside:avoid;}
      .hr-sheet .eyebrow{break-after:avoid;}
      .hr-sheets .hr-sheet + .hr-sheet{margin-top:0;break-before:page;}
    }
    `}</style>
  );
}
