import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
import { Search, Filter, Database, ChevronDown, ArrowUpDown, X, RefreshCw } from "lucide-react";
import "./MaterialExplorer.css";

interface Material {
  Material_ID: string;
  Material_Name: string;
  Material_Category: string;
  Density_g_cm3: string;
  Tensile_Strength_MPa: string;
  Yield_Strength_MPa: string;
  Elastic_Modulus_GPa: string;
  Hardness_HB: string;
  Fatigue_Strength_MPa: string;
  Thermal_Conductivity_W_mK: string;
  Melting_Point_C: string;
  Max_Service_Temp_C: string;
  Cost_USD_per_kg: string;
  Corrosion_Resistance: string;
  Machinability_Index_1to10: string;
  Sustainability_Score_0to100: string;
  Recyclability: string;
  Recommended_Application: string;
}

const columns = [
  { key: "Material_Name", label: "Material" },
  { key: "Material_Category", label: "Category" },
  { key: "Tensile_Strength_MPa", label: "Tensile (MPa)" },
  { key: "Yield_Strength_MPa", label: "Yield (MPa)" },
  { key: "Density_g_cm3", label: "Density" },
  { key: "Hardness_HB", label: "Hardness" },
];

export default function MaterialExplorer() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All categories");
  const [corrosion, setCorrosion] = useState("All levels");
  const [sortKey, setSortKey] = useState("Material_Name");
  const [ascending, setAscending] = useState(true);
  const [selected, setSelected] = useState<Material | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/materials_dataset.csv")
      .then((response) => {
        if (!response.ok) throw new Error("Dataset could not be loaded.");
        return response.text();
      })
      .then((csv) => {
        const result = Papa.parse<Material>(csv, {
          header: true,
          skipEmptyLines: true,
        });
        if (result.errors.length) {
          throw new Error("There was a problem reading the dataset.");
        }
        setMaterials(result.data);
        setLoading(false);
      })
      .catch((err: Error) => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  const categories = useMemo(
    () => [...new Set(materials.map((m) => m.Material_Category).filter(Boolean))].sort(),
    [materials]
  );

  const filtered = useMemo(() => {
    const query = search.toLowerCase().trim();

    return materials
      .filter((m) => {
        const matchesSearch =
          !query ||
          m.Material_Name?.toLowerCase().includes(query) ||
          m.Material_ID?.toLowerCase().includes(query) ||
          m.Material_Category?.toLowerCase().includes(query) ||
          m.Recommended_Application?.toLowerCase().includes(query);

        const matchesCategory =
          category === "All categories" || m.Material_Category === category;

        const matchesCorrosion =
          corrosion === "All levels" || m.Corrosion_Resistance === corrosion;

        return matchesSearch && matchesCategory && matchesCorrosion;
      })
      .sort((a, b) => {
        const av = a[sortKey as keyof Material] ?? "";
        const bv = b[sortKey as keyof Material] ?? "";
        const comparison =
          sortKey === "Material_Name" || sortKey === "Material_Category"
            ? String(av).localeCompare(String(bv))
            : Number(av) - Number(bv);
        return ascending ? comparison : -comparison;
      });
  }, [materials, search, category, corrosion, sortKey, ascending]);

  const format = (value: string | undefined, suffix = "") =>
    value && value !== "undefined" ? `${Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 })}${suffix}` : "—";

  if (loading) {
    return <div className="explorer-state"><RefreshCw className="spin" size={25} /><h2>Loading material dataset...</h2><p>Reading materials_dataset.csv</p></div>;
  }

  if (error) {
    return <div className="explorer-state error-state"><Database size={30}/><h2>Unable to load dataset</h2><p>{error}</p><button onClick={() => window.location.reload()}>Try again</button></div>;
  }

  return (
    <div className="explorer-page">
      <div className="explorer-heading">
        <div>
          <div className="eyebrow"><Database size={14}/> MATERIAL DATABASE</div>
          <h1>Material <span>Explorer.</span></h1>
          <p>Search, filter and inspect engineering materials from your project dataset.</p>
        </div>
        <div className="dataset-indicator"><span/> Dataset loaded</div>
      </div>

      <div className="explorer-stats">
        <div className="explorer-stat"><span>Total records</span><strong>{materials.length.toLocaleString()}</strong><small>CSV dataset entries</small></div>
        <div className="explorer-stat"><span>Material categories</span><strong>{categories.length}</strong><small>Distinct categories</small></div>
        <div className="explorer-stat"><span>Matching materials</span><strong>{filtered.length.toLocaleString()}</strong><small>Current filter results</small></div>
      </div>

      <div className="explorer-panel">
        <div className="explorer-panel-title">
          <div><h2>Material database</h2><p>Find and inspect material properties</p></div>
          <span className="record-count">{filtered.length} results</span>
        </div>

        <div className="explorer-controls">
          <div className="material-search"><Search size={17}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, ID or application..." /><kbd>SEARCH</kbd></div>
          <label className="filter-control"><Filter size={15}/><select value={category} onChange={(e) => setCategory(e.target.value)}><option>All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select><ChevronDown size={14}/></label>
          <label className="filter-control"><select value={corrosion} onChange={(e) => setCorrosion(e.target.value)}><option>All levels</option><option>Low</option><option>Medium</option><option>High</option></select><ChevronDown size={14}/></label>
          <button className="reset-filters" onClick={() => {setSearch("");setCategory("All categories");setCorrosion("All levels");setSortKey("Material_Name");setAscending(true);}}>Reset</button>
        </div>

        <div className="material-table-wrap">
          <table className="material-table">
            <thead><tr>{columns.map((col) => <th key={col.key}><button onClick={() => {if(sortKey === col.key) setAscending(!ascending); else {setSortKey(col.key);setAscending(true);}}}>{col.label}<ArrowUpDown size={12}/></button></th>)}<th>Corrosion</th><th>Details</th></tr></thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.Material_ID}>
                  <td><div className="material-name-cell"><strong>{m.Material_Name}</strong><small>{m.Material_ID}</small></div></td>
                  <td><span className="category-pill">{m.Material_Category}</span></td>
                  <td>{format(m.Tensile_Strength_MPa)}</td>
                  <td>{format(m.Yield_Strength_MPa)}</td>
                  <td>{format(m.Density_g_cm3)}</td>
                  <td>{format(m.Hardness_HB)}</td>
                  <td><span className={`corrosion-pill ${m.Corrosion_Resistance?.toLowerCase()}`}>{m.Corrosion_Resistance}</span></td>
                  <td><button className="view-material" onClick={() => setSelected(m)}>View details →</button></td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={8} className="empty-results">No matching materials found. Try changing your search or filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">Showing {filtered.length} of {materials.length} dataset records <span>Source: materials_dataset.csv</span></div>
      </div>

      {selected && (
        <div className="material-modal-backdrop" onClick={() => setSelected(null)}>
          <div className="material-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading"><div><span className="category-pill">{selected.Material_Category}</span><h2>{selected.Material_Name}</h2><p>{selected.Material_ID} · Material properties</p></div><button className="modal-close" onClick={() => setSelected(null)}><X size={19}/></button></div>
            <h3>Mechanical properties</h3>
            <div className="property-grid">
              <div><span>Tensile strength</span><strong>{format(selected.Tensile_Strength_MPa, " MPa")}</strong></div>
              <div><span>Yield strength</span><strong>{format(selected.Yield_Strength_MPa, " MPa")}</strong></div>
              <div><span>Elastic modulus</span><strong>{format(selected.Elastic_Modulus_GPa, " GPa")}</strong></div>
              <div><span>Hardness</span><strong>{format(selected.Hardness_HB, " HB")}</strong></div>
              <div><span>Fatigue strength</span><strong>{format(selected.Fatigue_Strength_MPa, " MPa")}</strong></div>
              <div><span>Thermal conductivity</span><strong>{format(selected.Thermal_Conductivity_W_mK, " W/mK")}</strong></div>
            </div>
            <h3>Physical and selection properties</h3>
            <div className="property-grid">
              <div><span>Density</span><strong>{format(selected.Density_g_cm3, " g/cm³")}</strong></div>
              <div><span>Melting point</span><strong>{format(selected.Melting_Point_C, " °C")}</strong></div>
              <div><span>Maximum service temperature</span><strong>{format(selected.Max_Service_Temp_C, " °C")}</strong></div>
              <div><span>Cost</span><strong>{format(selected.Cost_USD_per_kg, " USD/kg")}</strong></div>
              <div><span>Machinability</span><strong>{format(selected.Machinability_Index_1to10)} / 10</strong></div>
              <div><span>Sustainability</span><strong>{format(selected.Sustainability_Score_0to100)} / 100</strong></div>
              <div><span>Corrosion resistance</span><strong>{selected.Corrosion_Resistance}</strong></div>
              <div><span>Recyclable</span><strong>{selected.Recyclability}</strong></div>
            </div>
            <div className="application-box"><span>Recommended application</span><strong>{selected.Recommended_Application}</strong></div>
            <button className="modal-done" onClick={() => setSelected(null)}>Close details</button>
          </div>
        </div>
      )}
    </div>
  );
}
