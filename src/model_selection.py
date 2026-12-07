"""
=============================================================================
 RECONSTRUCTED / NEWLY WRITTEN MODULE
 Rewritten from scratch per the documented spec ("EMSI model selection").
 Not recovered from the original project files.
=============================================================================

EMSI - Engineering Model Selection Index.

Rather than picking a single "best overall" model (as the baseline
train_models.py does via mean R2), EMSI scores each trained model
*per predicted property* using a weighted combination of normalized R2,
MAE, and RMSE (each metric normalized 0-1 across the competing models for
that property, so scale differences between properties don't distort the
comparison). The property-wise winners are then used together as a
"hybrid" ensemble: each mechanical property is predicted by whichever
model scored best for that specific property.

This module only *selects*; it never fabricates metrics. If
outputs/model_metrics.json is missing or a model referenced in it has no
corresponding .joblib file, callers get a clear error rather than a
silent fallback.
"""
import json
import os
import numpy as np

METRICS_PATH = "outputs/model_metrics.json"

DEFAULT_METRIC_WEIGHTS = {"R2": 0.5, "MAE": 0.25, "RMSE": 0.25}


def load_metrics(path: str = METRICS_PATH):
    if not os.path.exists(path):
        raise FileNotFoundError(
            f"{path} not found. Run `python src/train_models.py` to generate it "
            "before using EMSI-based model selection."
        )
    with open(path) as f:
        return json.load(f)


def compute_emsi_scores(metrics: dict, metric_weights: dict = None):
    """
    metrics: {model_name: {property_name: {"R2":.., "MAE":.., "RMSE":..}}}
    Returns {property_name: {model_name: emsi_score}} (higher = better).
    """
    mw = metric_weights or DEFAULT_METRIC_WEIGHTS
    model_names = list(metrics.keys())
    if not model_names:
        raise ValueError("No models found in metrics.")
    properties = list(metrics[model_names[0]].keys())

    scores = {prop: {} for prop in properties}
    for prop in properties:
        r2 = np.array([metrics[m][prop]["R2"] for m in model_names])
        mae = np.array([metrics[m][prop]["MAE"] for m in model_names])
        rmse = np.array([metrics[m][prop]["RMSE"] for m in model_names])

        def norm_higher_better(x):
            rng = x.max() - x.min()
            return np.ones_like(x) if rng == 0 else (x - x.min()) / rng

        def norm_lower_better(x):
            rng = x.max() - x.min()
            return np.ones_like(x) if rng == 0 else (x.max() - x) / rng

        r2_n = norm_higher_better(r2)
        mae_n = norm_lower_better(mae)
        rmse_n = norm_lower_better(rmse)

        emsi = mw["R2"] * r2_n + mw["MAE"] * mae_n + mw["RMSE"] * rmse_n
        for m, s in zip(model_names, emsi):
            scores[prop][m] = float(round(s, 6))
    return scores


def select_best_model_per_property(metrics: dict = None, metric_weights: dict = None):
    """Returns {property_name: best_model_name} using EMSI scores."""
    metrics = metrics or load_metrics()
    scores = compute_emsi_scores(metrics, metric_weights)
    return {prop: max(model_scores, key=model_scores.get) for prop, model_scores in scores.items()}


def predict_with_emsi(models: dict, X_scaled, target_cols: list, best_per_property: dict = None):
    """
    models: {model_name: fitted_estimator} already loaded (e.g. via joblib).
    X_scaled: 2D array, already scaled the same way as training.
    target_cols: ordered list of target property names (must match training order).
    best_per_property: optional precomputed {property: model_name}; computed via
                        EMSI from outputs/model_metrics.json if not supplied.

    Returns an (n_samples, n_targets) array where column j comes from the
    model selected as best for target_cols[j].
    """
    best_per_property = best_per_property or select_best_model_per_property()
    missing_models = {m for m in best_per_property.values() if m not in models}
    if missing_models:
        raise RuntimeError(
            f"EMSI selected model(s) {missing_models} not found among loaded models "
            f"{list(models.keys())}. Cannot fabricate predictions from a missing model."
        )

    n = X_scaled.shape[0]
    out = np.zeros((n, len(target_cols)))
    cache = {}
    for j, target in enumerate(target_cols):
        model_name = best_per_property[target]
        if model_name not in cache:
            cache[model_name] = models[model_name].predict(X_scaled)
        out[:, j] = cache[model_name][:, j]
    return out


if __name__ == "__main__":
    m = load_metrics()
    scores = compute_emsi_scores(m)
    best = select_best_model_per_property(m)
    for prop, model_scores in scores.items():
        print(prop, {k: round(v, 3) for k, v in model_scores.items()}, "-> best:", best[prop])
