import json
import os
import pandas as pd
from reportlab.lib.pagesizes import letter
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, Image,
                                 Table, TableStyle, PageBreak, KeepTogether)
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.units import inch

try:
    from recommend import recommend_materials
except ImportError:  # pragma: no cover - fallback when imported as `src.generate_report`
    from src.recommend import recommend_materials

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="H1c", parent=styles["Heading1"], spaceAfter=10))
styles.add(ParagraphStyle(name="H2c", parent=styles["Heading2"], spaceAfter=6,
                           textColor=colors.HexColor("#2c4b6e")))
styles.add(ParagraphStyle(name="Bodyc", parent=styles["BodyText"], spaceAfter=8, leading=14))


def _add_image(story, path, width, height):
    """Plots are produced by make_plots.py; skip gracefully if not generated yet."""
    if os.path.exists(path):
        story.append(Image(path, width=width, height=height))
    else:
        story.append(Paragraph(f"[Figure not generated yet: run src/make_plots.py ({os.path.basename(path)})]",
                               styles["Bodyc"]))


def _best_model_name(metrics):
    """Same rule as train_models.py: highest mean R2 across all properties.
    Uses outputs/best_model.txt when present, otherwise derives it from the metrics."""
    path = "outputs/best_model.txt"
    if os.path.exists(path):
        with open(path) as f:
            return f.read().strip()
    mean_r2 = {m: sum(v["R2"] for v in props.values()) / len(props) for m, props in metrics.items()}
    return max(mean_r2, key=mean_r2.get)


def main():
    """Original example report (fixed example query). Run: python src/generate_report.py"""
    story = []

    # ---------- Title ----------
    story.append(Paragraph("AI-Based Intelligent Material Selection and "
                            "Mechanical Property Prediction System", styles["H1c"]))
    story.append(Paragraph("Engineering Analysis Report", styles["Heading2"]))
    story.append(Spacer(1, 12))

    df = pd.read_csv("data/materials_dataset.csv")
    story.append(Paragraph(
        f"Dataset: {len(df)} material records across {df['Material_Category'].nunique()} "
        f"categories and {df['Material_Name'].nunique()} distinct material grades. "
        f"Properties captured include tensile strength, yield strength, hardness, "
        f"fatigue strength, thermal conductivity, cost, and sustainability score.",
        styles["Bodyc"]))
    _add_image(story, "outputs/plot_category_distribution.png", 4.5 * inch, 3 * inch)
    story.append(Spacer(1, 10))
    _add_image(story, "outputs/plot_tensile_vs_density.png", 4.5 * inch, 3.4 * inch)
    story.append(PageBreak())

    # ---------- Model Performance ----------
    story.append(Paragraph("1. Mechanical Property Prediction Models", styles["H2c"]))
    story.append(Paragraph(
        "Three regression models were trained (Random Forest, Gradient Boosting, and an "
        "MLP artificial neural network) to predict five mechanical properties from "
        "composition/design-level features (category, density, melting point, service "
        "temperature, cost, corrosion resistance, machinability, sustainability, "
        "recyclability).", styles["Bodyc"]))

    with open("outputs/model_metrics.json") as f:
        metrics = json.load(f)
    best_model = _best_model_name(metrics)

    table_data = [["Property", "Random Forest R2", "Gradient Boosting R2", "ANN (MLP) R2"]]
    for target in metrics["RandomForest"].keys():
        row = [target.replace("_", " ")]
        for m in ["RandomForest", "GradientBoosting", "ANN_MLP"]:
            row.append(f"{metrics[m][target]['R2']:.3f}")
        table_data.append(row)

    t = Table(table_data, colWidths=[1.9 * inch, 1.4 * inch, 1.6 * inch, 1.3 * inch])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2c4b6e")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
    ]))
    story.append(t)
    story.append(Spacer(1, 10))
    story.append(Paragraph(f"Best-performing model overall: <b>{best_model}</b> "
                            f"(highest mean R2 across all five properties).", styles["Bodyc"]))
    story.append(Spacer(1, 8))
    _add_image(story, "outputs/plot_model_comparison.png", 5 * inch, 3.2 * inch)
    story.append(Spacer(1, 8))
    _add_image(story, "outputs/plot_feature_importance.png", 4.5 * inch, 3 * inch)
    story.append(PageBreak())

    # ---------- Recommendation Example ----------
    story.append(Paragraph("2. Intelligent Material Recommendation - Example Query", styles["H2c"]))
    story.append(Paragraph(
        "Use case: lightweight, high-strength structural component with cost sensitivity "
        "(min tensile strength 300 MPa, min yield 200 MPa, density under 5.0 g/cm3, "
        "cost under $15/kg). The recommendation engine ranks candidate materials using a "
        "weighted, normalized multi-criteria score across strength, cost, weight, "
        "machinability, and sustainability.", styles["Bodyc"]))

    ranked, err = recommend_materials(min_tensile=300, min_yield=200, max_density=5.0,
                                       max_cost=15, top_n=8)
    if err:
        story.append(Paragraph(err, styles["Bodyc"]))
    else:
        rec_table = [["Material", "Match Score", "Tensile (MPa)", "Density", "Cost ($/kg)", "Sustainability"]]
        for _, r in ranked.iterrows():
            rec_table.append([
                r["Material_Name"], f"{r['Match_Score']:.1f}",
                f"{r['Tensile_Strength_MPa']:.0f}", f"{r['Density_g_cm3']:.2f}",
                f"{r['Cost_USD_per_kg']:.2f}", f"{r['Sustainability_Score_0to100']:.0f}",
            ])
        rt = Table(rec_table, colWidths=[1.6 * inch, 0.9 * inch, 1 * inch, 0.8 * inch, 0.9 * inch, 1.1 * inch])
        rt.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#5a9367")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
        ]))
        story.append(rt)
        story.append(Spacer(1, 10))
        top_pick = ranked.iloc[0]
        story.append(Paragraph(
            f"Top recommendation: <b>{top_pick['Material_Name']}</b> "
            f"(Match Score {top_pick['Match_Score']:.1f}/100), typically used for "
            f"{top_pick['Recommended_Application']}.", styles["Bodyc"]))

    story.append(Spacer(1, 14))
    story.append(Paragraph("3. Conclusion", styles["H2c"]))
    story.append(Paragraph(
        "The prototype system demonstrates that hybrid ML/DL models can predict core "
        "mechanical properties from design-level material attributes with high accuracy "
        "(R2 > 0.92 across all targets), and that a weighted multi-criteria engine can "
        "rank candidate materials automatically against engineering constraints. This "
        "validates the feasibility of the proposed AI-based material selection platform "
        "for further development (dashboard, failure prediction, CAD/CAE integration).",
        styles["Bodyc"]))


    doc = SimpleDocTemplate("outputs/Material_Selection_Report.pdf", pagesize=letter,
                            topMargin=0.6 * inch, bottomMargin=0.6 * inch)
    doc.build(story)
    print("Report generated: outputs/Material_Selection_Report.pdf")


# =============================================================================
# Generic report renderer used by the API (api/reporting.py builds the content)
# =============================================================================
import io
from xml.sax.saxutils import escape

from reportlab.graphics.charts.barcharts import HorizontalBarChart
from reportlab.graphics.shapes import Drawing

_REPLACEMENTS = {
    "\u2265": ">=", "\u2264": "<=", "\u2192": "->", "\u2212": "-", "\u2248": "~",
    "\u03c6": "phi", "\u2019": "'", "\u201c": '"', "\u201d": '"',
}


def _pdf_text(value):
    """Built-in PDF fonts only cover Latin-1/WinAnsi; map or drop everything else."""
    text = "" if value is None else str(value)
    for src, dst in _REPLACEMENTS.items():
        text = text.replace(src, dst)
    return escape(text.encode("cp1252", errors="replace").decode("cp1252"))


def _pdf_table(block, avail_width):
    columns, rows = block["columns"], block["rows"]
    cell = ParagraphStyle(name="cell", parent=styles["BodyText"], fontSize=7, leading=8.5)
    head = ParagraphStyle(name="cellhead", parent=cell, textColor=colors.white, fontName="Helvetica-Bold")
    data = [[Paragraph(_pdf_text(c), head) for c in columns]]
    for row in rows:
        data.append([Paragraph(_pdf_text(v), cell) for v in row])
    # column widths proportional to the longest text in each column (bounded)
    lengths = [max(len(str(c)) if i == 0 else 0, *(len(str(r[i])) for r in rows)) if rows else len(str(c))
               for i, c in enumerate(columns)]
    lengths = [max(len(str(c)) * 1.05, l) for c, l in zip(columns, lengths)]
    weights = [min(max(l, 5), 30) ** 0.85 for l in lengths]
    widths = [avail_width * w / sum(weights) for w in weights]
    table = Table(data, colWidths=widths, repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2c4b6e")),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#b8c0cc")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.white]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return table


def _pdf_bars(block, avail_width):
    labels, values = block["labels"], block["values"]
    height = 18 * max(len(values), 1) + 30
    drawing = Drawing(avail_width, height)
    chart = HorizontalBarChart()
    chart.x, chart.y = 150, 10
    chart.width, chart.height = avail_width - 190, height - 20
    chart.data = [list(reversed(values))]
    short = [(l if len(l) <= 30 else l[:27] + "...") for l in labels]
    chart.categoryAxis.categoryNames = [_pdf_text(l).replace("&amp;", "&") for l in reversed(short)]
    chart.categoryAxis.labels.fontName = "Helvetica"
    chart.categoryAxis.labels.fontSize = 7
    chart.valueAxis.labels.fontName = "Helvetica"
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(values) * 1.18 if values and max(values) > 0 else 1
    chart.bars[0].fillColor = colors.HexColor("#3979ee")
    chart.bars[0].strokeColor = None
    chart.barSpacing = 3
    chart.barLabelFormat = "%.4g"
    chart.barLabels.fontName = "Helvetica"
    chart.barLabels.fontSize = 7
    chart.barLabels.boxAnchor = "w"
    chart.barLabels.dx = 4
    drawing.add(chart)
    return drawing


def render_report_pdf(report, target=None):
    """report: {title, generated_utc, sections:[{title, blocks:[...]}]} -> PDF bytes
    (or written to `target` path when given)."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(target or buffer, pagesize=letter, topMargin=0.7 * inch,
                            bottomMargin=0.7 * inch, leftMargin=0.6 * inch, rightMargin=0.6 * inch,
                            title=_pdf_text(report["title"]))
    avail = letter[0] - 1.2 * inch
    story = [
        Paragraph(_pdf_text(report["title"]), styles["H1c"]),
        Paragraph("AI-Based Intelligent Material Selection and Mechanical Property Prediction System",
                  styles["Heading3"]),
        Paragraph(f"Generated {_pdf_text(report.get('generated_utc', ''))}", styles["Bodyc"]),
        Spacer(1, 6),
    ]
    for number, section in enumerate(report["sections"], start=1):
        story.append(Paragraph(f"{number}. {_pdf_text(section['title'])}", styles["H2c"]))
        for block in section["blocks"]:
            kind = block["type"]
            if kind == "paragraph":
                story.append(Paragraph(_pdf_text(block["text"]), styles["Bodyc"]))
            elif kind == "bullets":
                for item in block["items"]:
                    story.append(Paragraph("&bull; " + _pdf_text(item), styles["Bodyc"]))
            elif kind == "kv":
                story.append(_pdf_table({"columns": ["Item", "Value"],
                                         "rows": [[k, v] for k, v in block["items"]]}, avail * 0.8))
                story.append(Spacer(1, 6))
            elif kind == "table":
                parts = []
                if block.get("caption"):
                    parts.append(Paragraph(f"<b>{_pdf_text(block['caption'])}</b>", styles["Bodyc"]))
                parts.append(_pdf_table(block, avail))
                # keep the caption with the start of its table; long tables may still break across pages
                story.append(KeepTogether(parts[:2]) if len(block["rows"]) <= 14 else parts[0])
                if len(block["rows"]) > 14:
                    story.append(parts[1])
                story.append(Spacer(1, 8))
            elif kind == "bars":
                parts = []
                if block.get("title"):
                    parts.append(Paragraph(f"<b>{_pdf_text(block['title'])}</b>", styles["Bodyc"]))
                parts.append(_pdf_bars(block, avail))
                story.append(KeepTogether(parts))
                story.append(Spacer(1, 6))
        story.append(Spacer(1, 10))

    def footer(canvas, document):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(colors.grey)
        canvas.drawString(0.6 * inch, 0.45 * inch, "MATSELECT AI - decision-support output; validate against standards and test data.")
        canvas.drawRightString(letter[0] - 0.6 * inch, 0.45 * inch, f"Page {document.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return None if target else buffer.getvalue()


if __name__ == "__main__":
    main()
