import { useEffect, useMemo, useRef, useState } from "react";
import { GitCompareArrows, X, Sparkles, Radar as RadarIcon, Trophy } from "lucide-react";
import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Legend, Tooltip } from "recharts";
import { apiGet, apiPost } from "./api";
import { useMaterialIndex } from "./hooks";
import { CardTitle, Empty, ErrorBanner, Loading, MaterialSearch, PageHeading, ScoreBar } from "./shared";
import { fmt, toConstraintPayload } from "./types";
import type { CompareResponse, ProfilesResponse, RecommendResponse, Workspace } from "./types";

const SERIES_COLORS = ["#3979ee", "#19b6a0", "#e0841f", "#7a5ce6", "#d0524a"];

export default function MaterialComparison({ workspace }: { workspace: Workspace }) {
  const { state, update, go } = workspace;
  const { materials, loading: indexLoading, error: indexError } = useMaterialIndex();
  const [profiles, setProfiles] = useState<string[]>([]);
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [seeding, setSeeding] = useState(false);
  const requestId = useRef(0);
  const ids = state.compareIds;

  const byId = useMemo(() => new Map(materials.map((m) => [m.Material_ID, m])), [materials]);
  const colorOf = (id: string) => SERIES_COLORS[ids.indexOf(id) % SERIES_COLORS.length];

  useEffect(() => {
    apiGet<ProfilesResponse>("/api/profiles").then((p) => setProfiles(p.profiles.map((x) => x.name))).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (ids.length < 2) { setResult(null); setError(""); return; }
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    apiPost<CompareResponse>("/api/compare", { material_ids: ids, profile: state.profile })
      .then((r) => id === requestId.current && setResult(r))
      .catch((err: Error) => id === requestId.current && setError(err.message))
      .finally(() => id === requestId.current && setLoading(false));
  }, [ids, state.profile]);

  const useTopRecommendations = async () => {
    setSeeding(true);
    setError("");
    try {
      const constraints = toConstraintPayload({ ...state.constraints, top_n: "3" });
      const r = await apiPost<RecommendResponse>("/api/recommend", { constraints });
      if (r.results.length < 2) throw new Error("Fewer than two materials meet the current limits in Material Recommendation.");
      update({ compareIds: r.results.map((m) => m.Material_ID) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load recommendations.");
    } finally {
      setSeeding(false);
    }
  };

  const formatValue = (value: number | string, unit: string) =>
    typeof value === "string" ? value : `${fmt(value, Math.abs(value) >= 100 ? 0 : 2)}${unit && unit.startsWith("/") ? unit : ""}`;

  return (
    <div className="mx-page">
      <PageHeading
        icon={<GitCompareArrows size={14} />}
        eyebrow="SIDE-BY-SIDE ANALYSIS"
        title="Material"
        accent="Comparison"
        subtitle="Pick two to five materials from the dataset to compare every property, see where each one leads, and rank them for an application profile."
      />

      <div className="mx-card">
        <CardTitle icon={<GitCompareArrows size={18} />} title="Materials to compare" subtitle={`${ids.length} of 5 selected · each entry is a dataset record`}
          right={ids.length > 0 ? <button className="mx-btn secondary small" onClick={() => update({ compareIds: [] })}>Clear all</button> : undefined} />
        <div className="mx-two" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", alignItems: "end" }}>
          <div>
            <MaterialSearch materials={materials} exclude={ids} disabled={ids.length >= 5 || indexLoading}
              placeholder={ids.length >= 5 ? "Maximum of five materials selected" : "Search by name, ID or category to add a material…"}
              onPick={(m) => update({ compareIds: [...ids, m.Material_ID] })} />
          </div>
          <label className="mx-field">
            <span>Rank them for application profile</span>
            <select value={state.profile} onChange={(e) => update({ profile: e.target.value })}>
              {(profiles.length ? profiles : [state.profile]).map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
        </div>
        {ids.length > 0 && (
          <div className="mx-chips" style={{ marginTop: 14 }}>
            {ids.map((id) => (
              <span className="mx-chip" key={id}>
                <i style={{ background: colorOf(id) }} />
                {byId.get(id)?.Material_Name ?? id} <small style={{ color: "#98a1b0" }}>{id}</small>
                <button aria-label={`Remove ${id}`} onClick={() => update({ compareIds: ids.filter((x) => x !== id) })}><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <div style={{ marginTop: 12 }}><ErrorBanner message={error || indexError} /></div>
      </div>

      {ids.length < 2 && (
        <div className="mx-card">
          <Empty icon={<GitCompareArrows size={30} />} title="Choose at least two materials"
            text="Search above, add materials from the Recommendation or AHP-TOPSIS tables, or start from your current top three recommendations."
            action={
              <div className="mx-row" style={{ justifyContent: "center" }}>
                <button className="mx-btn" onClick={useTopRecommendations} disabled={seeding}><Sparkles size={15} /> {seeding ? "Loading…" : "Use my top 3 recommendations"}</button>
                <button className="mx-btn secondary" onClick={() => go("Material Recommendation")}>Open recommendation</button>
              </div>
            } />
        </div>
      )}

      {ids.length >= 2 && loading && !result && <div className="mx-card"><Loading text="Comparing materials…" /></div>}

      {result && ids.length >= 2 && (
        <>
          <div className="mx-mat-cards">
            {result.materials.map((m) => {
              const rank = result.topsis.ranking.find((r) => r.Material_ID === m.Material_ID);
              return (
                <div className="mx-mat-card" key={m.Material_ID} style={{ borderTopColor: colorOf(m.Material_ID) }}>
                  <span className="mx-pill">{m.Material_Category}</span>
                  <h3>{m.Material_Name}</h3>
                  <p>{m.Material_ID} · {m.Recommended_Application}</p>
                  <dl>
                    <dt>Properties led</dt><dd>{result.wins[m.Material_ID] ?? 0}</dd>
                    <dt>{result.topsis.profile} rank</dt><dd>#{rank?.Rank} of {ids.length}</dd>
                    <dt>Closeness</dt><dd>{fmt(rank?.Closeness_Coefficient, 3)}</dd>
                  </dl>
                </div>
              );
            })}
          </div>

          <div className="mx-two">
            <div className="mx-card">
              <CardTitle icon={<RadarIcon size={18} />} tone="violet" title="Performance profile" subtitle="All axes scaled 0–1 across the whole dataset; outward is better" />
              <div className="mx-chart" style={{ height: 340 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={result.radar} outerRadius="72%">
                    <PolarGrid stroke="#e3e8f0" />
                    <PolarAngleAxis dataKey="axis" tick={{ fill: "#4a586e", fontSize: 11 }} />
                    <PolarRadiusAxis domain={[0, 1]} tick={false} axisLine={false} />
                    {result.materials.map((m) => (
                      <Radar isAnimationActive={false} key={m.Material_ID} name={m.Material_Name} dataKey={m.Material_ID}
                        stroke={colorOf(m.Material_ID)} fill={colorOf(m.Material_ID)} fillOpacity={0.12} strokeWidth={2} />
                    ))}
                    <Tooltip formatter={(v) => Number(v).toFixed(2)} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="mx-card">
              <CardTitle icon={<Trophy size={18} />} tone="orange" title={`Ranking for ${result.topsis.profile}`} subtitle="TOPSIS closeness to the ideal, using the profile's AHP weights" />
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {result.topsis.ranking.map((r) => (
                  <div key={r.Material_ID}>
                    <div className="mx-row" style={{ justifyContent: "space-between", marginBottom: 5 }}>
                      <span className="mx-row" style={{ gap: 8 }}><span className={`mx-rank ${r.Rank === 1 ? "first" : ""}`}>{r.Rank}</span><strong style={{ fontSize: 12 }}>{r.Material_Name}</strong></span>
                      <b style={{ fontSize: 12 }}>{fmt(r.Closeness_Coefficient, 4)}</b>
                    </div>
                    <ScoreBar value={r.Closeness_Coefficient} max={1} tone="teal" />
                  </div>
                ))}
              </div>
              <div className="mx-note" style={{ marginTop: 16 }}>{result.topsis.note}</div>
            </div>
          </div>

          <div className="mx-card">
            <CardTitle icon={<GitCompareArrows size={18} />} title="Property comparison" subtitle="Green marks the best value where a direction is defined (higher is better, except density and cost)" />
            <div className="mx-table-wrap">
              <table className="mx-table">
                <thead>
                  <tr><th>Property</th>{result.materials.map((m) => <th key={m.Material_ID} className="num" style={{ borderBottom: `3px solid ${colorOf(m.Material_ID)}` }}>{m.Material_Name}</th>)}</tr>
                </thead>
                <tbody>
                  {result.properties.map((p) => (
                    <tr key={p.key}>
                      <td>{p.label} {p.unit && !p.unit.startsWith("/") && <small style={{ color: "#98a1b0" }}>({p.unit})</small>}{p.better === null && <small style={{ color: "#b0b8c5" }}> · not scored</small>}</td>
                      {result.materials.map((m) => (
                        <td key={m.Material_ID} className={`num ${p.best_ids.includes(m.Material_ID) ? "best" : ""}`}>{formatValue(p.values[m.Material_ID], p.unit)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
