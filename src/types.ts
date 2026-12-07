// Shared types and small pure helpers for the decision modules.

export const CRITERIA = [
  "Tensile_Strength_MPa",
  "Yield_Strength_MPa",
  "Fatigue_Strength_MPa",
  "Sustainability_Score_0to100",
  "Machinability_Index_1to10",
  "Cost_USD_per_kg",
  "Density_g_cm3",
] as const;
export type Criterion = (typeof CRITERIA)[number];

export const CRITERIA_LABELS: Record<string, string> = {
  Tensile_Strength_MPa: "Tensile strength",
  Yield_Strength_MPa: "Yield strength",
  Fatigue_Strength_MPa: "Fatigue strength",
  Sustainability_Score_0to100: "Sustainability",
  Machinability_Index_1to10: "Machinability",
  Cost_USD_per_kg: "Cost",
  Density_g_cm3: "Density",
};

export const COST_CRITERIA: string[] = ["Cost_USD_per_kg", "Density_g_cm3"];

/** Default weights of the weighted-scoring engine (src/recommend.py), as percentages. */
export const DEFAULT_REC_WEIGHTS: Record<string, number> = {
  Tensile_Strength_MPa: 20,
  Yield_Strength_MPa: 15,
  Fatigue_Strength_MPa: 10,
  Sustainability_Score_0to100: 15,
  Machinability_Index_1to10: 10,
  Cost_USD_per_kg: 20,
  Density_g_cm3: 10,
};

export const EQUAL_WEIGHTS: Record<string, number> = Object.fromEntries(CRITERIA.map((c) => [c, 10]));

/** One dataset record, optionally enriched by an engine (rank, score, closeness...). */
export interface MaterialRow {
  Material_ID: string;
  Material_Name: string;
  Material_Category: string;
  Density_g_cm3: number;
  Tensile_Strength_MPa: number;
  Yield_Strength_MPa: number;
  Elastic_Modulus_GPa: number;
  Hardness_HB: number;
  Fatigue_Strength_MPa: number;
  Thermal_Conductivity_W_mK: number;
  Melting_Point_C: number;
  Max_Service_Temp_C: number;
  Cost_USD_per_kg: number;
  Corrosion_Resistance: string;
  Machinability_Index_1to10: number;
  Sustainability_Score_0to100: number;
  Recyclability: string;
  Recommended_Application: string;
  Rank: number;
  Match_Score?: number;
  Closeness_Coefficient?: number;
  Pool_Rank?: number;
}

export interface MaterialIndexItem {
  Material_ID: string;
  Material_Name: string;
  Material_Category: string;
}

// ------------------------------------------------------------------ constraints
export interface ConstraintForm {
  min_tensile: string;
  min_yield: string;
  min_temp_capability: string;
  max_cost: string;
  max_density: string;
  top_n: string;
}

export interface ConstraintPayload {
  min_tensile: number;
  min_yield: number;
  min_temp_capability: number;
  max_cost: number | null;
  max_density: number | null;
  top_n: number;
}

export const DEFAULT_CONSTRAINTS: ConstraintForm = {
  min_tensile: "",
  min_yield: "",
  min_temp_capability: "",
  max_cost: "",
  max_density: "",
  top_n: "10",
};

/** Converts the text form to an API payload. Empty fields mean "no constraint". */
export function toConstraintPayload(form: ConstraintForm): ConstraintPayload {
  const num = (value: string, label: string): number | null => {
    if (value.trim() === "") return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${label} must be a number of 0 or more.`);
    return parsed;
  };
  const topN = Number(form.top_n);
  if (!Number.isInteger(topN) || topN < 1 || topN > 50) throw new Error("Shortlist size must be a whole number from 1 to 50.");
  return {
    min_tensile: num(form.min_tensile, "Minimum tensile strength") ?? 0,
    min_yield: num(form.min_yield, "Minimum yield strength") ?? 0,
    min_temp_capability: num(form.min_temp_capability, "Minimum service temperature") ?? 0,
    max_cost: num(form.max_cost, "Maximum cost"),
    max_density: num(form.max_density, "Maximum density"),
    top_n: topN,
  };
}

// ------------------------------------------------------------------ shared workspace
export interface WorkspaceState {
  constraints: ConstraintForm;
  recWeights: Record<string, number>;
  ahpMode: "profile" | "custom";
  profile: string;
  customWeights: Record<string, number>;
  compareIds: string[];
}

export interface Workspace {
  state: WorkspaceState;
  update: (patch: Partial<WorkspaceState>) => void;
  go: (page: string) => void;
}

export const INITIAL_WORKSPACE: WorkspaceState = {
  constraints: DEFAULT_CONSTRAINTS,
  recWeights: DEFAULT_REC_WEIGHTS,
  ahpMode: "profile",
  profile: "General Engineering",
  customWeights: EQUAL_WEIGHTS,
  compareIds: [],
};

/** Percent sliders -> API weights (fractions are normalized server-side). */
export const toWeightPayload = (weights: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, Math.max(0, Number(value) || 0)]));

// ------------------------------------------------------------------ API responses
export interface DatasetSummary {
  records: number;
  unique_materials: number;
  categories: string[];
  category_averages: {
    Material_Category: string;
    Tensile_Strength_MPa: number;
    Yield_Strength_MPa: number;
  }[];
  ranges: Record<string, { min: number; max: number; mean: number; median: number }>;
}
export interface RecommendResponse {
  success: boolean;
  method: string;
  feasible_count: number;
  total_records: number;
  weights: Record<string, number>;
  results: MaterialRow[];
  message: string | null;
}

export interface ComparisonProperty {
  key: string;
  label: string;
  unit: string;
  better: "higher" | "lower" | null;
  values: Record<string, number | string>;
  best_ids: string[];
}

export interface CompareResponse {
  materials: { Material_ID: string; Material_Name: string; Material_Category: string; Recommended_Application: string }[];
  properties: ComparisonProperty[];
  wins: Record<string, number>;
  radar: Record<string, number | string>[];
  topsis: {
    profile: string;
    weights: Record<string, number>;
    consistency_ratio: number;
    ranking: { Material_ID: string; Material_Name: string; Closeness_Coefficient: number; Rank: number }[];
    note: string;
  };
}

export interface ProfileInfo {
  name: string;
  description: string;
  weights: Record<string, number>;
  consistency_ratio: number;
  consistent: boolean;
  lambda_max: number;
  matrix: number[][];
}
export interface ProfilesResponse {
  criteria: string[];
  criteria_labels: Record<string, string>;
  profiles: ProfileInfo[];
}

export interface BreakdownRow {
  Criterion: string;
  Weight: number;
  Normalized_Value: number;
  Weighted_Contribution: number;
  Direction: string;
}
export interface Explanation {
  Material_ID: string;
  Material_Name: string;
  summary: string;
  rank: number | null;
  breakdown: BreakdownRow[];
}

export interface SensitivityRow {
  Criterion: string;
  Perturbation_Pct: number;
  New_Top1: string;
  New_Top1_Name: string;
  Top1_Changed: boolean;
  Grade_Changed: boolean;
}
export interface RiskAware {
  primary_top1_name: string;
  risk_top1_name: string;
  top1_grade_changed: boolean;
  top1_record_changed: boolean;
  shortlist: { Rank: number; Material_ID: string; Material_Name: string; Closeness_Coefficient: number }[];
  note: string;
}

export interface OptimizeResponse {
  success: boolean;
  profile: string;
  mode: string;
  weights: Record<string, number>;
  ahp: { consistency_ratio: number; consistent: boolean; lambda_max: number } | null;
  message: string | null;
  pool_size: number;
  results: MaterialRow[];
  explanation?: Explanation;
  explanations_topn?: Explanation[];
  top_two_comparison?: string;
  sensitivity?: {
    baseline_top1_name: string;
    grade_stability_rate: number;
    record_stability_rate: number;
    levels: number[];
    rows: SensitivityRow[];
  };
  risk_aware?: RiskAware;
}

export interface FeedbackSummary {
  total: number;
  accepted: number;
  rejected: number;
  recent: { timestamp_utc: string; application_profile: string; material_name: string; rank: number; rating: string; comment: string }[];
}

export interface ClosedLoopResponse {
  current_weights: Record<string, number>;
  proposed_weights: Record<string, number>;
  changed: boolean;
  explanation: string;
  feedback: FeedbackSummary;
  advisory_note: string;
}

export interface ShapContribution {
  feature: string;
  label: string;
  unit: string;
  value: number | string;
  phi: number;
}
export interface ShapTarget {
  label: string;
  unit: string;
  prediction: number;
  model: string;
  base_value: number;
  additivity_error: number;
  contributions: ShapContribution[];
  random_forest_spread: { mean: number; lower_p5: number; upper_p95: number };
  held_out_rmse_random_forest: number;
}
export interface ExplainPredictionResponse {
  inputs: Record<string, number | string>;
  predictions: Record<string, number>;
  targets: Record<string, ShapTarget>;
  method: { name: string; background: string; explains: string; uncertainty_note: string };
}

export interface ExplainModelResponse {
  feature_labels: Record<string, string>;
  target_labels: Record<string, { label: string; unit: string }>;
  feature_importance: Record<string, Record<string, Record<string, number>>>;
  metrics: Record<string, Record<string, { R2: number; MAE: number; RMSE: number }>>;
  emsi_scores: Record<string, Record<string, number>>;
  selected_models: Record<string, string>;
  emsi_metric_weights: Record<string, number>;
}

export type ReportBlock =
  | { type: "paragraph"; text: string }
  | { type: "bullets"; items: string[] }
  | { type: "kv"; items: [string, string][] }
  | { type: "table"; caption?: string; columns: string[]; rows: (string | number)[][] }
  | { type: "bars"; title?: string; labels: string[]; values: number[] };

export interface ReportData {
  title: string;
  generated_utc: string;
  sections: { id: string; title: string; blocks: ReportBlock[] }[];
}

// ------------------------------------------------------------------ formatting
export const fmt = (value: number | null | undefined, digits = 2): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
