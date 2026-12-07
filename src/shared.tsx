import { useMemo, useState, type ReactNode } from "react";
import { AlertCircle, LoaderCircle, Search, X } from "lucide-react";
import "./Modules.css";
import { CRITERIA, CRITERIA_LABELS, COST_CRITERIA } from "./types";
import type { ConstraintForm, DatasetSummary, MaterialIndexItem } from "./types";

export function PageHeading(props: {
  icon: ReactNode;
  eyebrow: string;
  title: string;
  accent: string;
  subtitle: string;
  right?: ReactNode;
}) {
  return (
    <div className="mx-heading">
      <div>
        <div className="eyebrow">{props.icon} {props.eyebrow}</div>
        <h1>{props.title} <span>{props.accent}</span></h1>
        <p>{props.subtitle}</p>
      </div>
      {props.right}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  if (!message) return null;
  return <div className="mx-error" role="alert"><AlertCircle size={16} /> <span>{message}</span></div>;
}

export function Loading({ text }: { text: string }) {
  return <div className="mx-loading" role="status"><LoaderCircle className="mx-spin" size={18} /> {text}</div>;
}

export function Empty(props: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="mx-empty">
      <div className="mx-empty-icon">{props.icon}</div>
      <h3>{props.title}</h3>
      <p>{props.text}</p>
      {props.action}
    </div>
  );
}

export function CardTitle(props: { icon: ReactNode; title: string; subtitle?: string; tone?: "blue" | "teal" | "violet" | "orange"; right?: ReactNode }) {
  return (
    <div className="mx-card-title">
      <div className={`mx-card-icon ${props.tone ?? "blue"}`}>{props.icon}</div>
      <div className="mx-card-title-text"><h2>{props.title}</h2>{props.subtitle && <p>{props.subtitle}</p>}</div>
      {props.right}
    </div>
  );
}

export function Tabs<T extends string>(props: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="mx-tabs" role="tablist">
      {props.tabs.map((tab) => (
        <button key={tab.id} role="tab" aria-selected={props.value === tab.id}
          className={props.value === tab.id ? "active" : ""} onClick={() => props.onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function ScoreBar({ value, max = 1, tone = "blue" }: { value: number; max?: number; tone?: "blue" | "teal" }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return <div className="mx-bar"><i className={tone} style={{ width: `${pct}%` }} /></div>;
}

// ---------------------------------------------------------------- constraints form
const CONSTRAINT_FIELDS: { key: keyof ConstraintForm; label: string; unit: string; range?: string; step: string }[] = [
  { key: "min_tensile", label: "Minimum tensile strength", unit: "MPa", range: "Tensile_Strength_MPa", step: "10" },
  { key: "min_yield", label: "Minimum yield strength", unit: "MPa", range: "Yield_Strength_MPa", step: "10" },
  { key: "min_temp_capability", label: "Minimum service temperature", unit: "°C", range: "Max_Service_Temp_C", step: "10" },
  { key: "max_cost", label: "Maximum cost", unit: "USD/kg", range: "Cost_USD_per_kg", step: "0.5" },
  { key: "max_density", label: "Maximum density", unit: "g/cm³", range: "Density_g_cm3", step: "0.1" },
  { key: "top_n", label: "Shortlist size", unit: "materials", step: "1" },
];

export function ConstraintsForm(props: {
  value: ConstraintForm;
  onChange: (next: ConstraintForm) => void;
  summary: DatasetSummary | null;
}) {
  return (
    <div className="mx-fields">
      {CONSTRAINT_FIELDS.map((field) => {
        const range = field.range ? props.summary?.ranges[field.range] : undefined;
        const hint = range ? `Dataset range ${range.min.toLocaleString("en-US", { maximumFractionDigits: 1 })} – ${range.max.toLocaleString("en-US", { maximumFractionDigits: 1 })}` : "";
        return (
          <label className="mx-field" key={field.key}>
            <span>{field.label} <small>({field.unit})</small></span>
            <input type="number" min={field.key === "top_n" ? 1 : 0} max={field.key === "top_n" ? 50 : undefined}
              step={field.step} inputMode="decimal"
              placeholder={field.key === "top_n" ? "10" : "No limit"}
              value={props.value[field.key]}
              onChange={(e) => props.onChange({ ...props.value, [field.key]: e.target.value })} />
            {hint && <em>{hint}</em>}
          </label>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- weight sliders
export function WeightSliders(props: {
  weights: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
  disabled?: boolean;
}) {
  const total = CRITERIA.reduce((sum, key) => sum + (props.weights[key] ?? 0), 0);
  return (
    <div className="mx-sliders">
      {CRITERIA.map((key) => {
        const value = props.weights[key] ?? 0;
        const share = total > 0 ? (value / total) * 100 : 0;
        return (
          <div className="mx-slider" key={key}>
            <label htmlFor={`w-${key}`}>
              {CRITERIA_LABELS[key]}
              {COST_CRITERIA.includes(key) && <small> (lower is better)</small>}
            </label>
            <input id={`w-${key}`} type="range" min={0} max={100} step={1} value={value} disabled={props.disabled}
              onChange={(e) => props.onChange({ ...props.weights, [key]: Number(e.target.value) })} />
            <output>{share.toFixed(1)}%</output>
          </div>
        );
      })}
      {total <= 0 && <div className="mx-inline-warning">Set at least one weight above zero.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- material search
export function MaterialSearch(props: {
  materials: MaterialIndexItem[];
  exclude?: string[];
  onPick: (item: MaterialIndexItem) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const excluded = new Set(props.exclude ?? []);
    return props.materials
      .filter((m) => !excluded.has(m.Material_ID) &&
        (m.Material_Name.toLowerCase().includes(q) || m.Material_ID.toLowerCase().includes(q) || m.Material_Category.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [query, props.materials, props.exclude]);

  return (
    <div className="mx-search">
      <Search size={16} />
      <input value={query} disabled={props.disabled} placeholder={props.placeholder ?? "Search by name, ID or category…"}
        aria-label="Search materials"
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)} />
      {query && <button type="button" className="mx-search-clear" aria-label="Clear search" onClick={() => setQuery("")}><X size={14} /></button>}
      {open && query.trim() && (
        <ul className="mx-search-list" role="listbox">
          {matches.length === 0 && <li className="none">No matching materials</li>}
          {matches.map((m) => (
            <li key={m.Material_ID} role="option" aria-selected={false}
              onMouseDown={(e) => { e.preventDefault(); props.onPick(m); setQuery(""); setOpen(false); }}>
              <strong>{m.Material_Name}</strong><span>{m.Material_ID} · {m.Material_Category}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
