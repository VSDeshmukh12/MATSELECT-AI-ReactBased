import { useEffect, useState } from "react";
import { apiGet } from "./api";
import type { DatasetSummary, MaterialIndexItem } from "./types";

/** Loads the (id, name, category) index of every dataset record from the API. */
export function useMaterialIndex() {
  const [materials, setMaterials] = useState<MaterialIndexItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiGet<{ materials: MaterialIndexItem[] }>("/api/materials")
      .then((data) => !cancelled && setMaterials(data.materials))
      .catch((err: Error) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  return { materials, error, loading };
}

/** Loads dataset-wide ranges (used for realistic placeholder hints). */
export function useDatasetSummary() {
  const [summary, setSummary] = useState<DatasetSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiGet<DatasetSummary>("/api/dataset/summary")
      .then((data) => !cancelled && setSummary(data))
      .catch(() => undefined); // hints are optional
    return () => {
      cancelled = true;
    };
  }, []);
  return summary;
}
