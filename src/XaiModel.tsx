import { useEffect, useState } from "react";
import { ShieldCheck, ChartNoAxesCombined } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { apiGet } from "./api";
import { CardTitle, ErrorBanner, Loading, Tabs } from "./shared";
import { fmt } from "./types";
import type { ExplainModelResponse } from "./types";

export default function XaiModel() {
  const [data, setData] = useState<ExplainModelResponse | null>(null);
  const [error, setError] = useState("");
  const [target, setTarget] = useState("Tensile_Strength_MPa");
  const [family, setFamily] = useState<"RandomForest" | "GradientBoosting">("RandomForest");

  useEffect(() => { apiGet<ExplainModelResponse>("/api/explain/model").then(setData).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <ErrorBanner message={error} />;
  if (!data) return <div className="mx-card"><Loading text="Loading model details…" /></div>;

  const targets = Object.keys(data.selected_models);
  const importance = Object.entries(data.feature_importance[family][target])
    .map(([k, v]) => ({ name: data.feature_labels[k], value: Number((v * 100).toFixed(2)) }))
    .sort((a, b) => b.value - a.value);
  const models = Object.keys(data.metrics);

  return (
    <div className="mx-stack">
      <div className="mx-card">
        <CardTitle icon={<ShieldCheck size={18} />} tone="teal" title="Which model predicts each property"
          subtitle={`EMSI score blends R² (${data.emsi_metric_weights.R2}), MAE (${data.emsi_metric_weights.MAE}) and RMSE (${data.emsi_metric_weights.RMSE}); the highest-scoring model is used per property`} />
        <div className="mx-table-wrap">
          <table className="mx-table">
            <thead><tr><th>Property</th>{models.map((m) => <th key={m} className="num">{m} R² / RMSE</th>)}<th>Selected model</th></tr></thead>
            <tbody>
              {targets.map((t) => (
                <tr key={t}>
                  <td>{data.target_labels[t].label} <small style={{ color: "#98a1b0" }}>({data.target_labels[t].unit})</small></td>
                  {models.map((m) => (
                    <td key={m} className={`num ${data.selected_models[t] === m ? "best" : ""}`}>
                      {data.metrics[m][t].R2.toFixed(4)} / {fmt(data.metrics[m][t].RMSE, 2)}
                      <div style={{ fontSize: 10, color: "#98a1b0", fontWeight: 400 }}>EMSI {data.emsi_scores[t][m].toFixed(2)}</div>
                    </td>
                  ))}
                  <td><span className="mx-pill good">{data.selected_models[t]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mx-note" style={{ marginTop: 12 }}>All metrics are from the held-out test split recorded in outputs/model_metrics.json when the models were trained.</div>
      </div>

      <div className="mx-card">
        <CardTitle icon={<ChartNoAxesCombined size={18} />} title="What the models rely on" subtitle="Global feature importance (share of total) per property"
          right={<div className="mx-seg">{(["RandomForest", "GradientBoosting"] as const).map((f) => <button key={f} className={family === f ? "active" : ""} onClick={() => setFamily(f)}>{f === "RandomForest" ? "Random Forest" : "Gradient Boosting"}</button>)}</div>} />
        <Tabs value={target} onChange={setTarget} tabs={targets.map((t) => ({ id: t, label: data.target_labels[t].label }))} />
        <div className="mx-chart" style={{ height: 300, marginTop: 14 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={importance} layout="vertical" margin={{ left: 10, right: 24 }}>
              <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
              <XAxis type="number" unit="%" tick={{ fill: "#8993a5", fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={160} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip formatter={(v) => [`${Number(v).toFixed(1)}%`, "Importance"]} />
              <Bar isAnimationActive={false} dataKey="value" fill="#19b6a0" radius={[0, 5, 5, 0]} barSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="mx-note">Importance describes the whole model, not one prediction; use the Property prediction tab to see why an individual value was predicted. The neural network (ANN-MLP) has no built-in importances and is explained through SHAP only when it is the selected model.</div>
      </div>
    </div>
  );
}
