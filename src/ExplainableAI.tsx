import { useState } from "react";
import { ChartNoAxesCombined } from "lucide-react";
import { PageHeading, Tabs } from "./shared";
import XaiPrediction from "./XaiPrediction";
import XaiRanking from "./XaiRanking";
import XaiModel from "./XaiModel";
import type { Workspace } from "./types";

type Tab = "prediction" | "ranking" | "model";

export default function ExplainableAI({ workspace }: { workspace: Workspace }) {
  const [tab, setTab] = useState<Tab>("prediction");
  return (
    <div className="mx-page">
      <PageHeading icon={<ChartNoAxesCombined size={14} />} eyebrow="TRANSPARENCY" title="Explainable" accent="AI"
        subtitle="See why a property was predicted, why a material was ranked where it was, and how far the models can be trusted." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: "prediction", label: "Property prediction" },
        { id: "ranking", label: "Recommendation ranking" },
        { id: "model", label: "Model reliability" },
      ]} />
      {tab === "prediction" && <XaiPrediction />}
      {tab === "ranking" && <XaiRanking workspace={workspace} />}
      {tab === "model" && <XaiModel />}
    </div>
  );
}
