"""
HTTP routes for Material Recommendation, Material Comparison, Explainable AI,
AHP-TOPSIS Optimization and Reports.

Registered from api/main.py with ``register(app, ctx, PredictionInput)`` so the
routes share the models, scaler, encoders, metrics and dataset that main.py has
already loaded (nothing is loaded or trained twice).

NOTE: no ``from __future__ import annotations`` here on purpose - the route
signatures use classes that are passed in at registration time.
"""
from typing import Literal, Optional

from fastapi import APIRouter, FastAPI
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from api import services as svc
from api import reporting


class Constraints(BaseModel):
    min_tensile: float = Field(0, ge=0, description="Minimum tensile strength (MPa)")
    min_yield: float = Field(0, ge=0, description="Minimum yield strength (MPa)")
    min_temp_capability: float = Field(0, ge=0, description="Minimum max-service temperature (C)")
    max_cost: Optional[float] = Field(None, ge=0, description="Maximum cost (USD/kg)")
    max_density: Optional[float] = Field(None, ge=0, description="Maximum density (g/cm3)")
    top_n: int = Field(10, ge=1, le=50)


class RecommendRequest(BaseModel):
    constraints: Constraints = Constraints()
    weights: Optional[dict[str, float]] = None


class CompareRequest(BaseModel):
    material_ids: list[str] = Field(min_length=2, max_length=5)
    profile: str = "General Engineering"


class OptimizeRequest(BaseModel):
    constraints: Constraints = Constraints()
    mode: Literal["profile", "custom"] = "profile"
    profile: str = "General Engineering"
    custom_weights: Optional[dict[str, float]] = None
    include_sensitivity: bool = True
    include_risk: bool = True
    explain_material_id: Optional[str] = None


class ClosedLoopRequest(BaseModel):
    constraints: Constraints = Constraints()
    mode: Literal["profile", "custom"] = "profile"
    profile: str = "General Engineering"
    custom_weights: Optional[dict[str, float]] = None


class FeedbackRequest(BaseModel):
    application_profile: str
    material_name: str
    rank: int = Field(ge=1)
    rating: Literal["accept", "reject"]
    comment: str = Field("", max_length=300)


class ReportRequest(BaseModel):
    title: str = Field("MATSELECT AI Engineering Analysis Report", max_length=140)
    sections: list[str] = Field(default_factory=lambda: list(reporting.ALL_SECTIONS))
    constraints: Constraints = Constraints()
    weights: Optional[dict[str, float]] = None
    mode: Literal["profile", "custom"] = "profile"
    profile: str = "General Engineering"
    custom_weights: Optional[dict[str, float]] = None
    material_ids: list[str] = Field(default_factory=list, max_length=5)


def register(app: FastAPI, ctx: svc.Context, prediction_model: type) -> None:
    router = APIRouter(prefix="/api")

    @app.exception_handler(svc.ServiceError)
    async def _service_error_handler(_request, exc: svc.ServiceError):
        return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})

    # ---- Dataset ---------------------------------------------------------
    @router.get("/dataset/summary")
    def dataset_summary():
        return svc.dataset_summary(ctx)

    @router.get("/materials")
    def materials():
        return {"materials": svc.material_index(ctx)}

    @router.get("/materials/{material_id}")
    def material_features(material_id: str):
        return svc.dataset_material_features(ctx, material_id)

    # ---- Recommendation --------------------------------------------------
    @router.post("/recommend")
    def recommend(body: RecommendRequest):
        return svc.run_recommendation(ctx, body.constraints.model_dump(), body.weights)

    # ---- Comparison ------------------------------------------------------
    @router.post("/compare")
    def compare(body: CompareRequest):
        return svc.compare_materials(ctx, body.material_ids, body.profile)

    # ---- AHP-TOPSIS ------------------------------------------------------
    @router.get("/profiles")
    def profiles():
        return svc.list_profiles()

    @router.post("/ahp-topsis/run")
    def ahp_topsis(body: OptimizeRequest):
        return svc.run_ahp_topsis(
            ctx, body.constraints.model_dump(), body.mode, body.profile, body.custom_weights,
            body.include_sensitivity, body.include_risk, body.explain_material_id,
        )

    @router.post("/ahp-topsis/closed-loop")
    def closed_loop(body: ClosedLoopRequest):
        return svc.closed_loop_proposal(
            ctx, body.constraints.model_dump(), body.mode, body.profile, body.custom_weights
        )

    @router.get("/feedback")
    def feedback_get():
        return svc.feedback_summary(ctx)

    @router.post("/feedback")
    def feedback_post(body: FeedbackRequest):
        return svc.submit_feedback(
            ctx, body.application_profile, body.material_name, body.rank, body.rating, body.comment
        )

    # ---- Explainable AI --------------------------------------------------
    @router.post("/explain/prediction")
    def explain_prediction(data: prediction_model):  # type: ignore[valid-type]
        return svc.explain_prediction(ctx, data.model_dump())

    @router.get("/explain/model")
    def explain_model():
        return svc.explain_model(ctx)

    # ---- Reports ---------------------------------------------------------
    @router.post("/reports/preview")
    def report_preview(body: ReportRequest):
        return reporting.build_report_data(ctx, body.model_dump())

    @router.post("/reports/pdf")
    def report_pdf(body: ReportRequest):
        report = reporting.build_report_data(ctx, body.model_dump())
        pdf = reporting.render_pdf(report)
        return Response(
            content=pdf,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="MATSELECT_AI_Report.pdf"'},
        )

    app.include_router(router)
