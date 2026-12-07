
"""
Intelligent Material Recommendation Engine.

Implements multi-objective material ranking using weighted normalized
scoring and an additional AHP-TOPSIS recommendation method.
"""

import pandas as pd
import numpy as np

DATA_PATH = "data/materials_dataset.csv"

# Which direction is better for each criterion
BENEFIT_COLS = [
    "Tensile_Strength_MPa",
    "Yield_Strength_MPa",
    "Fatigue_Strength_MPa",
    "Thermal_Conductivity_W_mK",
    "Sustainability_Score_0to100",
    "Machinability_Index_1to10",
]

COST_COLS = ["Density_g_cm3", "Cost_USD_per_kg"]


def load_materials():
    return pd.read_csv(DATA_PATH)


def recommend_materials(
    min_tensile=0,
    min_yield=0,
    min_temp_capability=0,
    max_cost=np.inf,
    max_density=np.inf,
    weights=None,
    top_n=10,
    df=None,
):
    """
    Filters materials using engineering constraints and ranks
    the remaining materials using weighted normalized scoring.
    """

    if df is None:
        df = load_materials()

    default_weights = {
        "Tensile_Strength_MPa": 0.20,
        "Yield_Strength_MPa": 0.15,
        "Fatigue_Strength_MPa": 0.10,
        "Sustainability_Score_0to100": 0.15,
        "Machinability_Index_1to10": 0.10,
        "Cost_USD_per_kg": 0.20,
        "Density_g_cm3": 0.10,
    }

    if weights:
        default_weights.update(weights)

    w = default_weights

    # Hard constraint filtering
    filtered = df[
        (df["Tensile_Strength_MPa"] >= min_tensile)
        & (df["Yield_Strength_MPa"] >= min_yield)
        & (df["Max_Service_Temp_C"] >= min_temp_capability)
        & (df["Cost_USD_per_kg"] <= max_cost)
        & (df["Density_g_cm3"] <= max_density)
    ].copy()

    if filtered.empty:
        return filtered, "No materials satisfy the given constraints."

    # Normalize benefit criteria
    norm = pd.DataFrame(index=filtered.index)

    benefit_cols = [
        "Tensile_Strength_MPa",
        "Yield_Strength_MPa",
        "Fatigue_Strength_MPa",
        "Sustainability_Score_0to100",
        "Machinability_Index_1to10",
    ]

    for col in benefit_cols:
        rng = filtered[col].max() - filtered[col].min()

        norm[col] = (
            (filtered[col] - filtered[col].min()) / rng
            if rng > 0
            else 1.0
        )

    # Normalize cost criteria (lower is better)
    for col in ["Cost_USD_per_kg", "Density_g_cm3"]:
        rng = filtered[col].max() - filtered[col].min()

        norm[col] = (
            1 - ((filtered[col] - filtered[col].min()) / rng)
            if rng > 0
            else 1.0
        )

    # Calculate weighted score
    score = sum(
        norm[col] * w.get(col, 0)
        for col in norm.columns
    )

    total_weight = sum(w.values())

    if total_weight <= 0:
        return filtered, "Total recommendation weight must be positive."

    filtered["Match_Score"] = (
        score / total_weight * 100
    ).round(1)

    # Rank materials
    ranked = (
        filtered.sort_values("Match_Score", ascending=False)
        .drop_duplicates(subset=["Material_Name"], keep="first")
        .head(top_n)
    )

    cols_to_show = [
        "Material_ID",
        "Material_Name",
        "Material_Category",
        "Match_Score",
        "Tensile_Strength_MPa",
        "Yield_Strength_MPa",
        "Density_g_cm3",
        "Cost_USD_per_kg",
        "Sustainability_Score_0to100",
        "Recommended_Application",
    ]

    return ranked[cols_to_show].reset_index(drop=True), None


if __name__ == "__main__":
    # Example recommendation
    result, err = recommend_materials(
        min_tensile=300,
        min_yield=200,
        max_density=5.0,
        max_cost=15,
        top_n=10,
    )

    if err:
        print(err)
    else:
        print(result.to_string(index=False))


# =============================================================================
# AHP-TOPSIS RECOMMENDATION ENGINE
# Additional reconstructed implementation
# =============================================================================

try:
    from application_profiles import (
        CRITERIA as _AHP_CRITERIA,
        BENEFIT_FLAGS as _AHP_BENEFIT_FLAGS,
    )
    from topsis import topsis as _topsis

except ImportError:
    from src.application_profiles import (
        CRITERIA as _AHP_CRITERIA,
        BENEFIT_FLAGS as _AHP_BENEFIT_FLAGS,
    )
    from src.topsis import topsis as _topsis


def recommend_materials_ahp_topsis(
    weights: dict,
    min_tensile=0,
    min_yield=0,
    min_temp_capability=0,
    max_cost=np.inf,
    max_density=np.inf,
    top_n=10,
    df=None,
):
    """
    Advanced recommendation engine.

    Applies engineering constraints and ranks feasible materials
    using AHP-derived weights and TOPSIS.

    Returns:
        ranked display DataFrame,
        decision matrix,
        error message or None.
    """

    if df is None:
        df = load_materials()

    # Apply engineering constraints
    filtered = df[
        (df["Tensile_Strength_MPa"] >= min_tensile)
        & (df["Yield_Strength_MPa"] >= min_yield)
        & (df["Max_Service_Temp_C"] >= min_temp_capability)
        & (df["Cost_USD_per_kg"] <= max_cost)
        & (df["Density_g_cm3"] <= max_density)
    ].copy()

    if filtered.empty:
        return None, None, "No materials satisfy the given constraints."

    # Prepare decision matrix
    filtered = filtered.set_index("Material_ID")

    decision_matrix = filtered[_AHP_CRITERIA]

    # Apply TOPSIS ranking
    ranked_all = _topsis(
        decision_matrix,
        weights,
        _AHP_BENEFIT_FLAGS,
    )

    # Remove duplicate material grades from displayed shortlist
    unique_grade_mask = ~filtered.loc[
        ranked_all.index, "Material_Name"
    ].duplicated()

    ranked = ranked_all.loc[unique_grade_mask].head(top_n)

    # Prepare final display
    display = filtered.loc[
        ranked.index,
        ["Material_Name", "Material_Category"],
    ].join(
        ranked[
            ["Closeness_Coefficient", "TOPSIS_Rank"]
            + _AHP_CRITERIA
        ]
    )

    return display, decision_matrix, None

