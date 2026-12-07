# MATSELECT AI - decision modules

## Run
    pip install -r requirements.txt
    uvicorn api.main:app --reload --port 8000     # from the project root
    npm install && npm run dev                    # http://localhost:5173
    npm run build                                 # production build
    python -m pytest tests -q                     # 23 backend integration tests

Set `VITE_API_URL` to point the frontend at a different API address.

## What was added
| Module | Frontend | Backend endpoint(s) | Existing engine reused |
|---|---|---|---|
| Material Recommendation | MaterialRecommendation.tsx | POST /api/recommend | src/recommend.py `recommend_materials` |
| Material Comparison | MaterialComparison.tsx | POST /api/compare | src/topsis.py, application_profiles.py |
| AHP-TOPSIS Optimization | AhpTopsis.tsx | POST /api/ahp-topsis/run, /closed-loop, GET/POST /api/feedback, GET /api/profiles | recommend.py, ahp.py, application_profiles.py, topsis.py, topsis_sensitivity.py, risk_ranking.py, uncertainty.py, closed_loop.py, feedback_system.py |
| Explainable AI | ExplainableAI.tsx, XaiPrediction/Ranking/Model.tsx | POST /api/explain/prediction, GET /api/explain/model | shap_explainer.py, uncertainty.py, recommendation_explainer.py, model_selection.py |
| Reports | Reports.tsx | POST /api/reports/preview, /api/reports/pdf | src/generate_report.py (refactored), all of the above |

New backend files: `api/services.py` (adapters, no algorithms), `api/routes.py`, `api/reporting.py`.
`api/main.py` only gained an appended registration block and the `npm run preview` CORS origins.

## Changes to existing src/ files
* `recommendation_explainer.explain_ranking`: new optional `material_id` argument (default behaviour unchanged).
  Previously it explained whichever row came first in the matrix, not the top-ranked material.
* `generate_report.py`: wrapped in `main()` (it used to build a PDF on import and crash without
  `outputs/best_model.txt` and the plot PNGs); added the reusable `render_report_pdf`.
