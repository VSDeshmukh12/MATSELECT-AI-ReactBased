
import { useState } from "react";
import { useDatasetSummary } from "./hooks";
import {
  LayoutDashboard, Database, BrainCircuit, Layers3, GitCompareArrows,
  ChartNoAxesCombined, SlidersHorizontal, FileText, Settings,
  Bell, ChevronDown, ArrowUpRight, Activity, FlaskConical, Target,
  ShieldCheck, Menu, Sparkles, CircleHelp
} from "lucide-react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis,
  CartesianGrid, Tooltip, BarChart, Bar
} from "recharts";
import "./App.css";
import MaterialExplorer from "./MaterialExplorer";
import PropertyPrediction from "./PropertyPrediction";
import MaterialRecommendation from "./MaterialRecommendation";
import MaterialComparison from "./MaterialComparison";
import ExplainableAI from "./ExplainableAI";
import AhpTopsis from "./AhpTopsis";
import Reports from "./Reports";
import { INITIAL_WORKSPACE } from "./types";
import type { Workspace, WorkspaceState } from "./types";

const navigation = [
  {
    title: "WORKSPACE",
    items: [
      { name: "Overview", icon: LayoutDashboard },
      { name: "Material Explorer", icon: Database },
      { name: "Property Prediction", icon: BrainCircuit },
      { name: "Material Recommendation", icon: Layers3 },
      { name: "Material Comparison", icon: GitCompareArrows },
    ]
  },
  {
    title: "INTELLIGENCE",
    items: [
      { name: "Explainable AI", icon: ChartNoAxesCombined },
      { name: "AHP-TOPSIS Optimization", icon: SlidersHorizontal },
      { name: "Reports", icon: FileText },
    ]
  },
];

const performanceData = [
  { name: "Tensile", score: 94.85 },
  { name: "Yield", score: 93.36 },
  { name: "Hardness", score: 99.59 },
  { name: "Fatigue", score: 94.15 },
  { name: "Thermal", score: 99.56 },
];

const activities = [
  {
    icon: BrainCircuit,
    color: "purple",
    title: "Property prediction models",
    detail: "Five material properties configured",
    time: "Model setup"
  },
  {
    icon: Layers3,
    color: "blue",
    title: "Material recommendation",
    detail: "AHP-TOPSIS decision framework",
    time: "Optimization"
  },
  {
    icon: Database,
    color: "green",
    title: "Material dataset",
    detail: "1,000 records available for exploration",
    time: "Dataset"
  },
];

function App() {
  const datasetSummary = useDatasetSummary();

  const categoryChartData = (datasetSummary?.category_averages ?? []).map((item) => ({
    name: item.Material_Category,
    tensile: item.Tensile_Strength_MPa,
    yield: item.Yield_Strength_MPa,
  }));

  const [active, setActive] = useState("Overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Settings shared by Recommendation, Comparison, Explainable AI, AHP-TOPSIS and Reports.
  const [shared, setShared] = useState<WorkspaceState>(INITIAL_WORKSPACE);

  const workspace: Workspace = {
    state: shared,
    update: (patch) => setShared((previous) => ({ ...previous, ...patch })),
    go: (page) => {
      setActive(page);
      window.scrollTo({ top: 0 });
    },
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <FlaskConical size={23} />
          </div>
          <div>
            <div className="brand-name">MATSELECT<span> AI</span></div>
            <div className="brand-caption">MATERIAL INTELLIGENCE</div>
          </div>
        </div>

        <div className="workspace-label">ENGINEERING WORKSPACE</div>

        {navigation.map((group) => (
          <div className="nav-group" key={group.title}>
            <div className="nav-heading">{group.title}</div>
            {group.items.map((item) => {
              const Icon = item.icon;

              return (
                <button
                  key={item.name}
                  className={`nav-item ${active === item.name ? "active" : ""}`}
                  onClick={() => {
                    setActive(item.name);
                    setSidebarOpen(false);
                  }}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span>{item.name}</span>
                  {active === item.name && <span className="active-indicator" />}
                </button>
              );
            })}
          </div>
        ))}

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">
              <CircleHelp size={18} />
            </div>
            <div>
              <strong>Need assistance?</strong>
              <span>Explore the platform guide</span>
            </div>
          </div>

          <button className="nav-item">
            <Settings size={18} />
            <span>Settings</span>
          </button>

          <div className="user-profile">
            <div className="avatar">VD</div>
            <div className="user-info">
              <strong>Engineering User</strong>
              <span>Project Workspace</span>
            </div>
            <ChevronDown size={16} className="user-chevron" />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu"
              onClick={() => setSidebarOpen(!sidebarOpen)}
            >
              <Menu size={21} />
            </button>

            <div className="breadcrumb">
              Workspace <span>/</span> <strong>{active}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="system-status">
              <span className="status-dot" /> System ready
            </div>
            <button className="icon-button" aria-label="Notifications">
              <Bell size={19} />
              <i />
            </button>
            <div className="top-avatar">VD</div>
          </div>
        </header>

        <div className="page-content">
          {active === "Overview" ? (
            <>
              <section className="welcome-row">
                <div>
                  <div className="eyebrow">
                    <Sparkles size={14} /> MATERIAL ENGINEERING PLATFORM
                  </div>
                  <h1>Engineering <span>Intelligence.</span></h1>
                  <p className="welcome-text">
                    Explore materials, predict mechanical properties, and make
                    data-driven engineering decisions.
                  </p>
                </div>

                <button
                  className="primary-button"
                  onClick={() => setActive("Property Prediction")}
                >
                  <BrainCircuit size={17} />
                  Start a prediction
                  <ArrowUpRight size={16} />
                </button>
              </section>

              <section className="stats-grid">
                <div className="stat-card">
                  <div className="stat-top">
                    <span>Dataset records</span>
                    <div className="stat-icon blue">
                      <Database size={19} />
                    </div>
                  </div>
                  <div className="stat-value">
                    {datasetSummary?.records?.toLocaleString() ?? "—"}
                  </div>
                  <div className="stat-foot">
                    <span className="foot-dot blue-dot" />
                    Material dataset records
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Unique materials</span>
                    <div className="stat-icon violet">
                      <Layers3 size={19} />
                    </div>
                  </div>
                  <div className="stat-value">
                    {datasetSummary?.unique_materials ?? "—"}
                  </div>
                  <div className="stat-foot">
                    <span className="foot-dot violet-dot" />
                    Across {datasetSummary?.categories?.length ?? "—"} categories
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Predicted properties</span>
                    <div className="stat-icon teal">
                      <Activity size={19} />
                    </div>
                  </div>
                  <div className="stat-value">05</div>
                  <div className="stat-foot">
                    <span className="foot-dot teal-dot" />
                    ML prediction targets
                  </div>
                </div>

                <div className="stat-card">
                  <div className="stat-top">
                    <span>Decision framework</span>
                    <div className="stat-icon orange">
                      <Target size={19} />
                    </div>
                  </div>
                  <div className="stat-value">AHP + TOPSIS</div>
                  <div className="stat-foot">
                    <span className="foot-dot orange-dot" />
                    Multi-criteria optimization
                  </div>
                </div>
              </section>

              <section className="content-grid">
                <div className="panel chart-panel">
                  <div className="panel-header">
                    <div>
                      <h2>Material property landscape</h2>
                      <p>Average strength by material category</p>
                    </div>
                    <span className="subtle-button">
                      {categoryChartData.length} categories
                    </span>
                  </div>

                  <div className="chart-legend">
                    <span>
                      <i className="legend-blue" /> Tensile strength
                    </span>
                    <span>
                      <i className="legend-teal" /> Yield strength
                    </span>
                  </div>

                  <div className="chart-wrap">
                    {categoryChartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={categoryChartData}
                          margin={{ top: 12, right: 8, left: -16, bottom: 12 }}
                        >
                          <defs>
                            <linearGradient
                              id="tensileFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop offset="0%" stopColor="#3979ee" stopOpacity={0.19} />
                              <stop offset="95%" stopColor="#3979ee" stopOpacity={0} />
                            </linearGradient>

                            <linearGradient
                              id="yieldFill"
                              x1="0"
                              y1="0"
                              x2="0"
                              y2="1"
                            >
                              <stop offset="0%" stopColor="#19b6a0" stopOpacity={0.15} />
                              <stop offset="95%" stopColor="#19b6a0" stopOpacity={0} />
                            </linearGradient>
                          </defs>

                          <CartesianGrid
                            strokeDasharray="3 5"
                            vertical={false}
                            stroke="#edf0f5"
                          />

                          <XAxis
                            dataKey="name"
                            interval={0}
                            angle={-15}
                            textAnchor="end"
                            height={55}
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "#8993a5", fontSize: 10 }}
                          />

                          <YAxis
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "#8993a5", fontSize: 11 }}
                          />

                          <Tooltip
                            formatter={(value, name) => [
                              `${Number(value).toFixed(2)} MPa`,
                              name === "tensile" ? "Tensile strength" : "Yield strength"
                            ]}
                          />

                          <Area
                            type="monotone"
                            dataKey="tensile"
                            name="Tensile strength"
                            stroke="#3979ee"
                            strokeWidth={2.5}
                            fill="url(#tensileFill)"
                          />

                          <Area
                            type="monotone"
                            dataKey="yield"
                            name="Yield strength"
                            stroke="#19b6a0"
                            strokeWidth={2.5}
                            fill="url(#yieldFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="chart-note">
                        Loading material dataset averages...
                      </div>
                    )}
                  </div>

                  <div className="chart-note">
                    Average tensile and yield strengths across material
                    categories (MPa), calculated from the dataset.
                  </div>
                </div>

                <div className="panel performance-panel">
                  <div className="panel-header">
                    <div>
                      <h2>Model performance</h2>
                      <p>Held-out test R² scores</p>
                    </div>
                    <div className="performance-icon">
                      <ChartNoAxesCombined size={18} />
                    </div>
                  </div>

                  <div className="performance-chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={performanceData}
                        layout="vertical"
                        margin={{ top: 2, right: 22, left: 2, bottom: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 5"
                          horizontal={false}
                          stroke="#edf0f5"
                        />
                        <XAxis type="number" domain={[0, 100]} hide />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={67}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fill: "#657187", fontSize: 11 }}
                        />
                        <Tooltip
                          formatter={(value) => [
                            `${Number(value).toFixed(2)}%`,
                            "R² score"
                          ]}
                        />
                        <Bar
                          dataKey="score"
                          fill="#3979ee"
                          radius={[0, 5, 5, 0]}
                          barSize={13}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="performance-foot">
                    <ShieldCheck size={15} />
                    Evaluated using held-out test data
                  </div>
                </div>
              </section>

              <section className="bottom-grid">
                <div className="panel quick-panel">
                  <div className="panel-header">
                    <div>
                      <h2>Quick access</h2>
                      <p>Continue with a workspace tool</p>
                    </div>
                  </div>

                  <div className="quick-actions">
                    <button onClick={() => setActive("Material Explorer")}>
                      <div className="quick-icon q-blue">
                        <Database size={19} />
                      </div>
                      <div>
                        <strong>Explore materials</strong>
                        <span>Browse the material dataset</span>
                      </div>
                      <ArrowUpRight size={16} />
                    </button>

                    <button onClick={() => setActive("Property Prediction")}>
                      <div className="quick-icon q-purple">
                        <BrainCircuit size={19} />
                      </div>
                      <div>
                        <strong>Predict properties</strong>
                        <span>Estimate material properties</span>
                      </div>
                      <ArrowUpRight size={16} />
                    </button>

                    <button onClick={() => setActive("Material Recommendation")}>
                      <div className="quick-icon q-teal">
                        <Target size={19} />
                      </div>
                      <div>
                        <strong>Find suitable materials</strong>
                        <span>Explore decision recommendations</span>
                      </div>
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                </div>

                <div className="panel activity-panel">
                  <div className="panel-header">
                    <div>
                      <h2>Platform modules</h2>
                      <p>Available project capabilities</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setActive("Reports")}
                    >
                      View reports
                    </button>
                  </div>

                  <div className="activity-list">
                    {activities.map((item) => {
                      const Icon = item.icon;

                      return (
                        <div className="activity-item" key={item.title}>
                          <div className={`activity-icon ${item.color}`}>
                            <Icon size={17} />
                          </div>
                          <div className="activity-copy">
                            <strong>{item.title}</strong>
                            <span>{item.detail}</span>
                          </div>
                          <span className="activity-tag">{item.time}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>

              <footer className="page-footer">
                <span>
                  MATSELECT AI <b>·</b> Intelligent Material Selection System
                </span>
                <span>Decision support for engineering applications</span>
              </footer>
            </>
          ) : active === "Material Explorer" ? (
            <MaterialExplorer />
          ) : active === "Property Prediction" ? (
            <PropertyPrediction />
          ) : active === "Material Recommendation" ? (
            <MaterialRecommendation workspace={workspace} />
          ) : active === "Material Comparison" ? (
            <MaterialComparison workspace={workspace} />
          ) : active === "Explainable AI" ? (
            <ExplainableAI workspace={workspace} />
          ) : active === "AHP-TOPSIS Optimization" ? (
            <AhpTopsis workspace={workspace} />
          ) : active === "Reports" ? (
            <Reports workspace={workspace} />
          ) : (
            <section className="module-placeholder">
              <div className="placeholder-icon">
                <FlaskConical size={28} />
              </div>
              <div className="eyebrow">MATSELECT AI WORKSPACE</div>
              <h1>{active}</h1>
              <p>
                This workspace is ready for its module interface and
                connection to the material intelligence API.
              </p>
              <div className="placeholder-info">
                <ShieldCheck size={18} />
                Frontend navigation is working. Prediction and recommendation
                functions will be connected to the Python backend.
              </div>
              <button
                className="primary-button"
                onClick={() => setActive("Overview")}
              >
                <LayoutDashboard size={17} />
                Back to overview
              </button>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;

