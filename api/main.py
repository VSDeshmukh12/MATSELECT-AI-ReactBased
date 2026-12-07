import sys
import json
from pathlib import Path

import joblib
import pandas as pd
import numpy as np

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src.model_selection import select_best_model_per_property, predict_with_emsi

MODELS_DIR = ROOT / "models"
METRICS_PATH = ROOT / "outputs" / "model_metrics.json"

FEATURE_COLS = [
    "Material_Category",
    "Density_g_cm3",
    "Melting_Point_C",
    "Max_Service_Temp_C",
    "Cost_USD_per_kg",
    "Corrosion_Resistance",
    "Machinability_Index_1to10",
    "Sustainability_Score_0to100",
    "Recyclability",
]

TARGET_COLS = [
    "Tensile_Strength_MPa",
    "Yield_Strength_MPa",
    "Hardness_HB",
    "Fatigue_Strength_MPa",
    "Thermal_Conductivity_W_mK",
]

app = FastAPI(
    title="MATSELECT AI API",
    description="Intelligent Material Selection and Property Prediction",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173", "http://127.0.0.1:5173",
        "http://localhost:4173", "http://127.0.0.1:4173",  # `npm run preview`
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load saved ML components
try:
    MODELS = {
        name: joblib.load(MODELS_DIR / f"{name}.joblib")
        for name in ["RandomForest", "GradientBoosting", "ANN_MLP"]
    }

    SCALER = joblib.load(MODELS_DIR / "scaler.joblib")
    ENCODERS = joblib.load(MODELS_DIR / "encoders.joblib")

    with open(METRICS_PATH, "r", encoding="utf-8") as file:
        METRICS = json.load(file)

    BEST_MODELS = select_best_model_per_property(METRICS)

except Exception as exc:
    raise RuntimeError(f"Could not load ML components: {exc}") from exc


class PredictionInput(BaseModel):
    Material_Category: str
    Density_g_cm3: float = Field(ge=0)
    Melting_Point_C: float
    Max_Service_Temp_C: float
    Cost_USD_per_kg: float = Field(ge=0)
    Corrosion_Resistance: str
    Machinability_Index_1to10: float = Field(ge=1, le=10)
    Sustainability_Score_0to100: float = Field(ge=0, le=100)
    Recyclability: str


@app.get("/")
def home():
    return {
        "message": "MATSELECT AI API is running",
        "version": "1.0.0",
    }


@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "models_loaded": list(MODELS.keys()),
        "prediction_targets": TARGET_COLS,
    }


@app.get("/api/options")
def options():
    return {
        "Material_Category": ENCODERS["Material_Category"].classes_.tolist(),
        "Corrosion_Resistance": ENCODERS["Corrosion_Resistance"].classes_.tolist(),
        "Recyclability": ENCODERS["Recyclability"].classes_.tolist(),
    }


@app.get("/api/model-performance")
def model_performance():
    return {
        "metrics": METRICS,
        "selected_models": BEST_MODELS,
    }


@app.post("/api/predict")
def predict(data: PredictionInput):
    try:
        row = data.model_dump()

        # Validate and encode categorical inputs
        for column in [
            "Material_Category",
            "Corrosion_Resistance",
            "Recyclability",
        ]:
            encoder = ENCODERS[column]
            if row[column] not in encoder.classes_:
                raise HTTPException(
                    status_code=422,
                    detail=f"Invalid {column}. Allowed values: {encoder.classes_.tolist()}",
                )
            row[column] = int(encoder.transform([row[column]])[0])

        # Keep the exact feature order used during model training
        input_df = pd.DataFrame(
            [[row[column] for column in FEATURE_COLS]],
            columns=FEATURE_COLS,
        )

        scaled_input = SCALER.transform(input_df)

        predictions = predict_with_emsi(
            MODELS,
            scaled_input,
            TARGET_COLS,
            BEST_MODELS,
        )

        result = {
            target: round(float(predictions[0, index]), 3)
            for index, target in enumerate(TARGET_COLS)
        }

        return {
            "success": True,
            "predictions": result,
            "selected_models": BEST_MODELS,
            "method": "EMSI property-wise model selection",
        }

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Prediction failed: {str(exc)}",
        ) from exc


# ---------------------------------------------------------------------------
# Decision modules: Recommendation, Comparison, Explainable AI,
# AHP-TOPSIS Optimization and Reports.
# They reuse the models, scaler, encoders, metrics and dataset loaded above and
# delegate all computation to the existing modules in src/ (see api/services.py).
# ---------------------------------------------------------------------------
from api import services as _services  # noqa: E402
from api.routes import register as _register_routes  # noqa: E402

CONTEXT = _services.build_context(
    ROOT, MODELS, SCALER, ENCODERS, METRICS, BEST_MODELS, FEATURE_COLS, TARGET_COLS
)
_register_routes(app, CONTEXT, PredictionInput)
