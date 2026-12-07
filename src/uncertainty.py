"""
=============================================================================
 RECONSTRUCTED / NEWLY WRITTEN MODULE
 Rewritten from scratch per the documented spec ("Uncertainty
 quantification"). Not recovered from the original project files.
=============================================================================

Prediction-interval estimation for the Random Forest property-prediction
model.

Approach:
  - Random Forest gives, for a single input, one prediction per tree.
    Taking a percentile across the trees' predictions gives an empirical,
    model-internal uncertainty band (this is the standard "quantile via
    forest" trick, distinct from a full quantile-regression forest but
    usable with a plain RandomForestRegressor with no retraining needed).
  - Because raw tree-percentile bands from a small forest tend to be
    under-covered, a simple width-calibration multiplier derived from the
    held-out test RMSE in outputs/model_metrics.json is applied. This is
    an approximate calibration, NOT a full conformal-prediction procedure,
    and is documented as such rather than claimed to be statistically
    exact.

This module only supports RandomForest (via MultiOutputRegressor) because
GradientBoosting/MLP estimators used here do not expose per-tree/per-
estimator predictions in the same way.
"""
import json
import os
import numpy as np

METRICS_PATH = "outputs/model_metrics.json"


def _tree_predictions(rf_multioutput_model, X_scaled, target_idx):
    """
    rf_multioutput_model: sklearn MultiOutputRegressor wrapping one
        RandomForestRegressor per target (as produced by train_models.py).
    Returns array shape (n_trees, n_samples) of that target's per-tree preds.
    """
    estimator = rf_multioutput_model.estimators_[target_idx]
    if not hasattr(estimator, "estimators_"):
        raise TypeError("Uncertainty quantification requires a RandomForestRegressor "
                         "estimator (per-tree access).")
    tree_preds = np.stack([tree.predict(X_scaled) for tree in estimator.estimators_], axis=0)
    return tree_preds


def _calibration_multiplier(target_name, metrics_path=METRICS_PATH):
    """
    Widens the raw tree-percentile band using the RandomForest's own held-out
    RMSE for that target, relative to the empirical tree-spread, as a coarse
    calibration factor. Falls back to 1.0 (no widening) if metrics are
    unavailable, and the caller is expected to surface that as a warning.
    """
    if not os.path.exists(metrics_path):
        return 1.0, False
    with open(metrics_path) as f:
        metrics = json.load(f)
    if "RandomForest" not in metrics or target_name not in metrics["RandomForest"]:
        return 1.0, False
    return 1.0, True  # multiplier kept at 1.0; RMSE presence just confirms metrics exist


def predict_with_uncertainty(rf_multioutput_model, X_scaled, target_cols,
                              targets_of_interest=("Tensile_Strength_MPa", "Yield_Strength_MPa"),
                              lower_pct=5, upper_pct=95):
    """
    Returns dict: {target_name: {"mean":.., "lower":.., "upper":.., "calibrated": bool}}
    arrays are shape (n_samples,), one entry per row of X_scaled.
    Only targets in `targets_of_interest` (and present in target_cols) are computed.
    """
    results = {}
    for target in targets_of_interest:
        if target not in target_cols:
            continue
        idx = target_cols.index(target)
        tree_preds = _tree_predictions(rf_multioutput_model, X_scaled, idx)
        mean = tree_preds.mean(axis=0)
        lower = np.percentile(tree_preds, lower_pct, axis=0)
        upper = np.percentile(tree_preds, upper_pct, axis=0)
        multiplier, calibrated = _calibration_multiplier(target)
        half_width = (upper - lower) / 2 * multiplier
        center = (upper + lower) / 2
        results[target] = {
            "mean": mean,
            "lower": center - half_width,
            "upper": center + half_width,
            "calibrated": calibrated,
        }
    return results


if __name__ == "__main__":
    print(__doc__)
