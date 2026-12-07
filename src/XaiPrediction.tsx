import { useEffect, useState } from "react";
import { BrainCircuit, LoaderCircle, Search, ShieldCheck } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell, ReferenceLine } from "recharts";
import { apiGet, apiPost } from "./api";
import { useMaterialIndex } from "./hooks";
import { CardTitle, Empty, ErrorBanner, MaterialSearch } from "./shared";
import { fmt } from "./types";
import type { ExplainPredictionResponse, MaterialIndexItem } from "./types";

type Options = { Material_Category: string[]; Corrosion_Resistance: string[]; Recyclability: string[] };
type Loaded = { Material_ID: string; Material_Name: string; features: Record<string, number | string>; actual: Record<string, number> };

const NUMERIC = [
  { name: "Density_g_cm3", label: "Density", unit: "g/cm³", step: "0.01" },
  { name: "Melting_Point_C", label: "Melting point", unit: "°C", step: "1" },
  { name: "Max_Service_Temp_C", label: "Max service temperature", unit: "°C", step: "1" },
  { name: "Cost_USD_per_kg", label: "Cost", unit: "USD/kg", step: "0.01" },
  { name: "Machinability_Index_1to10", label: "Machinability", unit: "1–10", step: "0.1" },
  { name: "Sustainability_Score_0to100", label: "Sustainability", unit: "0–100", step: "1" },
];

export default function XaiPrediction() {
  const { materials } = useMaterialIndex();
  const [options, setOptions] = useState<Options | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [result, setResult] = useState<ExplainPredictionResponse | null>(null);
  const [target, setTarget] = useState("Tensile_Strength_MPa");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fill = (features: Record<string, number | string>) =>
    setForm(Object.fromEntries(Object.entries(features).map(([k, v]) => [k, String(v)])));

  useEffect(() => {
    apiGet<Options>("/api/options").then(async (o) => {
      setOptions(o);
      // Start from a real dataset record so the form is never filled with invented values.
      try {
        const first = await apiGet<Loaded>("/api/materials/MAT0714");
        setLoaded(first); fill(first.features);
      } catch { /* user can pick a material manually */ }
    }).catch((e: Error) => setError(e.message));
  }, []);

  const pick = async (item: MaterialIndexItem) => {
    setError("");
    try {
      const data = await apiGet<Loaded>(`/api/materials/${item.Material_ID}`);
      setLoaded(data); fill(data.features); setResult(null);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load the material."); }
  };

  const explain = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      const payload: Record<string, number | string> = { ...form };
      for (const f of NUMERIC) {
        const n = Number(form[f.name]);
        if (form[f.name] === "" || !Number.isFinite(n)) throw new Error(`Enter a valid value for ${f.label}.`);
        payload[f.name] = n;
      }
      setResult(await apiPost<ExplainPredictionResponse>("/api/explain/prediction", payload));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Explanation failed.");
    } finally { setBusy(false); }
  };

  const set = (name: string, value: string) => { setForm((f) => ({ ...f, [name]: value })); setResult(null); };
  const t = result?.targets[target];
  const actual = loaded?.actual?.[target];
  const edited = loaded && Object.entries(loaded.features).some(([k, v]) => String(v) !== form[k]);

  return (
    <div className="mx-layout">
      <form className="mx-card" onSubmit={explain}>
        <CardTitle icon={<BrainCircuit size={18} />} title="Material to explain" subtitle="Start from a dataset record, then adjust any value" />
        <MaterialSearch materials={materials} onPick={pick} placeholder="Load a dataset material…" />
        {loaded && <p className="mx-muted" style={{ margin: "8px 0 14px" }}>Loaded {loaded.Material_Name} ({loaded.Material_ID}){edited ? " — values edited" : ""}</p>}
        {options && form.Material_Category !== undefined && (
          <div className="mx-fields">
            <label className="mx-field"><span>Material category</span>
              <select value={form.Material_Category} onChange={(e) => set("Material_Category", e.target.value)}>{options.Material_Category.map((o) => <option key={o}>{o}</option>)}</select></label>
            {NUMERIC.map((f) => (
              <label className="mx-field" key={f.name}><span>{f.label} <small>({f.unit})</small></span>
                <input type="number" step={f.step} required value={form[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)} /></label>
            ))}
            <label className="mx-field"><span>Corrosion resistance</span>
              <select value={form.Corrosion_Resistance} onChange={(e) => set("Corrosion_Resistance", e.target.value)}>{options.Corrosion_Resistance.map((o) => <option key={o}>{o}</option>)}</select></label>
            <label className="mx-field"><span>Recyclability</span>
              <select value={form.Recyclability} onChange={(e) => set("Recyclability", e.target.value)}>{options.Recyclability.map((o) => <option key={o}>{o}</option>)}</select></label>
          </div>
        )}
        <div style={{ marginTop: 14 }}><ErrorBanner message={error} /></div>
        <button className="mx-btn block" type="submit" disabled={busy || !options || form.Material_Category === undefined}>
          {busy ? <><LoaderCircle className="mx-spin" size={17} /> Explaining…</> : <><Search size={17} /> Explain prediction</>}
        </button>
      </form>

      <div className="mx-stack">
        {!result && (
          <div className="mx-card"><Empty icon={<BrainCircuit size={30} />} title="Explanations appear here"
            text="Each property is predicted by the best model for that property. SHAP shows how much every input pushed the prediction above or below the dataset's typical value." /></div>
        )}
        {result && t && (
          <>
            <div className="mx-card">
              <CardTitle icon={<BrainCircuit size={18} />} title="Predicted properties" subtitle="Select a property to see what drives it" />
              <div className="mx-stats">
                {Object.entries(result.targets).map(([key, v]) => (
                  <button key={key} type="button" className="mx-stat" aria-pressed={key === target}
                    onClick={() => setTarget(key)} style={{ textAlign: "left", cursor: "pointer", borderColor: key === target ? "#3979ee" : undefined, background: key === target ? "#f4f8ff" : undefined }}>
                    <span>{v.label}</span><strong>{fmt(v.prediction, 1)}</strong><small>{v.unit} · {v.model}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="mx-card">
              <CardTitle icon={<Search size={18} />} tone="violet" title={`What drives ${t.label}`}
                subtitle={`Typical value ${fmt(t.base_value, 1)} ${t.unit} → predicted ${fmt(t.prediction, 1)} ${t.unit}`} />
              <div className="mx-chart" style={{ height: 330 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={t.contributions.map((c) => ({ name: `${c.label} = ${typeof c.value === "number" ? fmt(c.value, 2) : c.value}`, phi: Number(c.phi.toFixed(3)) }))}
                    layout="vertical" margin={{ left: 10, right: 24 }}>
                    <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
                    <XAxis type="number" tick={{ fill: "#8993a5", fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={210} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
                    <ReferenceLine x={0} stroke="#9aa6ba" />
                    <Tooltip formatter={(v) => [`${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(2)} ${t.unit}`, "Effect on prediction"]} />
                    <Bar isAnimationActive={false} dataKey="phi" barSize={14} radius={3}>
                      {t.contributions.map((c) => <Cell key={c.feature} fill={c.phi >= 0 ? "#3979ee" : "#d0524a"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mx-row" style={{ fontSize: 11, color: "#6a7789", margin: "4px 0 10px" }}>
                <span className="mx-pill good">Blue raises the prediction</span><span className="mx-pill bad">Red lowers it</span>
                <span>Contributions add up to the prediction (check error {t.additivity_error.toExponential(1)})</span>
              </div>
              <div className="mx-note">{result.method.name}. Reference points: {result.method.background} Explains {result.method.explains}.</div>
            </div>

            <div className="mx-card">
              <CardTitle icon={<ShieldCheck size={18} />} tone="orange" title="How much to trust it" subtitle={`${t.label} · ${t.model} model`} />
              <div className="mx-stats">
                <div className="mx-stat"><span>Prediction</span><strong>{fmt(t.prediction, 1)}</strong><small>{t.unit}</small></div>
                <div className="mx-stat"><span>Random Forest tree spread</span><strong style={{ fontSize: 16 }}>{fmt(t.random_forest_spread.lower_p5, 1)} – {fmt(t.random_forest_spread.upper_p95, 1)}</strong><small>5th–95th percentile, {t.unit}</small></div>
                <div className="mx-stat"><span>Typical test error (RMSE)</span><strong>±{fmt(t.held_out_rmse_random_forest, 1)}</strong><small>{t.unit}, Random Forest, held-out data</small></div>
                {actual !== undefined && !edited && <div className="mx-stat"><span>Recorded in dataset</span><strong>{fmt(actual, 1)}</strong><small>{t.unit} · {loaded?.Material_Name}</small></div>}
              </div>
              <div className="mx-note" style={{ marginTop: 12 }}>{result.method.uncertainty_note}</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
