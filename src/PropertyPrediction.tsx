import { useEffect, useState } from "react";
import { BrainCircuit, Activity, LoaderCircle, AlertCircle, CheckCircle2 } from "lucide-react";
import "./PropertyPrediction.css";

const API = "http://127.0.0.1:8000";

type Options = {
  Material_Category: string[];
  Corrosion_Resistance: string[];
  Recyclability: string[];
};

type PredictionResult = {
  success: boolean;
  predictions: Record<string, number>;
  selected_models: Record<string, string>;
  method: string;
};

const propertyLabels: Record<string, { label: string; unit: string }> = {
  Tensile_Strength_MPa: { label: "Tensile Strength", unit: "MPa" },
  Yield_Strength_MPa: { label: "Yield Strength", unit: "MPa" },
  Hardness_HB: { label: "Hardness", unit: "HB" },
  Fatigue_Strength_MPa: { label: "Fatigue Strength", unit: "MPa" },
  Thermal_Conductivity_W_mK: { label: "Thermal Conductivity", unit: "W/m·K" },
};

function PropertyPrediction() {
  const [options, setOptions] = useState<Options | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [predicting, setPredicting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<PredictionResult | null>(null);

  const [form, setForm] = useState({
    Material_Category: "Ferrous Metal",
    Density_g_cm3: "7.85",
    Melting_Point_C: "1450",
    Max_Service_Temp_C: "500",
    Cost_USD_per_kg: "2.5",
    Corrosion_Resistance: "Medium",
    Machinability_Index_1to10: "6",
    Sustainability_Score_0to100: "65",
    Recyclability: "Yes",
  });

  useEffect(() => {
    fetch(`${API}/api/options`)
      .then((response) => {
        if (!response.ok) throw new Error("Could not load material options.");
        return response.json();
      })
      .then((data: Options) => {
        setOptions(data);
        setForm((previous) => ({
          ...previous,
          Material_Category: data.Material_Category.includes(previous.Material_Category)
            ? previous.Material_Category : data.Material_Category[0],
          Corrosion_Resistance: data.Corrosion_Resistance.includes(previous.Corrosion_Resistance)
            ? previous.Corrosion_Resistance : data.Corrosion_Resistance[0],
          Recyclability: data.Recyclability.includes(previous.Recyclability)
            ? previous.Recyclability : data.Recyclability[0],
        }));
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoadingOptions(false));
  }, []);

  const updateField = (name: string, value: string) => {
    setForm((previous) => ({ ...previous, [name]: value }));
    setResult(null);
    setError("");
  };

  const handlePredict = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPredicting(true);
    setError("");
    setResult(null);

    try {
      const payload = {
        Material_Category: form.Material_Category,
        Density_g_cm3: Number(form.Density_g_cm3),
        Melting_Point_C: Number(form.Melting_Point_C),
        Max_Service_Temp_C: Number(form.Max_Service_Temp_C),
        Cost_USD_per_kg: Number(form.Cost_USD_per_kg),
        Corrosion_Resistance: form.Corrosion_Resistance,
        Machinability_Index_1to10: Number(form.Machinability_Index_1to10),
        Sustainability_Score_0to100: Number(form.Sustainability_Score_0to100),
        Recyclability: form.Recyclability,
      };

      if (Object.values(payload).some((value) => value === "" || (typeof value === "number" && !Number.isFinite(value)))) {
        throw new Error("Please enter valid values in all fields.");
      }

      const response = await fetch(`${API}/api/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail?.[0]?.msg || "Prediction request failed.");
      }

      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate prediction.");
    } finally {
      setPredicting(false);
    }
  };

  const numberFields = [
    { name: "Density_g_cm3", label: "Density", unit: "g/cm³", step: "0.01" },
    { name: "Melting_Point_C", label: "Melting Point", unit: "°C", step: "1" },
    { name: "Max_Service_Temp_C", label: "Maximum Service Temperature", unit: "°C", step: "1" },
    { name: "Cost_USD_per_kg", label: "Material Cost", unit: "USD/kg", step: "0.01" },
    { name: "Machinability_Index_1to10", label: "Machinability Index", unit: "1–10", step: "0.1" },
    { name: "Sustainability_Score_0to100", label: "Sustainability Score", unit: "0–100", step: "1" },
  ];

  if (loadingOptions) {
    return <div className="prediction-loading"><LoaderCircle className="spin" /> Loading material options...</div>;
  }

  return (
    <div className="prediction-page">
      <div className="prediction-heading">
        <div>
          <div className="eyebrow"><BrainCircuit size={14} /> MACHINE LEARNING MODULE</div>
          <h1>Property <span>Prediction</span></h1>
          <p>Enter material characteristics to estimate five engineering properties using the EMSI model-selection framework.</p>
        </div>
        <div className="prediction-status"><span /> API connected</div>
      </div>

      <div className="prediction-layout">
        <form className="prediction-form panel" onSubmit={handlePredict}>
          <div className="prediction-section-title">
            <div className="prediction-section-icon"><Activity size={19} /></div>
            <div><h2>Material characteristics</h2><p>Provide the input parameters</p></div>
          </div>

          <div className="prediction-fields">
            <label className="prediction-field">
              <span>Material Category</span>
              <select value={form.Material_Category} onChange={(e) => updateField("Material_Category", e.target.value)}>
                {options?.Material_Category.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>

            {numberFields.map((field) => (
              <label className="prediction-field" key={field.name}>
                <span>{field.label} <small>({field.unit})</small></span>
                <input
                  type="number"
                  step={field.step}
                  required
                  value={form[field.name as keyof typeof form]}
                  onChange={(e) => updateField(field.name, e.target.value)}
                />
              </label>
            ))}

            <label className="prediction-field">
              <span>Corrosion Resistance</span>
              <select value={form.Corrosion_Resistance} onChange={(e) => updateField("Corrosion_Resistance", e.target.value)}>
                {options?.Corrosion_Resistance.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>

            <label className="prediction-field">
              <span>Recyclability</span>
              <select value={form.Recyclability} onChange={(e) => updateField("Recyclability", e.target.value)}>
                {options?.Recyclability.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>

          {error && <div className="prediction-error"><AlertCircle size={17} /> {error}</div>}

          <button className="prediction-submit" type="submit" disabled={predicting || !options}>
            {predicting ? <><LoaderCircle className="spin" size={18} /> Generating prediction...</> : <><BrainCircuit size={18} /> Predict material properties</>}
          </button>
          <p className="prediction-form-note">Predictions are generated by the connected Python ML backend.</p>
        </form>

        <div className="prediction-results panel">
          <div className="prediction-section-title">
            <div className="prediction-section-icon result-icon"><Activity size={19} /></div>
            <div><h2>Prediction results</h2><p>Estimated engineering properties</p></div>
          </div>

          {!result ? (
            <div className="prediction-empty">
              <div className="prediction-empty-icon"><BrainCircuit size={34} /></div>
              <h3>Results will appear here</h3>
              <p>Enter the material characteristics and run the prediction to view all five estimated properties.</p>
            </div>
          ) : (
            <>
              <div className="prediction-success"><CheckCircle2 size={17} /> Prediction generated successfully</div>
              <div className="prediction-result-grid">
                {Object.entries(result.predictions).map(([key, value]) => {
                  const property = propertyLabels[key];
                  return (
                    <div className="prediction-result-card" key={key}>
                      <span>{property?.label || key}</span>
                      <strong>{Number(value).toFixed(2)}</strong>
                      <small>{property?.unit}</small>
                      <div className="prediction-model">Model: {result.selected_models[key]}</div>
                    </div>
                  );
                })}
              </div>
              <div className="prediction-method">
                <strong>Prediction method</strong>
                <span>{result.method}</span>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="prediction-disclaimer">Note: Model estimates are decision-support outputs and should be validated against material standards and experimental test data before engineering use.</div>
    </div>
  );
}

export default PropertyPrediction;
