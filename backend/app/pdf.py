import io
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet

def build_pdf(project: dict, result: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=16*mm, bottomMargin=16*mm,
                            leftMargin=16*mm, rightMargin=16*mm,
                            title=f"ARCHON - {project['name']}", author="ARCHON")
    s = getSampleStyleSheet()
    plan, cost, mats, feas = result["plan"], result["cost"], result["materials"], result["feasibility"]
    spec = project.get("spec", {})
    story = [Paragraph("ARCHON — Intelligent Architectural Planning &amp; Blueprint Studio", s["Title"]),
             Paragraph("Preliminary concept plan — not an approved construction drawing", s["Heading2"]),
             Spacer(1, 4*mm)]
    info = [["Project", project["name"]], ["Client", project.get("client_name") or "-"],
            ["Location", project.get("location") or "-"], ["Status", project.get("status", "Draft")],
            ["Plot", f"{plan['plot_width_ft']} x {plan['plot_length_ft']} ft ({plan['plot_area_sqft']} sqft)"],
            ["Road direction", plan["road_direction"]],
            ["Buildable footprint", f"{plan['footprint']['w_ft']} x {plan['footprint']['l_ft']} ft "
                                    f"({plan['footprint']['area_sqft']} sqft, {plan['coverage_pct']}% coverage)"],
            ["Total built-up", f"{plan['total_builtup_sqft']} sqft"],
            ["Feasibility score", f"{feas['score']} / 100"],
            ["North", plan["north_note"]]]
    t = Table(info, colWidths=[45*mm, 120*mm])
    t.setStyle(TableStyle([("BACKGROUND", (0,0), (0,-1), colors.HexColor("#EEF2F7")),
                           ("GRID", (0,0), (-1,-1), 0.4, colors.grey),
                           ("FONTNAME", (0,0), (0,-1), "Helvetica-Bold"), ("FONTSIZE", (0,0), (-1,-1), 9)]))
    story += [t, Spacer(1, 5*mm), Paragraph("Room Schedule (per floor)", s["Heading2"])]
    for floor in plan["floors"]:
        story.append(Paragraph(f"{floor['name']} — {floor['width_ft']} x {floor['length_ft']} ft envelope, "
                               f"{floor['area_sqft']} sqft", s["Heading3"]))
        rows = [["Room", "Type", "Size (ft)", "Area (sqft)", "Doors", "Windows"]]
        for r in floor["rooms"]:
            rows.append([r["label"], r["type"], f"{r['w_ft']} x {r['l_ft']}", str(r["area_sqft"]),
                         ", ".join(d["wall"] for d in r["doors"]) or "-",
                         ", ".join(w["wall"] for w in r["windows"]) or "-"])
        rt = Table(rows, repeatRows=1, colWidths=[45*mm, 32*mm, 30*mm, 25*mm, 18*mm, 18*mm])
        rt.setStyle(TableStyle([("BACKGROUND", (0,0), (-1,0), colors.HexColor("#1F3A5F")),
                                ("TEXTCOLOR", (0,0), (-1,0), colors.white),
                                ("GRID", (0,0), (-1,-1), 0.4, colors.grey), ("FONTSIZE", (0,0), (-1,-1), 8)]))
        story.append(rt)
        for w in floor["warnings"]:
            story.append(Paragraph(f"Warning: {w}", s["BodyText"]))
        story.append(Spacer(1, 3*mm))
    story.append(Paragraph(f"Cost Estimate ({cost['currency']}, {cost['quality']}) — {cost['rates_label']}", s["Heading2"]))
    rows = [["Category", "Rate /sqft", "Amount", "%"]]
    rows += [[c["label"], str(c["rate_per_sqft"]), f"{c['amount']:,.0f}", str(c["pct"])] for c in cost["categories"]]
    rows += [["Total", str(cost["per_sqft"]), f"{cost['total']:,.0f}", "100"],
             [f"Contingency ({cost['contingency_pct']}%)", "-", f"{cost['contingency_amount']:,.0f}", "-"],
             ["Grand total", "-", f"{cost['grand_total']:,.0f}", "-"]]
    ct = Table(rows, repeatRows=1, colWidths=[70*mm, 30*mm, 40*mm, 20*mm])
    ct.setStyle(TableStyle([("BACKGROUND", (0,0), (-1,0), colors.HexColor("#1F3A5F")),
                            ("TEXTCOLOR", (0,0), (-1,0), colors.white),
                            ("GRID", (0,0), (-1,-1), 0.4, colors.grey), ("FONTSIZE", (0,0), (-1,-1), 8),
                            ("FONTNAME", (0,-3), (-1,-1), "Helvetica-Bold")]))
    story += [ct, Spacer(1, 4*mm), Paragraph("Material Estimate (preliminary)", s["Heading2"])]
    rows = [["Material", "Quantity", "Unit", "Basis"]]
    rows += [[i["label"], f"{i['quantity']:,.0f}", i["unit"], i["formula"]] for i in mats["items"]]
    mt = Table(rows, repeatRows=1, colWidths=[55*mm, 30*mm, 28*mm, 55*mm])
    mt.setStyle(TableStyle([("BACKGROUND", (0,0), (-1,0), colors.HexColor("#1F3A5F")),
                            ("TEXTCOLOR", (0,0), (-1,0), colors.white),
                            ("GRID", (0,0), (-1,-1), 0.4, colors.grey), ("FONTSIZE", (0,0), (-1,-1), 8)]))
    story += [mt, Spacer(1, 4*mm), Paragraph("Feasibility Checks", s["Heading2"])]
    for c in feas["checks"]:
        story.append(Paragraph(f"<b>{c['name']}</b> [{c['status'].upper()}]: {c['message']}", s["BodyText"]))
    story.append(Paragraph("Recommendations", s["Heading2"]))
    for r in result.get("recommendations", []):
        story.append(Paragraph(f"- {r}", s["BodyText"]))
    story.append(Paragraph("Assumptions &amp; Disclaimer", s["Heading2"]))
    for a in cost["assumptions"] + mats["assumptions"]:
        story.append(Paragraph(f"- {a}", s["BodyText"]))
    story.append(Paragraph("This is a preliminary concept plan generated by rule-based planning logic. "
                           "It is not an approved construction drawing, structural design, or substitute for a "
                           "licensed architect/engineer and local authority approval.", s["BodyText"]))
    story.append(Spacer(1, 6*mm))
    title_block = Table([["ARCHON", project["name"], "Scale: NTS (concept)", f"North: {plan['north_note']}"],
                         ["Drawn by: ARCHON engine", f"Client: {project.get('client_name') or '-'}",
                          f"Location: {project.get('location') or '-'}", "Status: Preliminary"]],
                        colWidths=[42*mm, 42*mm, 42*mm, 42*mm])
    title_block.setStyle(TableStyle([("GRID", (0,0), (-1,-1), 0.6, colors.black),
                                     ("FONTSIZE", (0,0), (-1,-1), 7)]))
    story.append(title_block)
    doc.build(story)
    return buf.getvalue()
