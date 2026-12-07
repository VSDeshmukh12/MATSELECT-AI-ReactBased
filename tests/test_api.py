"""
Integration tests for the MATSELECT AI decision modules.

Run from the project root:   python -m pytest tests -q

Every test compares the HTTP result with a direct call to the original src/
engine, so the web layer cannot silently drift from the algorithms.
"""
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
warnings.filterwarnings("ignore")

from fastapi.testclient import TestClient  # noqa: E402

import api.main as main  # noqa: E402
from src import recommend as rec  # noqa: E402
from src.application_profiles import APPLICATION_PROFILES, BENEFIT_FLAGS, CRITERIA, get_profile_weights  # noqa: E402
from src.topsis import topsis  # noqa: E402

DF = pd.read_csv(ROOT / "data" / "materials_dataset.csv")


@pytest.fixture(scope="module")
def client():
    return TestClient(main.app)


@pytest.fixture(autouse=True)
def isolated_feedback(tmp_path, monkeypatch):
    monkeypatch.setattr(main.CONTEXT, "feedback_path", tmp_path / "feedback_log.csv")


# ------------------------------------------------------------ existing API
def test_existing_endpoints_still_work(client):
    assert client.get("/api/health").json()["status"] == "healthy"
    assert set(client.get("/api/options").json()) == {"Material_Category", "Corrosion_Resistance", "Recyclability"}
    body = dict(Material_Category="Ferrous Metal", Density_g_cm3=7.85, Melting_Point_C=1450, Max_Service_Temp_C=500,
                Cost_USD_per_kg=2.5, Corrosion_Resistance="Medium", Machinability_Index_1to10=6,
                Sustainability_Score_0to100=65, Recyclability="Yes")
    r = client.post("/api/predict", json=body).json()
    assert r["success"] and len(r["predictions"]) == 5


# ----------------------------------------------------------- dataset info
def test_dataset_summary_matches_csv(client):
    s = client.get("/api/dataset/summary").json()
    assert s["records"] == len(DF) == 1000
    assert s["unique_materials"] == DF.Material_Name.nunique()
    assert s["ranges"]["Tensile_Strength_MPa"]["max"] == DF.Tensile_Strength_MPa.max()
    assert len(client.get("/api/materials").json()["materials"]) == len(DF)


# --------------------------------------------------------- recommendation
def test_recommend_matches_engine(client):
    c = dict(min_tensile=300, min_yield=200, max_density=5.0, max_cost=15, top_n=8)
    r = client.post("/api/recommend", json={"constraints": c}).json()
    expected, err = rec.recommend_materials(min_tensile=300, min_yield=200, max_density=5.0, max_cost=15, top_n=8, df=DF)
    assert err is None
    assert [x["Material_ID"] for x in r["results"]] == expected["Material_ID"].tolist()
    assert [x["Match_Score"] for x in r["results"]] == expected["Match_Score"].tolist()
    assert [x["Rank"] for x in r["results"]] == list(range(1, len(expected) + 1))
    assert all(x["Tensile_Strength_MPa"] >= 300 and x["Density_g_cm3"] <= 5.0 for x in r["results"])
    assert len({x["Material_Name"] for x in r["results"]}) == len(r["results"])  # one record per grade
    assert abs(sum(r["weights"].values()) - 1) < 1e-9


def test_recommend_custom_weights_change_ranking(client):
    base = client.post("/api/recommend", json={"constraints": {"top_n": 5}}).json()
    cost_only = {k: 0 for k in base["weights"]} | {"Cost_USD_per_kg": 1}
    r = client.post("/api/recommend", json={"constraints": {"top_n": 5}, "weights": cost_only}).json()
    costs = [x["Cost_USD_per_kg"] for x in r["results"]]
    assert costs == sorted(costs) and r["results"][0]["Match_Score"] == 100.0


def test_recommend_no_feasible_and_validation(client):
    r = client.post("/api/recommend", json={"constraints": {"min_tensile": 99999}}).json()
    assert r["results"] == [] and "No materials" in r["message"] and r["feasible_count"] == 0
    assert client.post("/api/recommend", json={"constraints": {"min_tensile": -1}}).status_code == 422
    assert client.post("/api/recommend", json={"weights": {"Bogus": 1}}).status_code == 422
    assert client.post("/api/recommend", json={"weights": {"Cost_USD_per_kg": -1}}).status_code == 422
    allzero = {k: 0 for k in ["Tensile_Strength_MPa", "Yield_Strength_MPa", "Fatigue_Strength_MPa",
                              "Sustainability_Score_0to100", "Machinability_Index_1to10", "Cost_USD_per_kg", "Density_g_cm3"]}
    assert client.post("/api/recommend", json={"weights": allzero}).status_code == 422


# ---------------------------------------------------------------- compare
def test_compare(client):
    ids = ["MAT0730", "MAT0292", "MAT0001"]
    r = client.post("/api/compare", json={"material_ids": ids, "profile": "Aerospace"}).json()
    assert [m["Material_ID"] for m in r["materials"]] == ids
    dens = next(p for p in r["properties"] if p["key"] == "Density_g_cm3")
    lowest = min(dens["values"], key=dens["values"].get)
    assert dens["best_ids"] == [lowest]
    for p in r["properties"]:
        for mid, v in p["values"].items():
            col = p["key"]
            assert v == DF.set_index("Material_ID").loc[mid, col]
    for row in r["radar"]:
        assert all(0 <= row[i] <= 1 for i in ids)
    w, _ = get_profile_weights("Aerospace")
    exp = topsis(DF.set_index("Material_ID").loc[ids, CRITERIA], w, BENEFIT_FLAGS)
    assert [x["Material_ID"] for x in r["topsis"]["ranking"]] == exp.index.tolist()
    assert sum(r["wins"].values()) > 0


def test_compare_validation(client):
    assert client.post("/api/compare", json={"material_ids": ["MAT0001"]}).status_code == 422
    assert client.post("/api/compare", json={"material_ids": ["MAT0001", "MAT0001"]}).status_code == 422
    assert client.post("/api/compare", json={"material_ids": ["MAT0001", "NOPE"]}).status_code == 404
    assert client.post("/api/compare", json={"material_ids": ["MAT0001", "MAT0002"], "profile": "x"}).status_code == 404
    assert client.post("/api/compare", json={"material_ids": [f"MAT000{i}" for i in range(1, 7)]}).status_code == 422


# ------------------------------------------------------------- AHP-TOPSIS
def test_profiles(client):
    p = client.get("/api/profiles").json()
    assert [x["name"] for x in p["profiles"]] == list(APPLICATION_PROFILES)
    for x in p["profiles"]:
        assert abs(sum(x["weights"].values()) - 1) < 1e-9 and x["consistent"]


@pytest.mark.parametrize("profile", list(APPLICATION_PROFILES))
def test_ahp_topsis_matches_engine(client, profile):
    r = client.post("/api/ahp-topsis/run", json={"profile": profile, "constraints": {"min_tensile": 300, "top_n": 6}}).json()
    w, ahp = get_profile_weights(profile)
    disp, dm, err = rec.recommend_materials_ahp_topsis(w, min_tensile=300, top_n=6, df=DF)
    assert [x["Material_ID"] for x in r["results"]] == disp.index.tolist()
    assert [x["Closeness_Coefficient"] for x in r["results"]] == disp["Closeness_Coefficient"].tolist()
    assert [x["Rank"] for x in r["results"]] == list(range(1, len(disp) + 1))
    assert r["pool_size"] == len(dm)
    assert r["ahp"]["consistency_ratio"] == pytest.approx(ahp["consistency_ratio"])
    # the explanation is for the top-ranked material, not an arbitrary row
    assert r["explanation"]["Material_ID"] == r["results"][0]["Material_ID"]
    assert r["explanation"]["rank"] == 1
    assert abs(sum(b["Weight"] for b in r["explanation"]["breakdown"]) - 1) < 1e-9


def test_sensitivity_and_risk_blocks(client):
    r = client.post("/api/ahp-topsis/run", json={"profile": "General Engineering"}).json()
    s = r["sensitivity"]
    assert len(s["rows"]) == 7 * 4 and 0 <= s["grade_stability_rate"] <= 1
    assert s["grade_stability_rate"] >= s["record_stability_rate"]  # grade-level can only be more stable
    k = r["risk_aware"]
    assert k["advisory_only"] and k["shortlist"] and len({x["Material_Name"] for x in k["shortlist"]}) == len(k["shortlist"])
    r2 = client.post("/api/ahp-topsis/run", json={"include_sensitivity": False, "include_risk": False}).json()
    assert "sensitivity" not in r2 and "risk_aware" not in r2


def test_custom_weights_and_validation(client):
    only_cost = {c: 0 for c in CRITERIA} | {"Cost_USD_per_kg": 5}
    r = client.post("/api/ahp-topsis/run", json={"mode": "custom", "custom_weights": only_cost,
                                                 "include_risk": False, "include_sensitivity": False}).json()
    assert r["weights"]["Cost_USD_per_kg"] == 1.0 and r["ahp"] is None
    costs = DF.set_index("Material_ID").loc[[x["Material_ID"] for x in r["results"]], "Cost_USD_per_kg"].tolist()
    assert costs == sorted(costs)
    assert client.post("/api/ahp-topsis/run", json={"mode": "custom"}).status_code == 422
    assert client.post("/api/ahp-topsis/run", json={"mode": "custom", "custom_weights": {"Cost_USD_per_kg": 1}}).status_code == 422
    assert client.post("/api/ahp-topsis/run", json={"mode": "custom", "custom_weights": {c: 0 for c in CRITERIA}}).status_code == 422
    assert client.post("/api/ahp-topsis/run", json={"profile": "Nope"}).status_code == 404
    empty = client.post("/api/ahp-topsis/run", json={"constraints": {"min_tensile": 99999}}).json()
    assert empty["results"] == [] and "No materials" in empty["message"]


def test_explain_specific_material(client):
    r = client.post("/api/ahp-topsis/run", json={"profile": "Aerospace", "include_risk": False,
                                                 "include_sensitivity": False}).json()
    second = r["results"][1]["Material_ID"]
    r2 = client.post("/api/ahp-topsis/run", json={"profile": "Aerospace", "explain_material_id": second,
                                                  "include_risk": False, "include_sensitivity": False}).json()
    assert r2["explanation"]["Material_ID"] == second and r2["explanation"]["rank"] == 2
    bad = client.post("/api/ahp-topsis/run", json={"explain_material_id": "NOPE"})
    assert bad.status_code == 404


# --------------------------------------------------------- feedback loop
def test_feedback_and_closed_loop(client):
    base = {"constraints": {"top_n": 8}, "profile": "Aerospace"}
    p = client.post("/api/ahp-topsis/closed-loop", json=base).json()
    assert p["changed"] is False and "No feedback" in p["explanation"]
    res = client.post("/api/ahp-topsis/run", json=base | {"include_risk": False, "include_sensitivity": False}).json()["results"]
    for i, row in enumerate(res[:3]):
        client.post("/api/feedback", json={"application_profile": "Aerospace", "material_name": row["Material_Name"],
                                           "rank": i + 1, "rating": "accept"})
    only_accept = client.post("/api/ahp-topsis/closed-loop", json=base).json()
    assert only_accept["changed"] is False
    last = res[-1]
    s = client.post("/api/feedback", json={"application_profile": "Aerospace", "material_name": last["Material_Name"],
                                           "rank": 8, "rating": "reject", "comment": "=cmd too heavy"}).json()
    assert s["total"] == 4 and s["accepted"] == 3 and s["rejected"] == 1
    assert s["recent"][0]["comment"].startswith("'=")  # spreadsheet-formula guard
    p2 = client.post("/api/ahp-topsis/closed-loop", json=base).json()
    assert p2["changed"] and abs(sum(p2["proposed_weights"].values()) - 1) < 1e-9
    assert all(abs(p2["proposed_weights"][c] - p2["current_weights"][c]) <= 0.05 + 1e-9 for c in CRITERIA)
    assert client.post("/api/feedback", json={"application_profile": "x", "material_name": "Unobtainium",
                                              "rank": 1, "rating": "accept"}).status_code == 404
    assert client.post("/api/feedback", json={"application_profile": "x", "material_name": "Brass",
                                              "rank": 1, "rating": "maybe"}).status_code == 422


# ------------------------------------------------------------- explainable AI
PRED = dict(Material_Category="Non-Ferrous Metal", Density_g_cm3=2.78, Melting_Point_C=640, Max_Service_Temp_C=200,
            Cost_USD_per_kg=4.1, Corrosion_Resistance="Medium", Machinability_Index_1to10=7,
            Sustainability_Score_0to100=80, Recyclability="Yes")


def test_explain_prediction_is_consistent_with_predict(client):
    ex = client.post("/api/explain/prediction", json=PRED).json()
    pr = client.post("/api/predict", json=PRED).json()
    for t, v in pr["predictions"].items():
        assert ex["predictions"][t] == pytest.approx(v, abs=1e-3)
        tgt = ex["targets"][t]
        assert tgt["model"] == pr["selected_models"][t]
        # SHAP additivity: base + sum(phi) == prediction
        assert tgt["base_value"] + sum(c["phi"] for c in tgt["contributions"]) == pytest.approx(tgt["prediction"], abs=1e-6)
        assert tgt["additivity_error"] < 1e-6 and tgt["shap_method"] == "exact"
        assert len(tgt["contributions"]) == 9
        mags = [abs(c["phi"]) for c in tgt["contributions"]]
        assert mags == sorted(mags, reverse=True)
        band = tgt["random_forest_spread"]
        assert band["lower_p5"] <= band["mean"] <= band["upper_p95"]


def test_explain_prediction_deterministic_and_validated(client):
    a = client.post("/api/explain/prediction", json=PRED).json()["targets"]["Tensile_Strength_MPa"]["contributions"]
    b = client.post("/api/explain/prediction", json=PRED).json()["targets"]["Tensile_Strength_MPa"]["contributions"]
    assert a == b
    assert client.post("/api/explain/prediction", json=PRED | {"Recyclability": "Maybe"}).status_code == 422
    assert client.post("/api/explain/prediction", json=PRED | {"Density_g_cm3": -1}).status_code == 422


def test_explain_model(client):
    m = client.get("/api/explain/model").json()
    for model in ("RandomForest", "GradientBoosting"):
        for t, imp in m["feature_importance"][model].items():
            assert sum(imp.values()) == pytest.approx(1.0, abs=1e-6) and len(imp) == 9
    assert m["selected_models"] == main.BEST_MODELS
    for t in m["selected_models"]:
        best = m["selected_models"][t]
        assert best == max(m["emsi_scores"][t], key=m["emsi_scores"][t].get)


def test_material_prefill(client):
    r = client.get("/api/materials/MAT0714").json()
    assert r["Material_Name"] == "Aluminum 7075" and set(r["features"]) == set(main.FEATURE_COLS)
    assert client.get("/api/materials/NOPE").status_code == 404


# ----------------------------------------------------------------- reports
def test_report_preview_and_pdf(client):
    req = {"constraints": {"min_tensile": 300, "max_density": 5, "max_cost": 15, "top_n": 6},
           "profile": "Aerospace", "material_ids": ["MAT0730", "MAT0292"]}
    pv = client.post("/api/reports/preview", json=req).json()
    assert [s["id"] for s in pv["sections"]] == ["dataset", "models", "recommendation", "ahp_topsis", "comparison", "explainability"]
    rec_tbl = next(b for b in next(s for s in pv["sections"] if s["id"] == "recommendation")["blocks"] if b["type"] == "table" and b.get("caption") == "Recommended materials")
    expected, _ = rec.recommend_materials(min_tensile=300, max_density=5, max_cost=15, top_n=6, df=DF)
    assert [r[1] for r in rec_tbl["rows"]] == expected["Material_Name"].tolist()
    pdf = client.post("/api/reports/pdf", json=req)
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf" and pdf.content[:5] == b"%PDF-"
    sub = client.post("/api/reports/preview", json={"sections": ["models", "dataset"]}).json()
    assert [s["id"] for s in sub["sections"]] == ["dataset", "models"]
    assert client.post("/api/reports/preview", json={"sections": []}).status_code == 422
    assert client.post("/api/reports/preview", json={"sections": ["bogus"]}).status_code == 422
    nocmp = client.post("/api/reports/preview", json={"sections": ["comparison"]}).json()
    assert "No comparison included" in nocmp["sections"][0]["blocks"][0]["text"]
