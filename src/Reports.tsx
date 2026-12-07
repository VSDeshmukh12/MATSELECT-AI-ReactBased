import { useState } from "react";
import { FileText, Download, Eye, LoaderCircle, GitCompareArrows, X } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { apiPost, apiPostBlob } from "./api";
import { useMaterialIndex } from "./hooks";
import { CardTitle, Empty, ErrorBanner, Loading, PageHeading } from "./shared";
import { toConstraintPayload, toWeightPayload } from "./types";
import type { ReportBlock, ReportData, Workspace } from "./types";

const SECTIONS = [
  { id: "dataset", label: "Dataset overview", hint: "Records, categories and averages" },
  { id: "models", label: "Property prediction models", hint: "Held-out metrics and EMSI-selected models" },
  { id: "recommendation", label: "Material recommendation", hint: "Weighted ranking for your limits and priorities" },
  { id: "ahp_topsis", label: "AHP-TOPSIS optimization", hint: "Profile weights, ranking, sensitivity, risk check" },
  { id: "comparison", label: "Material comparison", hint: "Needs at least two selected materials" },
  { id: "explainability", label: "Explainable AI", hint: "Feature importances and ranking drivers" },
];

function Block({ block }: { block: ReportBlock }) {
  switch (block.type) {
    case "paragraph": return <p>{block.text}</p>;
    case "bullets": return <ul>{block.items.map((i) => <li key={i}>{i}</li>)}</ul>;
    case "kv":
      return <div className="mx-table-wrap" style={{ maxWidth: 520, marginBottom: 12 }}><table className="mx-table" style={{ minWidth: 0 }}><tbody>
        {block.items.map(([k, v]) => <tr key={k}><td style={{ color: "#6a7789" }}>{k}</td><td><b>{v}</b></td></tr>)}</tbody></table></div>;
    case "table":
      return <>
        {block.caption && <div className="mx-report-caption">{block.caption}</div>}
        <div className="mx-table-wrap" style={{ marginBottom: 12 }}><table className="mx-table"><thead><tr>{block.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{block.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table></div>
      </>;
    case "bars": {
      const data = block.labels.map((l, i) => ({ name: l, value: block.values[i] }));
      return <>
        {block.title && <div className="mx-report-caption">{block.title}</div>}
        <div className="mx-chart" style={{ height: Math.max(140, data.length * 34 + 40) }}>
          <ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{ left: 10, right: 24 }}>
            <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#edf0f5" />
            <XAxis type="number" tick={{ fill: "#8993a5", fontSize: 11 }} />
            <YAxis type="category" dataKey="name" width={190} tick={{ fill: "#4a586e", fontSize: 11 }} tickLine={false} axisLine={false} />
            <Tooltip /><Bar isAnimationActive={false} dataKey="value" fill="#3979ee" radius={[0, 5, 5, 0]} barSize={14} /></BarChart></ResponsiveContainer>
        </div>
      </>;
    }
  }
}

export default function Reports({ workspace }: { workspace: Workspace }) {
  const { state, update, go } = workspace;
  const { materials } = useMaterialIndex();
  const [title, setTitle] = useState("MATSELECT AI Engineering Analysis Report");
  const [sections, setSections] = useState<string[]>(SECTIONS.map((s) => s.id));
  const [report, setReport] = useState<ReportData | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "pdf">("");
  const [error, setError] = useState("");

  const toggle = (id: string) => { setSections((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])); setReport(null); };
  const nameOf = (id: string) => materials.find((m) => m.Material_ID === id)?.Material_Name ?? id;

  const requestBody = () => ({
    title: title.trim() || "MATSELECT AI Engineering Analysis Report",
    sections,
    constraints: toConstraintPayload(state.constraints),
    weights: toWeightPayload(state.recWeights),
    mode: state.ahpMode,
    profile: state.profile,
    custom_weights: state.ahpMode === "custom" ? toWeightPayload(state.customWeights) : null,
    material_ids: state.compareIds,
  });

  const preview = async () => {
    setError(""); setBusy("preview");
    try { setReport(await apiPost<ReportData>("/api/reports/preview", requestBody())); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not build the report."); }
    finally { setBusy(""); }
  };

  const download = async () => {
    setError(""); setBusy("pdf");
    try {
      const blob = await apiPostBlob("/api/reports/pdf", requestBody());
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "MATSELECT_AI_Report.pdf";
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create the PDF."); }
    finally { setBusy(""); }
  };

  const c = state.constraints;
  const limitText = [
    c.min_tensile && `tensile ≥ ${c.min_tensile} MPa`, c.min_yield && `yield ≥ ${c.min_yield} MPa`,
    c.min_temp_capability && `service temp ≥ ${c.min_temp_capability} °C`, c.max_cost && `cost ≤ ${c.max_cost} USD/kg`,
    c.max_density && `density ≤ ${c.max_density} g/cm³`,
  ].filter(Boolean).join(", ") || "no limits";

  return (
    <div className="mx-page">
      <PageHeading icon={<FileText size={14} />} eyebrow="DOCUMENTATION" title="Engineering" accent="Reports"
        subtitle="Build a report from the results of every module, using the limits, priorities and materials you have set. Preview it here or download it as a PDF." />

      <div className="mx-layout">
        <div className="mx-stack">
          <div className="mx-card">
            <CardTitle icon={<FileText size={18} />} title="Report contents" subtitle="Choose what to include" />
            <label className="mx-field" style={{ marginBottom: 14 }}><span>Report title</span>
              <input value={title} maxLength={140} onChange={(e) => { setTitle(e.target.value); setReport(null); }} /></label>
            <div className="mx-check-list">
              {SECTIONS.map((s) => (
                <label className="mx-check" key={s.id}>
                  <input type="checkbox" checked={sections.includes(s.id)} onChange={() => toggle(s.id)} />
                  <span><b style={{ fontWeight: 600 }}>{s.label}</b><br /><small style={{ color: "#98a1b0" }}>{s.hint}</small></span>
                </label>
              ))}
            </div>
          </div>

          <div className="mx-card">
            <CardTitle icon={<GitCompareArrows size={18} />} tone="violet" title="Settings used" subtitle="Taken from the other modules" />
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "8px 14px", fontSize: 12 }}>
              <dt style={{ color: "#8a94a5" }}>Limits</dt><dd style={{ margin: 0 }}>{limitText} · shortlist {c.top_n || 10}</dd>
              <dt style={{ color: "#8a94a5" }}>Weights</dt><dd style={{ margin: 0 }}>{state.ahpMode === "custom" ? "Custom weights" : `${state.profile} profile (AHP)`}</dd>
            </dl>
            <div className="mx-row" style={{ marginTop: 10 }}>
              <button className="mx-link" onClick={() => go("Material Recommendation")}>Edit limits and priorities</button>
              <button className="mx-link" onClick={() => go("AHP-TOPSIS Optimization")}>Edit profile</button>
            </div>
            <div className="mx-sub">Materials to compare</div>
            {state.compareIds.length === 0 ? (
              <div className={`mx-note ${sections.includes("comparison") ? "warn" : ""}`}>
                None selected. <button className="mx-link" onClick={() => go("Material Comparison")}>Choose materials</button> to include a comparison.
              </div>
            ) : (
              <div className="mx-chips">{state.compareIds.map((id) => (
                <span className="mx-chip" key={id}>{nameOf(id)}<button aria-label={`Remove ${id}`} onClick={() => { update({ compareIds: state.compareIds.filter((x) => x !== id) }); setReport(null); }}><X size={12} /></button></span>
              ))}</div>
            )}
            <ErrorBanner message={error} />
            <div className="mx-row" style={{ marginTop: 16 }}>
              <button className="mx-btn secondary" disabled={!!busy || sections.length === 0} onClick={preview}>
                {busy === "preview" ? <LoaderCircle className="mx-spin" size={16} /> : <Eye size={16} />} Preview
              </button>
              <button className="mx-btn" disabled={!!busy || sections.length === 0} onClick={download}>
                {busy === "pdf" ? <LoaderCircle className="mx-spin" size={16} /> : <Download size={16} />} Download PDF
              </button>
            </div>
            {sections.length === 0 && <div className="mx-inline-warning">Select at least one section.</div>}
          </div>
        </div>

        <div className="mx-card" style={{ minHeight: 420 }}>
          {busy === "preview" && <Loading text="Running every module for the report…" />}
          {!report && busy !== "preview" && (
            <Empty icon={<FileText size={30} />} title="No preview yet" text="Preview runs the selected modules with your current settings, so the report always matches what you saw on screen." />
          )}
          {report && busy !== "preview" && (
            <>
              <h2 style={{ margin: "0 0 4px", fontSize: 20, color: "#18243a" }}>{report.title}</h2>
              <p className="mx-muted" style={{ margin: "0 0 20px" }}>Generated {report.generated_utc}</p>
              {report.sections.map((s, i) => (
                <section className="mx-report-section" key={s.id}>
                  <h3>{i + 1}. {s.title}</h3>
                  {s.blocks.map((b, j) => <div className="mx-report-block" key={j}><Block block={b} /></div>)}
                </section>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
