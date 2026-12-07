import { useCallback, useEffect, useRef, useState } from "react";
import { Layers3, SlidersHorizontal, Target, LoaderCircle, GitCompareArrows, Plus, Check, RotateCcw } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { apiPost } from "./api";
import { useDatasetSummary } from "./hooks";
import { CardTitle, ConstraintsForm, Empty, ErrorBanner, Loading, PageHeading, ScoreBar, WeightSliders } from "./shared";
import { DEFAULT_REC_WEIGHTS, fmt, toConstraintPayload, toWeightPayload } from "./types";
import type { RecommendResponse, Workspace } from "./types";

export default function MaterialRecommendation({ workspace }: { workspace: Workspace }) {
  const { state, update, go } = workspace;
  const summary = useDatasetSummary();
  const [data, setData] = useState<RecommendResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const run = useCallback(async () => {
    const id = ++requestId.current;
    setError("");
    setLoading(true);
    try {
      const constraints = toConstraintPayload(state.constraints);
      const total = Object.values(state.recWeights).reduce((a, b) => a + b, 0);
      if (total <= 0) throw new Error("Set at least one criterion weight above zero.");
      const response = await apiPost<RecommendResponse>("/api/recommend", {
        constraints,
        weights: toWeightPayload(state.recWeights),
      });
      if (id === requestId.current) setData(response);
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : "Recommendation failed.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [state.constraints, state.recWeights]);

  // Run once with the current workspace settings when the page opens.
  useEffect(() => {
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleCompare = (id: string) => {
    const ids = state.compareIds;
    if (ids.includes(id)) update({ compareIds: ids.filter((x) => x !== id) });
    else if (ids.length < 5) update({ compareIds: [...ids, id] });
  };

  const top = data?.results[0];

  return (
    <div className="mx-page">
      <PageHeading
        icon={<Layers3 size={14} />}
        eyebrow="DECISION SUPPORT"
        title="Material"
        accent="Recommendation"
        subtitle="Set your engineering limits and priorities. Materials that meet every limit are ranked by a weighted, normalized score across strength, cost, weight, machinability and sustainability."
      />

      <div className="mx-layout">
        <div className="mx-stack">
          <form className="mx-card" onSubmit={(e) => { e.preventDefault(); void run(); }}>
            <CardTitle icon={<SlidersHorizontal size={18} />} title="Engineering limits" subtitle="Leave a field empty for no limit" />
            <ConstraintsForm value={state.constraints} onChange={(constraints) => update({ constraints })} summary={summary} />

            <div className="mx-sub">Criteria priorities</div>
            <WeightSliders weights={state.recWeights} onChange={(recWeights) => update({ recWeights })} />
            <div className="mx-row" style={{ marginTop: 10 }}>
              <button type="button" className="mx-btn secondary small" onClick={() => update({ recWeights: DEFAULT_REC_WEIGHTS })}>
                <RotateCcw size={13} /> Reset priorities
              </button>
            </div>

            <button className="mx-btn block" type="submit" disabled={loading}>
              {loading ? <><LoaderCircle className="mx-spin" size={17} /> Ranking…</> : <><Target size={17} /> Find materials</>}
            </button>
          </form>
        </div>

        <div className="mx-stack">
          <ErrorBanner message={error} />
          {!data && loading && <div className="mx-card"><Loading text="Ranking materials from the dataset…" /></div>}

          {data && data.results.length === 0 && (
            <div className="mx-card">
              <Empty icon={<Layers3 size={30} />} title="No materials meet these limits"
                text={`${data.message ?? "No materials satisfy the constraints."} Relax one of the limits and try again.`} />
            </div>
          )}

          {data && top && (
            <>
              <div className="mx-card">
                <CardTitle icon={<Target size={18} />} tone="teal" title="Top recommendation"
                  subtitle={`${data.feasible_count.toLocaleString()} of ${data.total_records.toLocaleString()} dataset records meet your limits`} />
                <div className="mx-top-pick">
                  <div className="grow">
                    <span className="mx-pill">{top.Material_Category}</span>
                    <h3>{top.Material_Name}</h3>
                    <p>Typical use: {top.Recommended_Application} · record {top.Material_ID}</p>
                  </div>
                  <div className="mx-stats" style={{ flex: 2, minWidth: 260 }}>
                    <div className="mx-stat"><span>Match score</span><strong>{fmt(top.Match_Score, 1)}</strong><small>out of 100</small></div>
                    <div className="mx-stat"><span>Tensile</span><strong>{fmt(top.Tensile_Strength_MPa, 0)}</strong><small>MPa</small></div>
                    <div className="mx-stat"><span>Density</span><strong>{fmt(top.Density_g_cm3)}</strong><small>g/cm³</small></div>
                    <div className="mx-stat"><span>Cost</span><strong>{fmt(top.Cost_USD_per_kg)}</strong><small>USD/kg</small></div>
                  </div>
                </div>
              </div>

              <div className="mx-card">
                <CardTitle icon={<Layers3 size={18} />} title="Ranked shortlist"
                  subtitle="One record per material grade, best match first"
                  right={
                    <button type="button" className="mx-btn secondary small" disabled={state.compareIds.length < 2} onClick={() => go("Material Comparison")}>
                      <GitCompareArrows size={14} /> Compare selected ({state.compareIds.length})
                    </button>
                  } />
                <div className="mx-table-wrap">
                  <table className="mx-table">
                    <thead>
                      <tr><th>Rank</th><th>Material</th><th>Match score</th><th className="num">Tensile (MPa)</th><th className="num">Yield (MPa)</th><th className="num">Density (g/cm³)</th><th className="num">Cost (USD/kg)</th><th className="num">Sustain.</th><th>Compare</th></tr>
                    </thead>
                    <tbody>
                      {data.results.map((row) => {
                        const selected = state.compareIds.includes(row.Material_ID);
                        return (
                          <tr key={row.Material_ID} className={row.Rank === 1 ? "top" : ""}>
                            <td><span className={`mx-rank ${row.Rank === 1 ? "first" : ""}`}>{row.Rank}</span></td>
                            <td><div className="mx-name"><strong>{row.Material_Name} <span className="mx-pill" style={{ marginLeft: 4 }}>{row.Material_Category}</span></strong><small>{row.Material_ID} · {row.Recommended_Application}</small></div></td>
                            <td><div className="mx-score"><ScoreBar value={row.Match_Score ?? 0} max={100} /><b>{fmt(row.Match_Score, 1)}</b></div></td>
                            <td className="num">{fmt(row.Tensile_Strength_MPa, 0)}</td>
                            <td className="num">{fmt(row.Yield_Strength_MPa, 0)}</td>
                            <td className="num">{fmt(row.Density_g_cm3)}</td>
                            <td className="num">{fmt(row.Cost_USD_per_kg)}</td>
                            <td className="num">{fmt(row.Sustainability_Score_0to100, 0)}</td>
                            <td>
                              <button type="button" className={`mx-icon-btn ${selected ? "on" : ""}`}
                                aria-pressed={selected} aria-label={selected ? `Remove ${row.Material_Name} from comparison` : `Add ${row.Material_Name} to comparison`}
                                disabled={!selected && state.compareIds.length >= 5} onClick={() => toggleCompare(row.Material_ID)}>
                                {selected ? <Check size={14} /> : <Plus size={14} />}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mx-card">
                <CardTitle icon={<Target size={18} />} tone="violet" title="Match score by material" subtitle="Scores are relative to the materials that passed your limits" />
                <div className="mx-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.results.map((r) => ({ name: r.Material_Name, score: r.Match_Score }))} layout="vertical" margin={{ left: 10, right: 24 }}>
                      <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
                      <XAxis type="number" domain={[0, 100]} tick={{ fill: "#8993a5", fontSize: 11 }} />
                      <YAxis type="category" dataKey="name" width={190} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(v) => [Number(v).toFixed(1), "Match score"]} />
                      <Bar isAnimationActive={false} dataKey="score" fill="#3979ee" radius={[0, 5, 5, 0]} barSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mx-note">
                  Match score = weighted sum of min-max normalized criteria among the feasible records (cost and density inverted), scaled to 100. Weights used: {Object.entries(data.weights).map(([k, v]) => `${k.replace(/_.*/, "")} ${(v * 100).toFixed(0)}%`).join(", ")}.
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
