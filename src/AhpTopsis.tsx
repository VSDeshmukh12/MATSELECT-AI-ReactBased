import { useCallback, useEffect, useRef, useState } from "react";
import { SlidersHorizontal, Target, LoaderCircle, Plus, Check, ThumbsUp, ThumbsDown, ShieldCheck, TriangleAlert, Repeat, ChartNoAxesCombined } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { apiGet, apiPost } from "./api";
import { useDatasetSummary } from "./hooks";
import { CardTitle, ConstraintsForm, Empty, ErrorBanner, Loading, PageHeading, ScoreBar, WeightSliders } from "./shared";
import { CRITERIA, CRITERIA_LABELS, COST_CRITERIA, EQUAL_WEIGHTS, fmt, toConstraintPayload, toWeightPayload } from "./types";
import type { ClosedLoopResponse, FeedbackSummary, OptimizeResponse, ProfileInfo, ProfilesResponse, Workspace } from "./types";

export default function AhpTopsis({ workspace }: { workspace: Workspace }) {
  const { state, update, go } = workspace;
  const summary = useDatasetSummary();
  const [profiles, setProfiles] = useState<ProfileInfo[]>([]);
  const [data, setData] = useState<OptimizeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [withSensitivity, setWithSensitivity] = useState(true);
  const [withRisk, setWithRisk] = useState(true);
  const [rated, setRated] = useState<Record<string, "accept" | "reject">>({});
  const [feedbackNote, setFeedbackNote] = useState("");
  const [loop, setLoop] = useState<ClosedLoopResponse | null>(null);
  const [loopBusy, setLoopBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackSummary | null>(null);
  const requestId = useRef(0);

  const profile = profiles.find((p) => p.name === state.profile);

  const body = useCallback((mode = state.ahpMode, custom = state.customWeights) => ({
    constraints: toConstraintPayload(state.constraints),
    mode,
    profile: state.profile,
    custom_weights: mode === "custom" ? toWeightPayload(custom) : null,
  }), [state.ahpMode, state.customWeights, state.constraints, state.profile]);

  const run = useCallback(async (mode = state.ahpMode, custom = state.customWeights) => {
    const id = ++requestId.current;
    setError("");
    setLoading(true);
    try {
      const payload = { ...body(mode, custom), include_sensitivity: withSensitivity, include_risk: withRisk };
      const response = await apiPost<OptimizeResponse>("/api/ahp-topsis/run", payload);
      if (id === requestId.current) { setData(response); setLoop(null); }
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : "Optimization failed.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [body, state.ahpMode, state.customWeights, withSensitivity, withRisk]);

  useEffect(() => {
    apiGet<ProfilesResponse>("/api/profiles").then((p) => setProfiles(p.profiles)).catch((e: Error) => setError(e.message));
    apiGet<FeedbackSummary>("/api/feedback").then(setFeedback).catch(() => undefined);
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendFeedback = async (name: string, rank: number, rating: "accept" | "reject") => {
    setFeedbackNote("");
    try {
      const s = await apiPost<FeedbackSummary>("/api/feedback", {
        application_profile: data?.profile ?? state.profile, material_name: name, rank, rating, comment: "",
      });
      setRated((prev) => ({ ...prev, [name]: rating }));
      setFeedback(s);
      setLoop(null);
      setFeedbackNote(`Recorded: ${rating === "accept" ? "accepted" : "rejected"} ${name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record feedback.");
    }
  };

  const proposeWeights = async () => {
    setLoopBusy(true);
    setError("");
    try {
      setLoop(await apiPost<ClosedLoopResponse>("/api/ahp-topsis/closed-loop", body()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not compute a proposal.");
    } finally {
      setLoopBusy(false);
    }
  };

  const applyProposal = () => {
    if (!loop) return;
    const pct = Object.fromEntries(CRITERIA.map((c) => [c, Math.round(loop.proposed_weights[c] * 1000) / 10]));
    update({ ahpMode: "custom", customWeights: pct });
    void run("custom", pct);
  };

  const toggleCompare = (id: string) => {
    const ids = state.compareIds;
    if (ids.includes(id)) update({ compareIds: ids.filter((x) => x !== id) });
    else if (ids.length < 5) update({ compareIds: [...ids, id] });
  };

  const weights = data?.weights ?? profile?.weights ?? {};
  const top = data?.results[0];

  return (
    <div className="mx-page">
      <PageHeading icon={<SlidersHorizontal size={14} />} eyebrow="MULTI-CRITERIA OPTIMIZATION" title="AHP-TOPSIS" accent="Optimization"
        subtitle="Choose an application profile whose priorities are derived with the Analytic Hierarchy Process, or set your own weights. Feasible materials are ranked by TOPSIS closeness to the ideal solution." />

      <div className="mx-layout">
        <div className="mx-stack">
          <form className="mx-card" onSubmit={(e) => { e.preventDefault(); void run(); }}>
            <CardTitle icon={<SlidersHorizontal size={18} />} title="Priorities" subtitle="Where the criteria weights come from" />
            <div className="mx-seg" role="group" aria-label="Weight source" style={{ marginBottom: 14 }}>
              <button type="button" className={state.ahpMode === "profile" ? "active" : ""} onClick={() => update({ ahpMode: "profile" })}>Application profile</button>
              <button type="button" className={state.ahpMode === "custom" ? "active" : ""} onClick={() => update({ ahpMode: "custom" })}>Custom weights</button>
            </div>

            {state.ahpMode === "profile" ? (
              <>
                <label className="mx-field">
                  <span>Application profile</span>
                  <select value={state.profile} onChange={(e) => update({ profile: e.target.value })}>
                    {profiles.map((p) => <option key={p.name}>{p.name}</option>)}
                  </select>
                </label>
                {profile && (
                  <>
                    <p className="mx-muted" style={{ margin: "10px 0" }}>{profile.description}</p>
                    <div className="mx-row" style={{ marginBottom: 10 }}>
                      <span className={`mx-pill ${profile.consistent ? "good" : "bad"}`}>AHP consistency ratio {profile.consistency_ratio.toFixed(4)} {profile.consistent ? "· acceptable (<0.10)" : "· inconsistent"}</span>
                    </div>
                    {CRITERIA.map((c) => (
                      <div key={c} style={{ marginBottom: 9 }}>
                        <div className="mx-row" style={{ justifyContent: "space-between", fontSize: 11, color: "#4a586e" }}>
                          <span>{CRITERIA_LABELS[c]}{COST_CRITERIA.includes(c) ? " (cost)" : ""}</span><b>{(profile.weights[c] * 100).toFixed(1)}%</b>
                        </div>
                        <ScoreBar value={profile.weights[c]} max={0.5} />
                      </div>
                    ))}
                    <details className="mx-details">
                      <summary>Pairwise comparison matrix (Saaty 1–9)</summary>
                      <div className="mx-table-wrap" style={{ marginTop: 8 }}>
                        <table className="mx-matrix">
                          <thead><tr><th />{CRITERIA.map((c) => <th key={c} title={CRITERIA_LABELS[c]}>{CRITERIA_LABELS[c].slice(0, 5)}</th>)}</tr></thead>
                          <tbody>
                            {profile.matrix.map((row, i) => (
                              <tr key={i}><th title={CRITERIA_LABELS[CRITERIA[i]]}>{CRITERIA_LABELS[CRITERIA[i]].slice(0, 5)}</th>
                                {row.map((v, j) => <td key={j} className={i === j ? "diag" : ""}>{v >= 1 ? fmt(v, 0) : `1/${fmt(1 / v, 0)}`}</td>)}</tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                )}
              </>
            ) : (
              <>
                <p className="mx-muted" style={{ margin: "0 0 12px" }}>Drag to express relative importance. Weights are normalized to 100%.</p>
                <WeightSliders weights={state.customWeights} onChange={(customWeights) => update({ customWeights })} />
                <button type="button" className="mx-btn secondary small" style={{ marginTop: 10 }} onClick={() => update({ customWeights: EQUAL_WEIGHTS })}>Equal weights</button>
              </>
            )}

            <div className="mx-sub">Engineering limits</div>
            <ConstraintsForm value={state.constraints} onChange={(constraints) => update({ constraints })} summary={summary} />

            <div className="mx-sub">Robustness checks</div>
            <div className="mx-check-list">
              <label className="mx-check"><input type="checkbox" checked={withSensitivity} onChange={(e) => setWithSensitivity(e.target.checked)} /> Weight sensitivity analysis</label>
              <label className="mx-check"><input type="checkbox" checked={withRisk} onChange={(e) => setWithRisk(e.target.checked)} /> Risk-aware ranking (advisory)</label>
            </div>

            <button className="mx-btn block" type="submit" disabled={loading}>
              {loading ? <><LoaderCircle className="mx-spin" size={17} /> Optimizing…</> : <><Target size={17} /> Run optimization</>}
            </button>
          </form>
        </div>

        <div className="mx-stack">
          <ErrorBanner message={error} />
          {!data && loading && <div className="mx-card"><Loading text="Running AHP-TOPSIS…" /></div>}
          {data && data.results.length === 0 && (
            <div className="mx-card"><Empty icon={<SlidersHorizontal size={30} />} title="No materials meet these limits" text={`${data.message ?? ""} Relax one of the limits and run again.`} /></div>
          )}

          {data && top && (
            <>
              <div className="mx-card">
                <CardTitle icon={<Target size={18} />} tone="teal" title="Best compromise" subtitle={`${data.profile} · ${data.pool_size.toLocaleString()} feasible records ranked`} />
                <div className="mx-top-pick">
                  <div className="grow">
                    <span className="mx-pill">{top.Material_Category}</span>
                    <h3>{top.Material_Name}</h3>
                    <p>Typical use: {top.Recommended_Application} · record {top.Material_ID}</p>
                  </div>
                  <div className="mx-stats" style={{ flex: 2, minWidth: 260 }}>
                    <div className="mx-stat"><span>TOPSIS closeness</span><strong>{fmt(top.Closeness_Coefficient, 3)}</strong><small>1 = ideal</small></div>
                    <div className="mx-stat"><span>Tensile</span><strong>{fmt(top.Tensile_Strength_MPa, 0)}</strong><small>MPa</small></div>
                    <div className="mx-stat"><span>Density</span><strong>{fmt(top.Density_g_cm3)}</strong><small>g/cm³</small></div>
                    <div className="mx-stat"><span>Cost</span><strong>{fmt(top.Cost_USD_per_kg)}</strong><small>USD/kg</small></div>
                  </div>
                </div>
              </div>

              <div className="mx-card">
                <CardTitle icon={<ChartNoAxesCombined size={18} />} title="TOPSIS ranking" subtitle="One record per material grade. Rate a result to teach the closed-loop proposal below."
                  right={<button type="button" className="mx-btn secondary small" disabled={state.compareIds.length < 2} onClick={() => go("Material Comparison")}>Compare selected ({state.compareIds.length})</button>} />
                {feedbackNote && <div className="mx-note good" style={{ marginBottom: 10 }}>{feedbackNote}</div>}
                <div className="mx-table-wrap">
                  <table className="mx-table">
                    <thead><tr><th>Rank</th><th>Material</th><th>Closeness</th><th className="num">Tensile</th><th className="num">Cost</th><th className="num">Density</th><th>Feedback</th><th>Compare</th></tr></thead>
                    <tbody>
                      {data.results.map((r) => {
                        const selected = state.compareIds.includes(r.Material_ID);
                        const mark = rated[r.Material_Name];
                        return (
                          <tr key={r.Material_ID} className={r.Rank === 1 ? "top" : ""}>
                            <td><span className={`mx-rank ${r.Rank === 1 ? "first" : ""}`} title={`Rank ${r.Pool_Rank} among all ${data.pool_size} feasible records`}>{r.Rank}</span></td>
                            <td><div className="mx-name"><strong>{r.Material_Name}</strong><small>{r.Material_ID} · {r.Material_Category}</small></div></td>
                            <td><div className="mx-score"><ScoreBar value={r.Closeness_Coefficient ?? 0} tone="teal" /><b>{fmt(r.Closeness_Coefficient, 3)}</b></div></td>
                            <td className="num">{fmt(r.Tensile_Strength_MPa, 0)}</td>
                            <td className="num">{fmt(r.Cost_USD_per_kg)}</td>
                            <td className="num">{fmt(r.Density_g_cm3)}</td>
                            <td>
                              <div className="mx-row" style={{ gap: 6 }}>
                                <button type="button" className={`mx-icon-btn ${mark === "accept" ? "on" : ""}`} aria-label={`Accept ${r.Material_Name}`} onClick={() => sendFeedback(r.Material_Name, r.Rank, "accept")}><ThumbsUp size={13} /></button>
                                <button type="button" className={`mx-icon-btn ${mark === "reject" ? "on" : ""}`} aria-label={`Reject ${r.Material_Name}`} onClick={() => sendFeedback(r.Material_Name, r.Rank, "reject")}><ThumbsDown size={13} /></button>
                              </div>
                            </td>
                            <td>
                              <button type="button" className={`mx-icon-btn ${selected ? "on" : ""}`} aria-pressed={selected} aria-label={`Toggle ${r.Material_Name} for comparison`}
                                disabled={!selected && state.compareIds.length >= 5} onClick={() => toggleCompare(r.Material_ID)}>{selected ? <Check size={14} /> : <Plus size={14} />}</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="mx-note" style={{ marginTop: 12 }}>
                  Rank is the position in this shortlist. Because the dataset holds many records of each grade, hovering a rank shows its position among all feasible records.
                </div>
              </div>

              <div className="mx-two">
                <div className="mx-card">
                  <CardTitle icon={<SlidersHorizontal size={18} />} tone="violet" title="Weights used" subtitle={data.ahp ? `AHP consistency ratio ${data.ahp.consistency_ratio.toFixed(4)}` : "Custom weights, normalized"} />
                  <div className="mx-chart" style={{ height: 250 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={CRITERIA.map((c) => ({ name: CRITERIA_LABELS[c], weight: weights[c] * 100 }))} layout="vertical" margin={{ left: 6, right: 22 }}>
                        <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
                        <XAxis type="number" tick={{ fill: "#8993a5", fontSize: 11 }} unit="%" />
                        <YAxis type="category" dataKey="name" width={100} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
                        <Tooltip formatter={(v) => [`${Number(v).toFixed(1)}%`, "Weight"]} />
                        <Bar isAnimationActive={false} dataKey="weight" fill="#7a5ce6" radius={[0, 5, 5, 0]} barSize={13} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="mx-card">
                  <CardTitle icon={<Target size={18} />} title="Why this ranking" subtitle="Weighted normalized value of each criterion for the top pick" />
                  {data.explanation && (
                    <>
                      <p style={{ margin: "0 0 12px", fontSize: 12, lineHeight: 1.7, color: "#3b4960" }}>{data.explanation.summary}</p>
                      {data.explanation.breakdown.map((b) => (
                        <div key={b.Criterion} style={{ marginBottom: 8 }}>
                          <div className="mx-row" style={{ justifyContent: "space-between", fontSize: 11, color: "#4a586e" }}>
                            <span>{CRITERIA_LABELS[b.Criterion]} <small style={{ color: "#a0a9b8" }}>{b.Direction.startsWith("cost") ? "(lower is better)" : ""}</small></span>
                            <b>{b.Weighted_Contribution.toFixed(4)}</b>
                          </div>
                          <ScoreBar value={b.Weighted_Contribution} max={Math.max(...data.explanation!.breakdown.map((x) => x.Weighted_Contribution))} />
                        </div>
                      ))}
                      {data.top_two_comparison && <div className="mx-note" style={{ marginTop: 10 }}>{data.top_two_comparison}</div>}
                      <button type="button" className="mx-link" style={{ marginTop: 10 }} onClick={() => go("Explainable AI")}>Open full explanation</button>
                    </>
                  )}
                </div>
              </div>

              {data.sensitivity && (
                <div className="mx-card">
                  <CardTitle icon={<ShieldCheck size={18} />} tone="teal" title="Weight sensitivity"
                    subtitle={`Each weight is raised and lowered by ${data.sensitivity.levels.map((l) => `${l > 0 ? "+" : ""}${l * 100}%`).join(", ")} (others re-normalized)`} />
                  <div className="mx-stats" style={{ marginBottom: 14 }}>
                    <div className="mx-stat"><span>Top grade stays first</span><strong>{(data.sensitivity.grade_stability_rate * 100).toFixed(0)}%</strong><small>of {data.sensitivity.rows.length} scenarios</small></div>
                    <div className="mx-stat"><span>Baseline top grade</span><strong style={{ fontSize: 14 }}>{data.sensitivity.baseline_top1_name}</strong><small>record-level stability {(data.sensitivity.record_stability_rate * 100).toFixed(0)}%</small></div>
                  </div>
                  <div className="mx-table-wrap">
                    <table className="mx-table" style={{ minWidth: 520 }}>
                      <thead><tr><th>Criterion weight</th>{data.sensitivity.levels.map((l) => <th key={l} className="num">{l > 0 ? "+" : ""}{(l * 100).toFixed(0)}%</th>)}</tr></thead>
                      <tbody>
                        {CRITERIA.map((c) => (
                          <tr key={c}>
                            <td>{CRITERIA_LABELS[c]}</td>
                            {data.sensitivity!.levels.map((l) => {
                              const cell = data.sensitivity!.rows.find((r) => r.Criterion === c && Math.abs(r.Perturbation_Pct - l) < 1e-9);
                              return <td key={l} className={`mx-heat ${cell?.Grade_Changed ? "diff" : "same"}`}>{cell?.Grade_Changed ? cell.New_Top1_Name : "unchanged"}</td>;
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mx-note" style={{ marginTop: 12 }}>
                    Changes are judged by material grade. The dataset contains many near-identical records per grade, so a switch between two records of the same grade is not counted as a different recommendation.
                  </div>
                </div>
              )}

              {data.risk_aware && (
                <div className="mx-card">
                  <CardTitle icon={<TriangleAlert size={18} />} tone="orange" title="Risk-aware check (advisory)" subtitle="Re-ranks using lower-bound strength predictions" />
                  <div className={`mx-note ${data.risk_aware.top1_grade_changed ? "warn" : "good"}`} style={{ marginBottom: 12 }}>
                    {data.risk_aware.top1_grade_changed
                      ? `With conservative strength estimates the top grade changes from ${data.risk_aware.primary_top1_name} to ${data.risk_aware.risk_top1_name}. Treat the primary pick with extra care.`
                      : `The top grade stays ${data.risk_aware.primary_top1_name} when conservative strength estimates are used.`}
                  </div>
                  <div className="mx-table-wrap">
                    <table className="mx-table" style={{ minWidth: 380 }}>
                      <thead><tr><th>Rank</th><th>Material</th><th>Closeness</th></tr></thead>
                      <tbody>{data.risk_aware.shortlist.map((r) => (
                        <tr key={r.Material_ID}><td><span className={`mx-rank ${r.Rank === 1 ? "first" : ""}`}>{r.Rank}</span></td><td>{r.Material_Name}</td><td>{fmt(r.Closeness_Coefficient, 4)}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                  <p className="mx-muted" style={{ marginBottom: 0 }}>{data.risk_aware.note}</p>
                </div>
              )}

              <div className="mx-card">
                <CardTitle icon={<Repeat size={18} />} tone="violet" title="Learn from feedback" subtitle="Accepted and rejected materials can nudge the weights. Nothing is applied automatically." />
                <div className="mx-stats" style={{ marginBottom: 12 }}>
                  <div className="mx-stat"><span>Ratings recorded</span><strong>{feedback?.total ?? 0}</strong><small>saved to outputs/feedback_log.csv</small></div>
                  <div className="mx-stat"><span>Accepted</span><strong>{feedback?.accepted ?? 0}</strong></div>
                  <div className="mx-stat"><span>Rejected</span><strong>{feedback?.rejected ?? 0}</strong></div>
                </div>
                <button type="button" className="mx-btn secondary" onClick={proposeWeights} disabled={loopBusy}>{loopBusy ? "Calculating…" : "Propose weight adjustment"}</button>
                {loop && (
                  <div style={{ marginTop: 14 }}>
                    <div className={`mx-note ${loop.changed ? "" : "warn"}`}>{loop.explanation}</div>
                    {loop.changed && (
                      <>
                        <div className="mx-table-wrap" style={{ marginTop: 12 }}>
                          <table className="mx-table" style={{ minWidth: 420 }}>
                            <thead><tr><th>Criterion</th><th className="num">Current</th><th className="num">Proposed</th><th className="num">Change</th></tr></thead>
                            <tbody>{CRITERIA.map((c) => {
                              const d = (loop.proposed_weights[c] - loop.current_weights[c]) * 100;
                              return <tr key={c}><td>{CRITERIA_LABELS[c]}</td><td className="num">{(loop.current_weights[c] * 100).toFixed(1)}%</td><td className="num">{(loop.proposed_weights[c] * 100).toFixed(1)}%</td>
                                <td className={`num mx-delta ${d > 0.005 ? "up" : d < -0.005 ? "down" : ""}`}>{d > 0 ? "+" : ""}{d.toFixed(2)} pts</td></tr>;
                            })}</tbody>
                          </table>
                        </div>
                        <button type="button" className="mx-btn good small" style={{ marginTop: 12 }} onClick={applyProposal}>Apply as custom weights and re-run</button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
