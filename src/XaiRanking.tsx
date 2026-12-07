import { useCallback, useEffect, useRef, useState } from "react";
import { Target, Layers3 } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import { apiPost } from "./api";
import { CardTitle, Empty, ErrorBanner, Loading, ScoreBar } from "./shared";
import { CRITERIA, CRITERIA_LABELS, fmt, toConstraintPayload, toWeightPayload } from "./types";
import type { OptimizeResponse, Workspace } from "./types";

const COLORS = ["#3979ee", "#5aa0f2", "#19b6a0", "#7a5ce6", "#e0841f", "#d0524a", "#98a1b0"];

export default function XaiRanking({ workspace }: { workspace: Workspace }) {
  const { state, go } = workspace;
  const [data, setData] = useState<OptimizeResponse | null>(null);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async (materialId?: string) => {
    const id = ++requestId.current;
    setLoading(true); setError("");
    try {
      const r = await apiPost<OptimizeResponse>("/api/ahp-topsis/run", {
        constraints: toConstraintPayload(state.constraints),
        mode: state.ahpMode, profile: state.profile,
        custom_weights: state.ahpMode === "custom" ? toWeightPayload(state.customWeights) : null,
        include_sensitivity: false, include_risk: false, explain_material_id: materialId ?? null,
      });
      if (id === requestId.current) setData(r);
    } catch (err) {
      if (id === requestId.current) setError(err instanceof Error ? err.message : "Could not load the explanation.");
    } finally { if (id === requestId.current) setLoading(false); }
  }, [state.constraints, state.ahpMode, state.profile, state.customWeights]);

  useEffect(() => { void load(undefined); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const ex = data?.explanation;
  const stacked = data?.explanations_topn?.map((e) => ({
    name: e.Material_Name,
    ...Object.fromEntries(e.breakdown.map((b) => [b.Criterion, Number(b.Weighted_Contribution.toFixed(5))])),
  }));

  return (
    <div className="mx-stack">
      <div className="mx-note">
        Explaining the AHP-TOPSIS ranking for <b>{data?.profile ?? state.profile}</b> with the limits set in the Optimization module.{" "}
        <button className="mx-link" onClick={() => go("AHP-TOPSIS Optimization")}>Change settings</button>
      </div>
      <ErrorBanner message={error} />
      {loading && !data && <div className="mx-card"><Loading text="Explaining the ranking…" /></div>}
      {data && data.results.length === 0 && <div className="mx-card"><Empty icon={<Layers3 size={30} />} title="No materials meet these limits" text="Relax the limits in AHP-TOPSIS Optimization to see an explanation." /></div>}

      {data && ex && (
        <>
          <div className="mx-card">
            <CardTitle icon={<Target size={18} />} title="Explain a ranked material" subtitle="Choose any material in the shortlist" />
            <label className="mx-field" style={{ maxWidth: 420 }}>
              <span>Material</span>
              <select value={selected ?? ex.Material_ID} onChange={(e) => { setSelected(e.target.value); void load(e.target.value); }}>
                {data.results.map((r) => <option key={r.Material_ID} value={r.Material_ID}>#{r.Rank} {r.Material_Name} ({r.Material_ID})</option>)}
              </select>
            </label>
            <p style={{ fontSize: 13, lineHeight: 1.7, color: "#2b384e", margin: "14px 0 6px" }}>
              {ex.rank ? <b>Rank {ex.rank}. </b> : null}{ex.summary}
            </p>
            <div className="mx-table-wrap" style={{ marginTop: 10 }}>
              <table className="mx-table" style={{ minWidth: 520 }}>
                <thead><tr><th>Criterion</th><th>Direction</th><th className="num">Weight</th><th className="num">Normalized value</th><th>Weighted value</th></tr></thead>
                <tbody>
                  {ex.breakdown.map((b) => (
                    <tr key={b.Criterion}>
                      <td>{CRITERIA_LABELS[b.Criterion]}</td>
                      <td><span className={`mx-pill ${b.Direction.startsWith("cost") ? "warn" : "good"}`}>{b.Direction.startsWith("cost") ? "lower is better" : "higher is better"}</span></td>
                      <td className="num">{(b.Weight * 100).toFixed(1)}%</td>
                      <td className="num">{fmt(b.Normalized_Value, 4)}</td>
                      <td><div className="mx-score"><ScoreBar value={b.Weighted_Contribution} max={Math.max(...ex.breakdown.map((x) => x.Weighted_Contribution))} /><b>{b.Weighted_Contribution.toFixed(4)}</b></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mx-note" style={{ marginTop: 12 }}>
              Weighted value = criterion weight × vector-normalized value, the quantity TOPSIS measures distances on. For cost criteria (cost, density) a smaller weighted value is better, so a small bar there helps the material.
            </div>
            {data.top_two_comparison && <div className="mx-note good" style={{ marginTop: 10 }}>{data.top_two_comparison}</div>}
          </div>

          {stacked && stacked.length > 1 && (
            <div className="mx-card">
              <CardTitle icon={<Layers3 size={18} />} tone="violet" title="Top materials side by side" subtitle="Weighted normalized value per criterion" />
              <div className="mx-chart" style={{ height: 300 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stacked} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
                    <XAxis type="number" tick={{ fill: "#8993a5", fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={190} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip formatter={(v) => Number(v).toFixed(4)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {CRITERIA.map((c, i) => <Bar isAnimationActive={false} key={c} dataKey={c} name={CRITERIA_LABELS[c]} stackId="a" fill={COLORS[i]} barSize={18} />)}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
