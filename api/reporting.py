"""
Report content builder.

Report content is produced by calling the same service functions (and therefore
the same ``src/`` engines) that power the interactive pages, so a report can
never disagree with what the user saw on screen. The generic block structure is
rendered by the frontend (preview) and by ``src.generate_report.render_report_pdf``
(PDF).

Block types: paragraph | bullets | kv | table | bars
"""
from datetime import datetime, timezone

from api import services as svc
from src.application_profiles import CRITERIA
from src.generate_report import render_report_pdf

ALL_SECTIONS = ["dataset", "models", "recommendation", "ahp_topsis", "comparison", "explainability"]

SECTION_TITLES = {
    "dataset": "Dataset Overview",
    "models": "Property Prediction Models",
    "recommendation": "Material Recommendation",
    "ahp_topsis": "AHP-TOPSIS Optimization",
    "comparison": "Material Comparison",
    "explainability": "Explainable AI",
}


def _n(value, digits=2):
    if value is None:
        return "-"
    return f"{value:,.{digits}f}"


def _constraint_items(c: dict):
    return [
        ["Minimum tensile strength", f"{_n(c['min_tensile'], 0)} MPa"],
        ["Minimum yield strength", f"{_n(c['min_yield'], 0)} MPa"],
        ["Minimum service temperature", f"{_n(c['min_temp_capability'], 0)} C"],
        ["Maximum cost", "no limit" if c["max_cost"] is None else f"{_n(c['max_cost'])} USD/kg"],
        ["Maximum density", "no limit" if c["max_density"] is None else f"{_n(c['max_density'])} g/cm3"],
        ["Shortlist size", str(c["top_n"])],
    ]


def _dataset_section(ctx):
    summary = svc.dataset_summary(ctx)
    df = ctx.df
    by_cat = (
        df.groupby("Material_Category")
        .agg(
            records=("Material_ID", "count"),
            grades=("Material_Name", "nunique"),
            tensile=("Tensile_Strength_MPa", "mean"),
            density=("Density_g_cm3", "mean"),
            cost=("Cost_USD_per_kg", "mean"),
        )
        .reset_index()
    )
    return [
        {"type": "paragraph", "text": (
            f"The dataset contains {summary['records']:,} material records covering "
            f"{summary['unique_materials']} distinct material grades in {len(summary['categories'])} "
            f"categories. Each grade appears as several records with slightly different property values.")},
        {"type": "table", "caption": "Category averages",
         "columns": ["Category", "Records", "Grades", "Mean tensile (MPa)", "Mean density (g/cm3)", "Mean cost (USD/kg)"],
         "rows": [[r.Material_Category, int(r.records), int(r.grades), _n(r.tensile, 0), _n(r.density), _n(r.cost)]
                  for r in by_cat.itertuples()]},
        {"type": "bars", "title": "Records per category",
         "labels": by_cat["Material_Category"].tolist(), "values": by_cat["records"].astype(float).tolist()},
    ]


def _models_section(ctx):
    rows = []
    for target in ctx.target_cols:
        label, unit = svc.TARGET_LABELS[target]
        selected = ctx.best_models[target]
        m = ctx.metrics[selected][target]
        rows.append([
            f"{label} ({unit})", selected,
            _n(ctx.metrics["RandomForest"][target]["R2"], 4),
            _n(ctx.metrics["GradientBoosting"][target]["R2"], 4),
            _n(ctx.metrics["ANN_MLP"][target]["R2"], 4),
            _n(m["MAE"]), _n(m["RMSE"]),
        ])
    return [
        {"type": "paragraph", "text": (
            "Three regression models (Random Forest, Gradient Boosting, ANN-MLP) predict five mechanical "
            "properties. The EMSI (Engineering Model Selection Index) scores each model per property from "
            "normalized R2 (weight 0.50), MAE (0.25) and RMSE (0.25) and uses the best model for each "
            "property. Metrics are held-out test-set values from the training run.")},
        {"type": "table", "caption": "Held-out performance and EMSI-selected model",
         "columns": ["Property", "Selected model", "R2 RF", "R2 GB", "R2 ANN", "MAE (selected)", "RMSE (selected)"],
         "rows": rows},
    ]


def _recommendation_section(ctx, req):
    result = svc.run_recommendation(ctx, req["constraints"], req.get("weights"))
    blocks = [
        {"type": "paragraph", "text": (
            "Materials are filtered by the hard engineering constraints below and the remaining records are "
            "ranked by a weighted, min-max-normalized multi-criteria score (0-100). Cost and density are "
            "minimized; all other criteria are maximized. Only the best record of each grade is listed.")},
        {"type": "kv", "items": _constraint_items(req["constraints"])
         + [["Records meeting constraints", f"{result['feasible_count']} of {result['total_records']}"]]},
        {"type": "table", "caption": "Criteria weights (normalized)",
         "columns": ["Criterion", "Weight"],
         "rows": [[svc.CRITERIA_LABELS[k], f"{v * 100:.1f}%"] for k, v in result["weights"].items()]},
    ]
    if result["message"]:
        blocks.append({"type": "paragraph", "text": result["message"]})
        return blocks
    res = result["results"]
    blocks += [
        {"type": "table", "caption": "Recommended materials",
         "columns": ["Rank", "Material", "Category", "Score", "Tensile (MPa)", "Yield (MPa)", "Density", "Cost (USD/kg)", "Sustain."],
         "rows": [[r["Rank"], r["Material_Name"], r["Material_Category"], _n(r["Match_Score"], 1),
                   _n(r["Tensile_Strength_MPa"], 0), _n(r["Yield_Strength_MPa"], 0), _n(r["Density_g_cm3"]),
                   _n(r["Cost_USD_per_kg"]), _n(r["Sustainability_Score_0to100"], 0)] for r in res]},
        {"type": "bars", "title": "Match score", "labels": [r["Material_Name"] for r in res],
         "values": [r["Match_Score"] for r in res]},
        {"type": "paragraph", "text": (
            f"Top recommendation: {res[0]['Material_Name']} (match score {_n(res[0]['Match_Score'], 1)}/100), "
            f"typically used for {res[0]['Recommended_Application']}.")},
    ]
    return blocks


def _ahp_section(ctx, req):
    result = svc.run_ahp_topsis(
        ctx, req["constraints"], req["mode"], req["profile"], req.get("custom_weights"),
        include_sensitivity=True, include_risk=True,
    )
    blocks = [
        {"type": "paragraph", "text": (
            "Criteria weights come from the Analytic Hierarchy Process (AHP) and candidates are ranked with "
            "TOPSIS by closeness to the ideal solution (higher is better). "
            f"Weight source: {result['profile']}.")},
        {"type": "table", "caption": "Criteria weights",
         "columns": ["Criterion", "Direction", "Weight"],
         "rows": [[svc.CRITERIA_LABELS[c], "benefit" if c not in ("Cost_USD_per_kg", "Density_g_cm3") else "cost",
                   f"{result['weights'][c] * 100:.1f}%"] for c in CRITERIA]},
    ]
    if result["ahp"]:
        cr = result["ahp"]["consistency_ratio"]
        blocks.append({"type": "paragraph", "text":
                       f"AHP consistency ratio: {cr:.4f} ({'acceptable, below 0.10' if result['ahp']['consistent'] else 'NOT acceptable, above 0.10'})."})
    blocks.append({"type": "kv", "items": _constraint_items(req["constraints"])
                   + [["Feasible records", str(result["pool_size"])]]})
    if result["message"]:
        blocks.append({"type": "paragraph", "text": result["message"]})
        return blocks
    res = result["results"]
    blocks += [
        {"type": "table", "caption": "TOPSIS ranking (one record per grade)",
         "columns": ["Rank", "Material", "Category", "Closeness", "Tensile (MPa)", "Yield (MPa)", "Fatigue (MPa)", "Cost (USD/kg)", "Density"],
         "rows": [[r["Rank"], r["Material_Name"], r["Material_Category"], _n(r["Closeness_Coefficient"], 4),
                   _n(r["Tensile_Strength_MPa"], 0), _n(r["Yield_Strength_MPa"], 0), _n(r["Fatigue_Strength_MPa"], 0),
                   _n(r["Cost_USD_per_kg"]), _n(r["Density_g_cm3"])] for r in res]},
        {"type": "bars", "title": "TOPSIS closeness coefficient", "labels": [r["Material_Name"] for r in res],
         "values": [r["Closeness_Coefficient"] for r in res]},
        {"type": "paragraph", "text": result["explanation"]["summary"]},
        {"type": "paragraph", "text": result["top_two_comparison"]},
    ]
    s = result.get("sensitivity")
    if s:
        blocks.append({"type": "paragraph", "text": (
            f"Weight sensitivity: perturbing each criterion weight by +/-15% and +/-30% kept the top grade "
            f"({s['baseline_top1_name']}) in {s['grade_stability_rate'] * 100:.0f}% of {len(s['rows'])} scenarios.")})
    r = result.get("risk_aware")
    if r:
        verdict = (f"the risk-aware top grade differs ({r['risk_top1_name']})" if r["top1_grade_changed"]
                   else "the risk-aware top grade is unchanged")
        blocks.append({"type": "paragraph", "text":
                       f"Risk-aware check (advisory): using lower-bound strength predictions, {verdict}. {r['note']}"})
    return blocks


def _comparison_section(ctx, req):
    ids = list(dict.fromkeys(req.get("material_ids") or []))
    if len(ids) < 2:
        return [{"type": "paragraph", "text":
                 "No comparison included: select at least two materials on the Reports page "
                 "(or add them in the Material Comparison module) to include a comparison."}]
    result = svc.compare_materials(ctx, ids, req["profile"] if req["profile"] in svc.APPLICATION_PROFILES
                                   else "General Engineering")
    mats = result["materials"]
    columns = ["Property"] + [f"{m['Material_Name']} ({m['Material_ID']})" for m in mats]
    rows = []
    for p in result["properties"]:
        row = [f"{p['label']} {('(' + p['unit'] + ')') if p['unit'] else ''}".strip()]
        for m in mats:
            v = p["values"][m["Material_ID"]]
            cell = v if isinstance(v, str) else _n(v, 2 if abs(v) < 100 else 0)
            row.append(("* " if m["Material_ID"] in p["best_ids"] else "") + str(cell))
        rows.append(row)
    ranking = result["topsis"]["ranking"]
    return [
        {"type": "paragraph", "text": "An asterisk (*) marks the best value for each property where a direction is defined "
                                       "(higher is better, except density and cost). Thermal conductivity, elastic modulus and "
                                       "melting point are application dependent and are not scored."},
        {"type": "table", "caption": "Property comparison", "columns": columns, "rows": rows},
        {"type": "table", "caption": f"TOPSIS among the selected materials ({result['topsis']['profile']} profile)",
         "columns": ["Rank", "Material", "Closeness"],
         "rows": [[r["Rank"], f"{r['Material_Name']} ({r['Material_ID']})", _n(r["Closeness_Coefficient"], 4)] for r in ranking]},
        {"type": "paragraph", "text": result["topsis"]["note"]},
    ]


def _explainability_section(ctx, req):
    model = svc.explain_model(ctx)
    rf = model["feature_importance"]["RandomForest"]
    rows = []
    for target in ctx.target_cols:
        top = sorted(rf[target].items(), key=lambda kv: kv[1], reverse=True)[:3]
        rows.append([svc.TARGET_LABELS[target][0]] +
                     [f"{model['feature_labels'][k]} ({v * 100:.0f}%)" for k, v in top])
    blocks = [
        {"type": "paragraph", "text": (
            "Global explainability: the three most influential input features per property according to "
            "the Random Forest feature importances. Per-prediction Kernel-SHAP explanations are available "
            "in the Explainable AI module.")},
        {"type": "table", "caption": "Top Random Forest feature importances", "columns": ["Property", "1st", "2nd", "3rd"], "rows": rows},
    ]
    try:
        ahp = svc.run_ahp_topsis(ctx, req["constraints"], req["mode"], req["profile"], req.get("custom_weights"),
                                 include_sensitivity=False, include_risk=False)
        if ahp["results"]:
            ex = ahp["explanation"]
            blocks.append({"type": "table", "caption": f"Why {ex['Material_Name']} ranks first ({ahp['profile']})",
                           "columns": ["Criterion", "Weight", "Normalized value", "Weighted value", "Direction"],
                           "rows": [[svc.CRITERIA_LABELS[b["Criterion"]], f"{b['Weight'] * 100:.1f}%", _n(b["Normalized_Value"], 4),
                                     _n(b["Weighted_Contribution"], 4), b["Direction"]] for b in ex["breakdown"]]})
            blocks.append({"type": "paragraph", "text": ex["summary"]})
    except svc.ServiceError:
        pass
    return blocks


_BUILDERS = {
    "dataset": lambda ctx, req: _dataset_section(ctx),
    "models": lambda ctx, req: _models_section(ctx),
    "recommendation": _recommendation_section,
    "ahp_topsis": _ahp_section,
    "comparison": _comparison_section,
    "explainability": _explainability_section,
}


def build_report_data(ctx: svc.Context, req: dict) -> dict:
    wanted = [s for s in ALL_SECTIONS if s in req["sections"]]  # canonical order, ignore duplicates
    unknown = [s for s in req["sections"] if s not in ALL_SECTIONS]
    if unknown:
        raise svc.ServiceError(f"Unknown report section(s): {unknown}. Allowed: {ALL_SECTIONS}")
    if not wanted:
        raise svc.ServiceError("Select at least one report section.")
    sections = [{"id": s, "title": SECTION_TITLES[s], "blocks": _BUILDERS[s](ctx, req)} for s in wanted]
    return svc.clean({
        "title": req["title"],
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "sections": sections,
    })


def render_pdf(report: dict) -> bytes:
    return render_report_pdf(report)
