"""
Service layer for the MATSELECT AI decision modules.

This module contains NO algorithms of its own. Every ranking, weighting,
explanation, uncertainty and feedback computation is delegated to the existing
Python modules in ``src/``:

    recommend.py                 weighted scoring + AHP-TOPSIS engine
    application_profiles.py/ahp  AHP profiles and weights
    topsis.py / topsis_sensitivity.py
    recommendation_explainer.py  ranking explanation
    shap_explainer.py            Kernel-SHAP
    uncertainty.py / risk_ranking.py
    feedback_system.py / closed_loop.py
    model_selection.py           EMSI model selection / prediction

The code here only (a) prepares inputs from the real dataset and the saved
models, (b) calls those modules, and (c) converts results to JSON-safe shapes.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import numpy as np
import pandas as pd

from src import recommend as rec
from src.ahp import normalize_weights
from src.application_profiles import (
    APPLICATION_PROFILES,
    BENEFIT_FLAGS,
    CRITERIA,
    get_profile_weights,
)
from src.closed_loop import propose_weight_adjustment
from src.feedback_system import load_feedback, record_feedback
from src.model_selection import compute_emsi_scores, predict_with_emsi
from src.recommendation_explainer import compare_top_two, explain_ranking
from src.risk_ranking import risk_aware_rank
from src.shap_explainer import kernel_shap_values
from src.topsis import topsis
from src.topsis_sensitivity import sensitivity_analysis
from src.uncertainty import predict_with_uncertainty


class ServiceError(Exception):
    """Raised for client-correctable problems (mapped to HTTP 4xx by routes)."""

    def __init__(self, message: str, status_code: int = 422):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# --------------------------------------------------------------------------
# Context
# --------------------------------------------------------------------------
@dataclass
class Context:
    root: Path
    df: pd.DataFrame
    models: dict
    scaler: Any
    encoders: dict
    metrics: dict
    best_models: dict
    feature_cols: list
    target_cols: list
    feedback_path: Path
    scaled_all: np.ndarray  # whole dataset, encoded + scaled (SHAP backgrounds)

    @property
    def names_by_id(self) -> pd.Series:
        return self.df.set_index("Material_ID")["Material_Name"]


CATEGORICAL_FEATURES = ["Material_Category", "Corrosion_Resistance", "Recyclability"]

FEATURE_LABELS = {
    "Material_Category": "Material category",
    "Density_g_cm3": "Density",
    "Melting_Point_C": "Melting point",
    "Max_Service_Temp_C": "Max service temperature",
    "Cost_USD_per_kg": "Cost",
    "Corrosion_Resistance": "Corrosion resistance",
    "Machinability_Index_1to10": "Machinability",
    "Sustainability_Score_0to100": "Sustainability",
    "Recyclability": "Recyclability",
}
FEATURE_UNITS = {
    "Density_g_cm3": "g/cm3",
    "Melting_Point_C": "°C",
    "Max_Service_Temp_C": "°C",
    "Cost_USD_per_kg": "USD/kg",
    "Machinability_Index_1to10": "/10",
    "Sustainability_Score_0to100": "/100",
}
TARGET_LABELS = {
    "Tensile_Strength_MPa": ("Tensile Strength", "MPa"),
    "Yield_Strength_MPa": ("Yield Strength", "MPa"),
    "Hardness_HB": ("Hardness", "HB"),
    "Fatigue_Strength_MPa": ("Fatigue Strength", "MPa"),
    "Thermal_Conductivity_W_mK": ("Thermal Conductivity", "W/m·K"),
}
CRITERIA_LABELS = {
    "Tensile_Strength_MPa": "Tensile strength",
    "Yield_Strength_MPa": "Yield strength",
    "Fatigue_Strength_MPa": "Fatigue strength",
    "Sustainability_Score_0to100": "Sustainability",
    "Machinability_Index_1to10": "Machinability",
    "Cost_USD_per_kg": "Cost",
    "Density_g_cm3": "Density",
}


# --------------------------------------------------------------------------
# Generic helpers
# --------------------------------------------------------------------------
def clean(obj: Any) -> Any:
    """Recursively convert numpy / pandas values to JSON-safe python values."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [clean(v) for v in obj.tolist()]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        value = float(obj)
        return value if math.isfinite(value) else None
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat()
    if obj is pd.NA or obj is None:
        return None
    return obj


def encode_scale(ctx: Context, frame: pd.DataFrame) -> np.ndarray:
    """Encode categoricals and scale features exactly as in training."""
    x = frame[ctx.feature_cols].copy()
    for column in CATEGORICAL_FEATURES:
        encoder = ctx.encoders[column]
        unknown = set(x[column].unique()) - set(encoder.classes_)
        if unknown:
            raise ServiceError(
                f"Invalid {column}: {sorted(unknown)}. Allowed values: {encoder.classes_.tolist()}"
            )
        x[column] = encoder.transform(x[column])
    return ctx.scaler.transform(x)


def _constraint_kwargs(c: dict) -> dict:
    return dict(
        min_tensile=c.get("min_tensile", 0) or 0,
        min_yield=c.get("min_yield", 0) or 0,
        min_temp_capability=c.get("min_temp_capability", 0) or 0,
        max_cost=np.inf if c.get("max_cost") is None else c["max_cost"],
        max_density=np.inf if c.get("max_density") is None else c["max_density"],
    )


def _feasible_count(ctx: Context, c: dict) -> int:
    """Number of dataset records that satisfy the hard constraints."""
    k = _constraint_kwargs(c)
    df = ctx.df
    mask = (
        (df["Tensile_Strength_MPa"] >= k["min_tensile"])
        & (df["Yield_Strength_MPa"] >= k["min_yield"])
        & (df["Max_Service_Temp_C"] >= k["min_temp_capability"])
        & (df["Cost_USD_per_kg"] <= k["max_cost"])
        & (df["Density_g_cm3"] <= k["max_density"])
    )
    return int(mask.sum())


def _records_with_full_properties(ctx: Context, ids: list[str], extra: dict[str, dict]) -> list[dict]:
    """Full dataset row for each id, merged with engine output fields."""
    lookup = ctx.df.set_index("Material_ID")
    rows = []
    for position, material_id in enumerate(ids, start=1):
        record = {"Material_ID": material_id, **lookup.loc[material_id].to_dict()}
        record["Rank"] = position
        record.update(extra.get(material_id, {}))
        rows.append(clean(record))
    return rows


# --------------------------------------------------------------------------
# Dataset
# --------------------------------------------------------------------------
NUMERIC_COLUMNS = [
    "Density_g_cm3", "Tensile_Strength_MPa", "Yield_Strength_MPa", "Elastic_Modulus_GPa",
    "Hardness_HB", "Fatigue_Strength_MPa", "Thermal_Conductivity_W_mK", "Melting_Point_C",
    "Max_Service_Temp_C", "Cost_USD_per_kg", "Machinability_Index_1to10",
    "Sustainability_Score_0to100",
]


def dataset_summary(ctx: Context) -> dict:
    df = ctx.df
    ranges = {
        col: {
            "min": float(df[col].min()),
            "max": float(df[col].max()),
            "mean": float(df[col].mean()),
            "median": float(df[col].median()),
        }
        for col in NUMERIC_COLUMNS
    }
    return clean(
        {
            "records": int(len(df)),
            "unique_materials": int(df["Material_Name"].nunique()),
            "categories": sorted(df["Material_Category"].unique().tolist()),
            "category_counts": df["Material_Category"].value_counts().to_dict(),
             "category_averages": (
    df.groupby("Material_Category")[
        ["Tensile_Strength_MPa", "Yield_Strength_MPa"]
    ].mean().round(2).reset_index().to_dict(orient="records")
),
            "ranges": ranges,
            "criteria": CRITERIA,
            "criteria_labels": CRITERIA_LABELS,
            "benefit_flags": BENEFIT_FLAGS,
        }
    )


def material_index(ctx: Context) -> list[dict]:
    cols = ["Material_ID", "Material_Name", "Material_Category"]
    return clean(ctx.df[cols].to_dict(orient="records"))


# --------------------------------------------------------------------------
# Material Recommendation (weighted normalized scoring engine)
# --------------------------------------------------------------------------
DEFAULT_RECOMMEND_WEIGHTS = {
    "Tensile_Strength_MPa": 0.20,
    "Yield_Strength_MPa": 0.15,
    "Fatigue_Strength_MPa": 0.10,
    "Sustainability_Score_0to100": 0.15,
    "Machinability_Index_1to10": 0.10,
    "Cost_USD_per_kg": 0.20,
    "Density_g_cm3": 0.10,
}


def run_recommendation(ctx: Context, constraints: dict, weights: Optional[dict]) -> dict:
    if weights:
        unknown = set(weights) - set(DEFAULT_RECOMMEND_WEIGHTS)
        if unknown:
            raise ServiceError(f"Unknown weight criteria: {sorted(unknown)}")
        if any(v < 0 for v in weights.values()):
            raise ServiceError("Weights must be non-negative.")
    merged = {**DEFAULT_RECOMMEND_WEIGHTS, **(weights or {})}
    total = sum(merged.values())
    if total <= 0:
        raise ServiceError("Total recommendation weight must be positive.")

    ranked, error = rec.recommend_materials(
        **_constraint_kwargs(constraints),
        weights=merged,
        top_n=constraints.get("top_n", 10),
        df=ctx.df,
    )
    feasible = _feasible_count(ctx, constraints)
    base = {
        "success": True,
        "method": "Weighted normalized multi-criteria scoring",
        "feasible_count": feasible,
        "total_records": int(len(ctx.df)),
        "weights": {k: v / total for k, v in merged.items()},
        "constraints": constraints,
    }
    if error:
        return clean({**base, "results": [], "message": error})

    ids = ranked["Material_ID"].tolist()
    extra = {
        r["Material_ID"]: {"Match_Score": r["Match_Score"]} for r in ranked.to_dict("records")
    }
    return clean({**base, "results": _records_with_full_properties(ctx, ids, extra), "message": None})


# --------------------------------------------------------------------------
# Material Comparison
# --------------------------------------------------------------------------
# (column, label, unit, better) - better: "higher" | "lower" | None (context dependent)
COMPARE_PROPERTIES = [
    ("Tensile_Strength_MPa", "Tensile strength", "MPa", "higher"),
    ("Yield_Strength_MPa", "Yield strength", "MPa", "higher"),
    ("Fatigue_Strength_MPa", "Fatigue strength", "MPa", "higher"),
    ("Hardness_HB", "Hardness", "HB", "higher"),
    ("Elastic_Modulus_GPa", "Elastic modulus", "GPa", None),
    ("Density_g_cm3", "Density", "g/cm³", "lower"),
    ("Thermal_Conductivity_W_mK", "Thermal conductivity", "W/m·K", None),
    ("Melting_Point_C", "Melting point", "°C", None),
    ("Max_Service_Temp_C", "Max service temperature", "°C", "higher"),
    ("Cost_USD_per_kg", "Cost", "USD/kg", "lower"),
    ("Machinability_Index_1to10", "Machinability", "/10", "higher"),
    ("Sustainability_Score_0to100", "Sustainability", "/100", "higher"),
]
ORDINAL_PROPERTIES = [
    ("Corrosion_Resistance", "Corrosion resistance", {"Low": 0, "Medium": 1, "High": 2}),
    ("Recyclability", "Recyclability", {"No": 0, "Partial": 1, "Yes": 2}),
]
# Radar axes: (label, column, invert). All axes are scaled 0-1, higher = better.
RADAR_AXES = [
    ("Tensile", "Tensile_Strength_MPa", False),
    ("Yield", "Yield_Strength_MPa", False),
    ("Fatigue", "Fatigue_Strength_MPa", False),
    ("Max temp", "Max_Service_Temp_C", False),
    ("Sustainability", "Sustainability_Score_0to100", False),
    ("Machinability", "Machinability_Index_1to10", False),
    ("Low cost", "Cost_USD_per_kg", True),
    ("Low density", "Density_g_cm3", True),
]


def compare_materials(ctx: Context, material_ids: list[str], profile: str) -> dict:
    ids = list(dict.fromkeys(material_ids))  # de-duplicate, keep order
    if len(ids) < 2:
        raise ServiceError("Select at least two different materials to compare.")
    if len(ids) > 5:
        raise ServiceError("A maximum of five materials can be compared at once.")
    lookup = ctx.df.set_index("Material_ID")
    missing = [i for i in ids if i not in lookup.index]
    if missing:
        raise ServiceError(f"Unknown Material_ID(s): {missing}", 404)
    if profile not in APPLICATION_PROFILES:
        raise ServiceError(f"Unknown application profile: {profile}", 404)

    subset = lookup.loc[ids]
    materials = [
        {
            "Material_ID": i,
            "Material_Name": subset.loc[i, "Material_Name"],
            "Material_Category": subset.loc[i, "Material_Category"],
            "Recommended_Application": subset.loc[i, "Recommended_Application"],
        }
        for i in ids
    ]

    wins = {i: 0 for i in ids}
    rows = []
    for column, label, unit, better in COMPARE_PROPERTIES:
        values = {i: float(subset.loc[i, column]) for i in ids}
        best_ids: list[str] = []
        if better:
            target = max(values.values()) if better == "higher" else min(values.values())
            best_ids = [i for i, v in values.items() if v == target]
            if len(best_ids) < len(ids):  # a tie among everyone is not a "win"
                for i in best_ids:
                    wins[i] += 1
            else:
                best_ids = []
        rows.append(
            {"key": column, "label": label, "unit": unit, "better": better,
             "values": values, "best_ids": best_ids}
        )
    for column, label, order in ORDINAL_PROPERTIES:
        values = {i: subset.loc[i, column] for i in ids}
        top = max(order[v] for v in values.values())
        best_ids = [i for i, v in values.items() if order[v] == top]
        if len(best_ids) < len(ids):
            for i in best_ids:
                wins[i] += 1
        else:
            best_ids = []
        rows.append(
            {"key": column, "label": label, "unit": "", "better": "higher",
             "values": values, "best_ids": best_ids}
        )

    # Radar: min-max over the WHOLE dataset so axes mean the same thing everywhere.
    radar = []
    for axis, column, invert in RADAR_AXES:
        lo, hi = float(ctx.df[column].min()), float(ctx.df[column].max())
        entry: dict[str, Any] = {"axis": axis}
        for i in ids:
            scaled = (float(subset.loc[i, column]) - lo) / (hi - lo) if hi > lo else 0.5
            entry[i] = round(1 - scaled if invert else scaled, 4)
        radar.append(entry)

    # TOPSIS over the selected set only, using the profile's AHP weights.
    weights, ahp_result = get_profile_weights(profile)
    ranked = topsis(subset[CRITERIA], weights, BENEFIT_FLAGS)
    ranking = [
        {
            "Material_ID": i,
            "Material_Name": subset.loc[i, "Material_Name"],
            "Closeness_Coefficient": float(ranked.loc[i, "Closeness_Coefficient"]),
            "Rank": int(ranked.loc[i, "TOPSIS_Rank"]),
        }
        for i in ranked.index
    ]
    return clean(
        {
            "success": True,
            "materials": materials,
            "properties": rows,
            "wins": wins,
            "radar": radar,
            "topsis": {
                "profile": profile,
                "weights": weights,
                "consistency_ratio": ahp_result["consistency_ratio"],
                "ranking": ranking,
                "note": "TOPSIS is computed only among the selected materials, so closeness "
                        "values are relative to this comparison set.",
            },
        }
    )


# --------------------------------------------------------------------------
# AHP-TOPSIS Optimization
# --------------------------------------------------------------------------
SENSITIVITY_LEVELS = (-0.30, -0.15, 0.15, 0.30)


def _user_description(text: str) -> str:
    """Drop internal authoring notes (rename history); keep real limitations/assumptions."""
    import re

    text = re.sub(r"\s*\((?:Renamed|renamed)[^)]*\)", "", text)
    text = re.sub(r"^NEW profile \(not a rename\)\.\s*", "", text)
    return re.sub(r"\s+", " ", text).strip()


def list_profiles() -> dict:
    out = []
    for name, profile in APPLICATION_PROFILES.items():
        weights, ahp_result = get_profile_weights(name)
        out.append(
            {
                "name": name,
                "description": _user_description(profile["description"]),
                "weights": weights,
                "consistency_ratio": ahp_result["consistency_ratio"],
                "consistent": ahp_result["consistent"],
                "lambda_max": ahp_result["lambda_max"],
                "matrix": profile["matrix"],
            }
        )
    return clean(
        {
            "criteria": CRITERIA,
            "criteria_labels": CRITERIA_LABELS,
            "benefit_flags": BENEFIT_FLAGS,
            "profiles": out,
        }
    )


def resolve_weights(mode: str, profile: str, custom_weights: Optional[dict]):
    """Returns (weights, ahp_result_or_None, label)."""
    if mode == "custom":
        if not custom_weights:
            raise ServiceError("Custom mode requires custom_weights.")
        missing = [c for c in CRITERIA if c not in custom_weights]
        if missing:
            raise ServiceError(f"custom_weights is missing criteria: {missing}")
        if any(custom_weights[c] < 0 for c in CRITERIA):
            raise ServiceError("Weights must be non-negative.")
        if sum(custom_weights[c] for c in CRITERIA) <= 0:
            raise ServiceError("At least one weight must be greater than zero.")
        return normalize_weights({c: float(custom_weights[c]) for c in CRITERIA}), None, "Custom weights"
    if profile not in APPLICATION_PROFILES:
        raise ServiceError(f"Unknown application profile: {profile}", 404)
    weights, ahp_result = get_profile_weights(profile)
    return weights, ahp_result, profile


def _ahp_core(ctx: Context, constraints: dict, weights: dict) -> dict:
    display, decision_matrix, error = rec.recommend_materials_ahp_topsis(
        weights,
        **_constraint_kwargs(constraints),
        top_n=constraints.get("top_n", 10),
        df=ctx.df,
    )
    return {"display": display, "dm": decision_matrix, "error": error}


def _humanize(text: str, names: pd.Series) -> str:
    """Display-only: swap raw ids / column keys in engine sentences for readable names."""
    import re

    text = re.sub(r"'(MAT\d+)'", lambda m: f"{names.get(m.group(1), m.group(1))} ({m.group(1)})", text)
    for key, label in CRITERIA_LABELS.items():
        text = text.replace(f"'{key}'", label.lower())
    return text


def _explanations_for(dm: pd.DataFrame, weights: dict, ids: list[str], names: pd.Series) -> list[dict]:
    out = []
    for material_id in ids:
        breakdown, summary = explain_ranking(dm, weights, BENEFIT_FLAGS, material_id=material_id)
        out.append(
            {
                "Material_ID": material_id,
                "Material_Name": names[material_id],
                "summary": _humanize(summary, names),
                "breakdown": breakdown.to_dict("records"),
            }
        )
    return out


def run_ahp_topsis(
    ctx: Context,
    constraints: dict,
    mode: str,
    profile: str,
    custom_weights: Optional[dict],
    include_sensitivity: bool = True,
    include_risk: bool = True,
    explain_material_id: Optional[str] = None,
) -> dict:
    weights, ahp_result, label = resolve_weights(mode, profile, custom_weights)
    core = _ahp_core(ctx, constraints, weights)
    base = {
        "success": True,
        "method": "AHP-TOPSIS",
        "mode": mode,
        "profile": label,
        "weights": weights,
        "ahp": None if ahp_result is None else {
            "consistency_ratio": ahp_result["consistency_ratio"],
            "consistent": ahp_result["consistent"],
            "lambda_max": ahp_result["lambda_max"],
        },
        "constraints": constraints,
    }
    if core["error"]:
        return clean({**base, "results": [], "pool_size": 0, "message": core["error"]})

    display, dm = core["display"], core["dm"]
    names = ctx.names_by_id
    ids = display.index.tolist()

    extra = {
        i: {
            "Closeness_Coefficient": float(display.loc[i, "Closeness_Coefficient"]),
            "Pool_Rank": int(display.loc[i, "TOPSIS_Rank"]),
        }
        for i in ids
    }
    results = _records_with_full_properties(ctx, ids, extra)

    # Full ranking (all feasible records), reordered to the displayed unique-grade list
    ranked_all = topsis(dm, weights, BENEFIT_FLAGS)
    ranked_unique = ranked_all.loc[ids]

    # Explainability of the ranking (reuses recommendation_explainer)
    explain_id = explain_material_id or ids[0]
    if explain_id not in dm.index:
        raise ServiceError(f"{explain_id} is not in the feasible pool for these constraints.", 404)
    explanation = _explanations_for(dm, weights, [explain_id], names)[0]
    explanation["rank"] = (ids.index(explain_id) + 1) if explain_id in ids else None
    gap_text = _humanize(compare_top_two(ranked_unique, dm, weights, BENEFIT_FLAGS), names)

    out = {
        **base,
        "message": None,
        "pool_size": int(len(dm)),
        "results": results,
        "explanation": explanation,
        "top_two_comparison": gap_text,
        "explanations_topn": _explanations_for(dm, weights, ids[:5], names),
    }

    if include_sensitivity:
        out["sensitivity"] = _sensitivity(ctx, dm, weights)
    if include_risk:
        out["risk_aware"] = _risk_aware(ctx, dm, weights, ids)
    return clean(out)


def _sensitivity(ctx: Context, dm: pd.DataFrame, weights: dict) -> dict:
    table, summary = sensitivity_analysis(
        dm, weights, BENEFIT_FLAGS, perturbation_pcts=SENSITIVITY_LEVELS
    )
    names = ctx.names_by_id
    baseline_name = names[summary["baseline_top1"]]
    table = table.copy()
    table["New_Top1_Name"] = table["New_Top1"].map(names)
    table["Grade_Changed"] = table["New_Top1_Name"] != baseline_name
    return {
        "baseline_top1": summary["baseline_top1"],
        "baseline_top1_name": baseline_name,
        # The dataset holds many near-identical records per grade, so a change of
        # *record* between two samples of the same grade is not a real change of
        # recommendation. Grade-level stability is therefore the headline figure.
        "grade_stability_rate": float(1.0 - table["Grade_Changed"].mean()),
        "record_stability_rate": summary["stability_rate"],
        "levels": list(SENSITIVITY_LEVELS),
        "rows": table.to_dict("records"),
    }


def _risk_aware(ctx: Context, dm: pd.DataFrame, weights: dict, display_ids: list[str]) -> dict:
    rows = ctx.df.set_index("Material_ID").loc[dm.index].reset_index()
    x_scaled = encode_scale(ctx, rows)
    bounds = predict_with_uncertainty(
        ctx.models["RandomForest"], x_scaled, ctx.target_cols,
        targets_of_interest=("Tensile_Strength_MPa", "Yield_Strength_MPa"),
    )
    lower = {k: v["lower"] for k, v in bounds.items()}
    risk_ranked, comparison = risk_aware_rank(dm, weights, BENEFIT_FLAGS, lower)

    names = ctx.names_by_id
    seen, shortlist = set(), []
    for material_id in risk_ranked.index:
        name = names[material_id]
        if name in seen:
            continue
        seen.add(name)
        shortlist.append(
            {
                "Rank": len(shortlist) + 1,
                "Material_ID": material_id,
                "Material_Name": name,
                "Closeness_Coefficient": float(risk_ranked.loc[material_id, "Closeness_Coefficient"]),
            }
        )
        if len(shortlist) >= max(len(display_ids), 5):
            break
    primary_name = names[comparison["primary_top1"]]
    risk_name = names[comparison["risk_aware_top1"]]
    return {
        "primary_top1": comparison["primary_top1"],
        "primary_top1_name": primary_name,
        "risk_top1": comparison["risk_aware_top1"],
        "risk_top1_name": risk_name,
        "top1_grade_changed": primary_name != risk_name,
        "top1_record_changed": comparison["top1_changed"],
        "advisory_only": True,
        "shortlist": shortlist,
        "note": "Advisory only. Tensile and yield strength are replaced by the 5th percentile of "
                "the Random Forest tree predictions for every candidate; all other criteria use "
                "dataset values. Differences therefore also reflect model prediction error.",
    }


# --------------------------------------------------------------------------
# Feedback + closed loop
# --------------------------------------------------------------------------
def submit_feedback(ctx: Context, profile: str, material_name: str, rank: int,
                    rating: str, comment: str) -> dict:
    if rating not in ("accept", "reject"):
        raise ServiceError("rating must be 'accept' or 'reject'.")
    if material_name not in set(ctx.df["Material_Name"]):
        raise ServiceError(f"Unknown material: {material_name}", 404)
    comment = (comment or "").strip()[:300]
    if comment[:1] in ("=", "+", "-", "@"):  # keep the CSV safe to open in spreadsheets
        comment = "'" + comment
    ctx.feedback_path.parent.mkdir(parents=True, exist_ok=True)
    record_feedback(profile, material_name, rank, rating, comment, path=str(ctx.feedback_path))
    return feedback_summary(ctx)


def feedback_summary(ctx: Context) -> dict:
    fb = load_feedback(str(ctx.feedback_path))
    if fb.empty:
        return {"total": 0, "accepted": 0, "rejected": 0, "recent": []}
    recent = fb.tail(8).iloc[::-1].fillna("")
    return clean(
        {
            "total": int(len(fb)),
            "accepted": int((fb["rating"] == "accept").sum()),
            "rejected": int((fb["rating"] == "reject").sum()),
            "recent": recent.to_dict("records"),
        }
    )


def closed_loop_proposal(ctx: Context, constraints: dict, mode: str, profile: str,
                         custom_weights: Optional[dict]) -> dict:
    weights, _, label = resolve_weights(mode, profile, custom_weights)
    core = _ahp_core(ctx, constraints, weights)
    if core["error"]:
        raise ServiceError(core["error"])
    dm = core["dm"]
    # Feedback is stored per material NAME, so the pool is indexed by name
    # (best-ranked record of each grade) before calling the closed-loop module.
    ranked_all = topsis(dm, weights, BENEFIT_FLAGS)
    by_name = (
        ranked_all[CRITERIA]
        .join(ctx.names_by_id.rename("Material_Name"))
        .drop_duplicates("Material_Name")
        .set_index("Material_Name")
    )
    proposed, explanation = propose_weight_adjustment(
        weights, by_name, BENEFIT_FLAGS, feedback_path=str(ctx.feedback_path)
    )
    return clean(
        {
            "profile": label,
            "current_weights": weights,
            "proposed_weights": proposed,
            "changed": any(abs(proposed[c] - weights[c]) > 1e-12 for c in CRITERIA),
            "explanation": explanation,
            "feedback": feedback_summary(ctx),
            "advisory_note": "Proposed weights are never applied automatically.",
        }
    )


# --------------------------------------------------------------------------
# Explainable AI - property prediction (Kernel-SHAP) and model-level views
# --------------------------------------------------------------------------
SHAP_BACKGROUND_ROWS = 8
SHAP_SEED = 42


def _raw_feature_value(features: dict, column: str):
    value = features[column]
    return value if column in CATEGORICAL_FEATURES else float(value)


def explain_prediction(ctx: Context, features: dict) -> dict:
    frame = pd.DataFrame([{c: features[c] for c in ctx.feature_cols}])
    x = encode_scale(ctx, frame)[0]

    # Cache model evaluations: all targets share the same coalition matrices.
    cache: dict[bytes, np.ndarray] = {}

    def predict_fn(matrix: np.ndarray) -> np.ndarray:
        key = matrix.tobytes()
        if key not in cache:
            cache[key] = predict_with_emsi(ctx.models, matrix, ctx.target_cols, ctx.best_models)
        return cache[key]

    # Reference points are REAL dataset records (the mean of label-encoded
    # categories is not a real material), explained against each in turn and averaged.
    rng = np.random.default_rng(SHAP_SEED)
    background_idx = rng.choice(len(ctx.scaled_all), size=SHAP_BACKGROUND_ROWS, replace=False)
    backgrounds = ctx.scaled_all[background_idx]

    prediction = predict_fn(x.reshape(1, -1))[0]
    uncertainty = predict_with_uncertainty(
        ctx.models["RandomForest"], x.reshape(1, -1), ctx.target_cols,
        targets_of_interest=tuple(ctx.target_cols),
    )

    targets = {}
    for j, target in enumerate(ctx.target_cols):
        runs = [kernel_shap_values(predict_fn, bg, x, target_index=j) for bg in backgrounds]
        phi = np.mean([r["phi"] for r in runs], axis=0)
        base_value = float(np.mean([r["base_value"] for r in runs]))
        f_x = float(runs[0]["f_x"])
        contributions = [
            {
                "feature": column,
                "label": FEATURE_LABELS[column],
                "unit": FEATURE_UNITS.get(column, ""),
                "value": _raw_feature_value(features, column),
                "phi": float(phi[k]),
            }
            for k, column in enumerate(ctx.feature_cols)
        ]
        contributions.sort(key=lambda item: abs(item["phi"]), reverse=True)
        label, unit = TARGET_LABELS[target]
        rf = uncertainty[target]
        targets[target] = {
            "label": label,
            "unit": unit,
            "prediction": f_x,
            "model": ctx.best_models[target],
            "base_value": base_value,
            "additivity_error": float(abs(base_value + phi.sum() - f_x)),
            "shap_method": runs[0]["method"],
            "n_coalitions": int(runs[0]["n_coalitions"]),
            "contributions": contributions,
            "random_forest_spread": {
                "mean": float(rf["mean"][0]),
                "lower_p5": float(rf["lower"][0]),
                "upper_p95": float(rf["upper"][0]),
            },
            "held_out_rmse_random_forest": ctx.metrics["RandomForest"][target]["RMSE"],
        }
    return clean(
        {
            "success": True,
            "inputs": {c: _raw_feature_value(features, c) for c in ctx.feature_cols},
            "predictions": {t: float(prediction[j]) for j, t in enumerate(ctx.target_cols)},
            "selected_models": ctx.best_models,
            "targets": targets,
            "method": {
                "name": "Kernel-SHAP (exact coalition enumeration over 9 features)",
                "background": f"{SHAP_BACKGROUND_ROWS} randomly chosen real dataset records "
                              f"(seed {SHAP_SEED}); attributions are averaged over them.",
                "explains": "the EMSI-selected model for each property",
                "uncertainty_note": "Bands show the 5th-95th percentile spread of the individual "
                                    "Random Forest trees. They describe ensemble disagreement, not a "
                                    "calibrated confidence interval; see held-out RMSE for typical error.",
            },
        }
    )


def explain_model(ctx: Context) -> dict:
    importances = {}
    for model_name in ("RandomForest", "GradientBoosting"):
        model = ctx.models[model_name]
        importances[model_name] = {
            target: {
                column: float(value)
                for column, value in zip(ctx.feature_cols, model.estimators_[j].feature_importances_)
            }
            for j, target in enumerate(ctx.target_cols)
        }
    return clean(
        {
            "feature_labels": FEATURE_LABELS,
            "target_labels": {k: {"label": v[0], "unit": v[1]} for k, v in TARGET_LABELS.items()},
            "feature_importance": importances,
            "metrics": ctx.metrics,
            "emsi_scores": compute_emsi_scores(ctx.metrics),
            "selected_models": ctx.best_models,
            "emsi_metric_weights": {"R2": 0.5, "MAE": 0.25, "RMSE": 0.25},
        }
    )


def dataset_material_features(ctx: Context, material_id: str) -> dict:
    lookup = ctx.df.set_index("Material_ID")
    if material_id not in lookup.index:
        raise ServiceError(f"Unknown Material_ID: {material_id}", 404)
    row = lookup.loc[material_id]
    return clean(
        {
            "Material_ID": material_id,
            "Material_Name": row["Material_Name"],
            "features": {c: row[c] for c in ctx.feature_cols},
            "actual": {t: row[t] for t in ctx.target_cols},
        }
    )


# --------------------------------------------------------------------------
# Context construction
# --------------------------------------------------------------------------
def build_context(root: Path, models: dict, scaler, encoders: dict, metrics: dict,
                  best_models: dict, feature_cols: list, target_cols: list) -> Context:
    df = pd.read_csv(root / "data" / "materials_dataset.csv")
    ctx = Context(
        root=root, df=df, models=models, scaler=scaler, encoders=encoders, metrics=metrics,
        best_models=best_models, feature_cols=feature_cols, target_cols=target_cols,
        feedback_path=root / "outputs" / "feedback_log.csv",
        scaled_all=np.empty((0, len(feature_cols))),
    )
    ctx.scaled_all = encode_scale(ctx, df)
    return ctx
