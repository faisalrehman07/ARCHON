"""ARCHON deterministic preliminary-planning engines.

Honest scope: rule-based concept layout + illustrative cost/material
estimates. Not structural design, not CAD, not an approved drawing.
Layout guarantee: band/slicing packing -> rooms never overlap and never
leave the buildable envelope (plot minus setbacks). Rooms that cannot
meet minimum dimensions produce explicit warnings; lowest-priority
rooms are omitted (with a warning) rather than silently forced.
"""
import math

FT_PER_M = 3.28084

# type: (label, min_w, min_l, ideal_area, priority[1=keep..5=drop first], zone, order_in_zone)
CATALOG = {
    "garage":            ("Garage / Parking", 8.5, 14, 170, 3, 0, 0),
    "living":            ("Living Room", 10.5, 14, 210, 1, 0, 1),
    "guest":             ("Guest Room", 9.5, 10.5, 125, 3, 0, 2),
    "balcony":           ("Balcony", 4.5, 8, 55, 5, 0, 3),
    "dining":            ("Dining", 9, 11, 130, 2, 1, 0),
    "kitchen":           ("Kitchen", 7.5, 9, 95, 2, 1, 1),   # adjacent to dining
    "family":            ("Family Room", 10, 12, 160, 2, 1, 2),
    "study":             ("Study", 8.5, 10, 105, 4, 1, 3),
    "prayer":            ("Prayer Room", 6, 7, 55, 4, 1, 4),
    "theatre":           ("Home Theatre", 11, 15, 210, 5, 1, 5),
    "store":             ("Store", 4, 6, 30, 5, 1, 6),
    "custom":            ("Custom Room", 8.5, 10, 105, 4, 1, 7),
    "lift":              ("Lift", 4.5, 4.5, 28, 3, 1, 8),
    "master_bedroom":    ("Master Bedroom", 10.5, 12, 175, 2, 2, 0),
    "attached_bathroom": ("Attached Bathroom", 4.5, 7, 38, 3, 2, 1),
    "bedroom":           ("Bedroom", 9.5, 10.5, 130, 2, 2, 2),
    "bathroom":          ("Bathroom", 4, 7, 34, 3, 2, 3),  # bedroom zone
    "utility":           ("Utility", 4.5, 6.5, 42, 4, 2, 4),
    "staircase":         ("Staircase", 6.5, 11, 85, 1, 0, 9),  # fixed, see below
    "circulation":       ("Circulation / Open Space", 4, 6, 60, 5, 1, 9),
}
VARIANT_WEIGHTS = {
    "balanced": {},
    "space": {"living": 1.2, "master_bedroom": 1.15, "bedroom": 1.12, "family": 1.15,
              "bathroom": 0.9, "store": 0.85, "balcony": 0.85, "utility": 0.9},
    "light": {"living": 1.15, "family": 1.12, "balcony": 1.35, "dining": 1.1,
              "store": 0.85, "theatre": 0.9},
}
HABITABLE = {"living","family","bedroom","master_bedroom","guest","study","dining","kitchen","prayer","theatre","custom"}

def _r(v): return round(float(v), 2)

def envelope(spec: dict):
    p = spec["plot"]
    f = FT_PER_M if p.get("unit") == "m" else 1.0
    plot_w, plot_l = p["width_ft"] * f, p["length_ft"] * f
    w = plot_w - (p["setback_left_ft"] + p["setback_right_ft"]) * f
    l = plot_l - (p["setback_front_ft"] + p["setback_rear_ft"]) * f
    return plot_w, plot_l, max(w, 0.0), max(l, 0.0)

def _expand(floor: dict) -> list[dict]:
    out, counters = [], {}
    for req in floor.get("rooms", []):
        t = req["type"] if req["type"] in CATALOG else "custom"
        for _ in range(int(req.get("count", 1))):
            counters[t] = counters.get(t, 0) + 1
            label, mw, ml, ideal, pri, zone, order = CATALOG[t]
            if req.get("min_width_ft"): mw = max(mw, float(req["min_width_ft"]))
            if req.get("min_length_ft"): ml = max(ml, float(req["min_length_ft"]))
            suffix = f" {counters[t]}" if counters[t] > 1 or int(req.get("count", 1)) > 1 else ""
            out.append({"type": t, "label": (req.get("label") or label) + suffix,
                        "min_w": mw, "min_l": ml, "ideal": max(ideal, mw * ml),
                        "priority": pri, "zone": zone, "order": order})
    out.sort(key=lambda r: (r["zone"], r["order"], r["priority"], r["label"]))
    return out

def _pack_floor(rooms, W, L, variant, stair_w, warnings, floor_name):
    """Band packing in pre-flip coords: front at y=0, rear at y=L.
    Staircase (if any) is pinned to the front-right corner with fixed
    width on every floor -> aligned across floors."""
    weights = VARIANT_WEIGHTS.get(variant, {})
    for r in rooms:
        r["target"] = r["ideal"] * weights.get(r["type"], 1.0)
    area_env = W * L
    # Omit lowest-priority rooms until minimum areas plausibly fit.
    while rooms and sum(r["min_w"] * r["min_l"] for r in rooms) > area_env * 0.94:
        droppable = [r for r in rooms if r["priority"] >= 3 and r["type"] not in ("staircase", "lift")]
        if not droppable:
            break
        victim = max(droppable, key=lambda r: (r["priority"], r["min_w"] * r["min_l"], r["label"]))
        rooms.remove(victim)
        warnings.append(f"{floor_name}: '{victim['label']}' omitted — minimum room areas exceed the "
                        f"buildable envelope ({_r(W)} x {_r(L)} ft). Increase plot size or reduce rooms.")
    if not rooms:
        warnings.append(f"{floor_name}: no rooms could be placed.")
        return []
    # Cap inflation on large plots; leftover becomes open/circulation space.
    capped = {id(r): min(r["target"], r["ideal"] * 1.45) for r in rooms}
    leftover = area_env - sum(capped.values())
    if leftover > max(70.0, area_env * 0.10):
        label, mw, ml, ideal, pri, zone, order = CATALOG["circulation"]
        circ = {"type": "circulation", "label": label, "min_w": mw, "min_l": ml,
                "ideal": leftover, "priority": 5, "zone": 1, "order": 9, "target": leftover}
        rooms.append(circ)
        rooms.sort(key=lambda r: (r["zone"], r["order"], r["priority"], r["label"]))
        capped[id(circ)] = leftover
        for r in rooms:
            if r is not circ: r["target"] = capped[id(r)]
    else:
        scale = area_env / max(sum(r["target"] for r in rooms), 1e-9)
        for r in rooms:
            r["target"] *= scale
    # Form bands (rows). Staircase forced into first band, last position.
    stair = next((r for r in rooms if r["type"] == "staircase"), None)
    rest = [r for r in rooms if r is not stair]
    max_per_band = 4 if W >= 44 else 3
    bands, cur, cur_w = [], [], 0.0
    for r in rest:
        desired_w = math.sqrt(max(r["target"], 1) * 0.9)
        if cur and (len(cur) >= max_per_band or cur_w + desired_w > W * 1.12):
            bands.append(cur); cur, cur_w = [], 0.0
        cur.append(r); cur_w += desired_w
    if cur: bands.append(cur)
    if stair is not None:
        if not bands: bands = [[]]
        # keep first band from getting overcrowded beside the stair
        while len(bands[0]) > 2:
            moved = bands[0].pop()
            if len(bands) > 1: bands[1].insert(0, moved)
            else: bands.append([moved])
        bands[0].append(stair)
    if not bands:
        return []
    # Band heights proportional to target area, then normalised to L.
    heights = [max(sum(r["target"] for r in b), 1.0) / W for b in bands]
    total_h = sum(heights)
    heights = [h * L / total_h for h in heights]
    if stair is not None and len(bands) > 1:
        # Pin first-band height so the staircase rect is identical on every floor.
        pinned = max(11.0, min(15.0, L * 0.41))
        rest_total = sum(heights[1:]) or 1.0
        heights = [pinned] + [h * (L - pinned) / rest_total for h in heights[1:]]
    # Steal height for bands below their rooms' minimum length.
    pinned_band = 0 if (stair is not None and len(bands) > 1) else -1
    for i, b in enumerate(bands):
        if i == pinned_band:
            continue  # staircase band height is fixed for cross-floor alignment
        need = max((r["min_w"] for r in b), default=0)  # rooms may rotate: short side across band
        if heights[i] < need:
            deficit = need - heights[i]
            donors = sorted((j for j in range(len(bands)) if j != i and j != pinned_band),
                            key=lambda j: heights[j], reverse=True)
            for j in donors:
                give = min(deficit, max(heights[j] - 5.0, 0))
                heights[j] -= give; heights[i] += give; deficit -= give
                if deficit <= 0: break
    placed, y = [], 0.0
    for bi, band in enumerate(bands):
        h = heights[bi] if bi < len(bands) - 1 else L - y
        # Widths: stair fixed; others share remaining width by target area.
        widths = {}
        remaining = W
        if stair is not None and stair in band:
            widths[id(stair)] = min(stair_w, W * 0.45)
            remaining = W - widths[id(stair)]
        others = [r for r in band if id(r) not in widths]
        tsum = sum(r["target"] for r in others) or 1.0
        for r in others:
            widths[id(r)] = remaining * r["target"] / tsum
        # Steal width for rooms below minimum width.
        for r in others:
            if widths[id(r)] < r["min_w"]:
                deficit = r["min_w"] - widths[id(r)]
                donors = sorted([o for o in others if o is not r],
                                key=lambda o: widths[id(o)] - o["min_w"], reverse=True)
                for o in donors:
                    give = min(deficit, max(widths[id(o)] - o["min_w"], 0))
                    widths[id(o)] -= give; widths[id(r)] += give; deficit -= give
                    if deficit <= 0: break
        # Cap over-wide rooms; excess band width becomes circulation/open space
        # instead of one absurdly stretched room.
        segments = []
        for idx, r in enumerate(band):
            w = widths[id(r)] if idx < len(band) - 1 else W - sum(seg[1] for seg in segments)
            w = max(w, 0.5)
            cap = max(r["ideal"] / max(r["min_l"], 1) * 1.08, r["min_w"] * 1.3)
            if r["type"] not in ("circulation", "staircase", "garage", "balcony") and w > cap + 2.5:
                label, mw, ml, ideal, pri, zone, order = CATALOG["circulation"]
                circ = {"type": "circulation", "label": label, "min_w": mw, "min_l": ml,
                        "ideal": (w - cap) * h, "priority": 5, "zone": 1, "order": 9}
                segments.append((r, cap))
                segments.append((circ, w - cap))
            else:
                segments.append((r, w))
        x = 0.0
        for r, w in segments:
            placed.append({**r, "x": x, "y": y, "w": w, "l": max(h, 0.5)})
            x += w
        y += h
    return placed

def _openings(room, W, L, variant, prefs):
    x, y, w, l, t = room["x"], room["y"], room["w"], room["l"], room["type"]
    eps = 0.05
    doors, windows = [], []
    if t == "garage":
        doors.append({"wall": "N", "offset_ft": _r(max((w - 9) / 2, 0)), "width_ft": _r(min(9, w))})
    elif t == "circulation":
        pass
    elif y <= eps:  # front row: door to rear/shared side, entrance for living
        wall = "N" if t in ("living", "guest") else "S"
        doors.append({"wall": wall, "offset_ft": _r(max(w / 2 - 1.5, 0)), "width_ft": 3.0})
    else:
        doors.append({"wall": "N", "offset_ft": _r(max(w / 2 - 1.5, 0)), "width_ft": 3.0})
    win_factor = 0.55 if variant == "light" else 0.42
    if prefs.get("natural_light"): win_factor += 0.05
    walls = []
    if x <= eps: walls.append(("W", l))
    if x + w >= W - eps: walls.append(("E", l))
    if y <= eps: walls.append(("N", w))
    if y + l >= L - eps: walls.append(("S", w))
    for wall, wall_len in walls:
        if t in ("store", "circulation"):
            continue
        if t in ("bathroom", "attached_bathroom", "utility"):
            ww = min(2.0, wall_len * 0.4)
        elif t == "garage":
            continue
        elif t in HABITABLE or t in ("balcony", "staircase", "lift"):
            ww = min(max(wall_len * win_factor, 2.5), wall_len * 0.8, 7.0)
        else:
            ww = min(3.0, wall_len * 0.5)
        if ww >= 1.0:
            windows.append({"wall": wall, "offset_ft": _r(max((wall_len - ww) / 2, 0)),
                            "width_ft": _r(ww)})
    return doors, windows

def generate_plan(spec: dict, variant: str = "balanced") -> dict:
    plot_w, plot_l, W, L = envelope(spec)
    plot_area = plot_w * plot_l
    road = spec["plot"].get("road_direction", "South")
    flip = road == "South"  # front/entrance on south edge -> bottom of drawing
    prefs = spec.get("preferences", {})
    floors_spec = spec.get("floors") or []
    any_stair = any(r["type"] == "staircase" for f in floors_spec for r in f.get("rooms", []))
    any_lift = any(r["type"] == "lift" for f in floors_spec for r in f.get("rooms", []))
    stair_w = min(7.5, max(W * 0.26, 4.0)) if W else 7.5
    out_floors, total_builtup = [], 0.0
    for fi, fspec in enumerate(floors_spec):
        warnings = []
        if W < 10 or L < 12:
            warnings.append(f"Buildable envelope is very small ({_r(W)} x {_r(L)} ft) after setbacks; "
                            "rooms will be below comfortable minimums.")
        if spec["plot"].get("shape") in ("L-shaped", "Custom"):
            warnings.append("Non-rectangular plot: concept layout uses the rectangular buildable "
                            "envelope; verify against the surveyed plot shape.")
        rooms = _expand(fspec)
        if any_stair and not any(r["type"] == "staircase" for r in rooms):
            label, mw, ml, ideal, pri, zone, order = CATALOG["staircase"]
            rooms.append({"type": "staircase", "label": label, "min_w": mw, "min_l": ml,
                          "ideal": ideal, "priority": pri, "zone": zone, "order": order})
            warnings.append("Staircase carried through this floor to stay aligned with the floor below/above.")
        if any_lift and not any(r["type"] == "lift" for r in rooms):
            label, mw, ml, ideal, pri, zone, order = CATALOG["lift"]
            rooms.append({"type": "lift", "label": label, "min_w": mw, "min_l": ml,
                          "ideal": ideal, "priority": pri, "zone": zone, "order": order})
        rooms.sort(key=lambda r: (r["zone"], r["order"], r["priority"], r["label"]))
        placed = _pack_floor(rooms, W, L, variant, stair_w, warnings, fspec.get("name", f"Floor {fi+1}")) if W > 0 and L > 0 else []
        out_rooms = []
        for i, r in enumerate(placed):
            doors, windows = _openings(r, W, L, variant, prefs)
            x, y, w, l = r["x"], r["y"], r["w"], r["l"]
            if r["type"] != "circulation" and (min(w, l) < r["min_w"] - 0.25 or max(w, l) < r["min_l"] - 0.25):
                warnings.append(f"'{r['label']}' is {_r(w)} x {_r(l)} ft, below the recommended "
                                f"minimum {_r(r['min_w'])} x {_r(r['min_l'])} ft.")
            if flip:
                y = L - y - l
                swap = {"N": "S", "S": "N", "E": "E", "W": "W"}
                doors = [{**d, "wall": swap[d["wall"]]} for d in doors]
                windows = [{**d, "wall": swap[d["wall"]]} for d in windows]
            out_rooms.append({
                "id": f"f{fi}-r{i}", "type": r["type"], "label": r["label"],
                "x_ft": _r(x), "y_ft": _r(y), "w_ft": _r(min(w, W - x)), "l_ft": _r(min(l, L - y)),
                "area_sqft": _r(w * l), "doors": doors, "windows": windows,
            })
        floor_area = sum(r["area_sqft"] for r in out_rooms)
        total_builtup += floor_area
        out_floors.append({"name": fspec.get("name", f"Floor {fi+1}"),
                           "width_ft": _r(W), "length_ft": _r(L),
                           "area_sqft": _r(floor_area), "rooms": out_rooms,
                           "warnings": warnings})
    footprint = W * L
    return {
        "floors": out_floors,
        "footprint": {"w_ft": _r(W), "l_ft": _r(L), "area_sqft": _r(footprint)},
        "total_builtup_sqft": _r(total_builtup),
        "plot_area_sqft": _r(plot_area),
        "plot_width_ft": _r(plot_w), "plot_length_ft": _r(plot_l),
        "coverage_pct": _r(footprint / plot_area * 100) if plot_area else 0,
        "variant": variant, "road_direction": road,
        "front_side": road,
        "north_note": f"Road/entrance on the {road} side; north is "
                      + {"South": "towards the top of the drawing", "North": "towards the bottom of the drawing",
                         "East": "towards the top of the drawing", "West": "towards the top of the drawing"}[road] + ".",
        "disclaimer": "Preliminary concept plan — not an approved construction drawing.",
    }

# ---------------- Cost ----------------
CATEGORY_RATES = [  # (key, label, standard rate per sqft built-up, formula note)
    ("site_prep", "Site Preparation", 40, "rate x built-up area"),
    ("excavation", "Excavation & Earthwork", 45, "rate x built-up area"),
    ("foundation", "Foundation", 175, "rate x built-up area (ground-floor weighted)"),
    ("rcc", "RCC Structure", 315, "rate x built-up area"),
    ("brickwork", "Brickwork / Blockwork", 175, "rate x built-up area"),
    ("cement", "Cement", 135, "rate x built-up area"),
    ("steel", "Steel Reinforcement", 215, "rate x built-up area"),
    ("sand", "Sand", 58, "rate x built-up area"),
    ("aggregate", "Aggregate", 52, "rate x built-up area"),
    ("flooring", "Flooring & Tiling", 155, "rate x built-up area"),
    ("plumbing", "Plumbing & Sanitary", 108, "rate x built-up area"),
    ("electrical", "Electrical", 108, "rate x built-up area"),
    ("doors_windows", "Doors & Windows", 138, "rate x built-up area"),
    ("painting", "Painting", 68, "rate x built-up area"),
    ("roofing", "Roofing / Terrace", 88, "rate x built-up area"),
    ("labour", "Labour", 255, "rate x built-up area"),
    ("interiors", "Interiors & Finishes", 175, "rate x built-up area"),
]
QUALITY_FACTOR = {"Economy": 0.72, "Standard": 1.0, "Premium": 1.35, "Luxury": 1.8}
CONSTRUCTION_FACTOR = {"RCC": 1.0, "Steel": 1.12, "Load Bearing": 0.88, "Other": 1.0}

def estimate_cost(spec, plan, rates_override=None):
    budget = spec.get("budget", {})
    builtup = plan["total_builtup_sqft"] or plan["footprint"]["area_sqft"]
    quality = budget.get("quality", "Standard")
    cf = CONSTRUCTION_FACTOR.get(budget.get("construction_type", "RCC"), 1.0)
    base_total_rate = sum(r for _, _, r, _ in CATEGORY_RATES)
    user_rate = float(budget.get("cost_per_sqft") or 0)
    # If user gave a target rate, treat it as the Standard-quality total.
    standard_rate = user_rate if user_rate > 0 else base_total_rate * cf
    scale_to_standard = standard_rate / base_total_rate
    qf = QUALITY_FACTOR.get(quality, 1.0)
    categories, breakdown = [], {}
    for key, label, rate, formula in CATEGORY_RATES:
        r = rate * scale_to_standard * qf
        if rates_override and key in rates_override:
            r = float(rates_override[key])
        amount = r * builtup
        categories.append({"key": key, "label": label, "rate_per_sqft": _r(r),
                           "amount": _r(amount), "formula": f"{_r(r)} x {_r(builtup)} sqft ({formula})"})
        breakdown[key] = _r(amount)
    total = sum(c["amount"] for c in categories)
    for c in categories:
        c["pct"] = _r(c["amount"] / total * 100) if total else 0
    contingency_pct = 7.5
    contingency = total * contingency_pct / 100
    grand = total + contingency
    tiers = {}
    for tier, factor in QUALITY_FACTOR.items():
        # tiers keep custom rate overrides proportionally out; pure quality scaling
        t_total = standard_rate * factor * builtup
        tiers[tier] = {"total": _r(t_total), "per_sqft": _r(standard_rate * factor),
                       "total_with_contingency": _r(t_total * 1.075)}
    floors = plan.get("floors", [])
    weights = []
    for i, f in enumerate(floors):
        wgt = f.get("area_sqft", 0) * (1.15 if i == 0 else 1.0) * (1.05 if i == len(floors) - 1 and len(floors) > 1 else 1.0)
        weights.append(wgt)
    wsum = sum(weights) or 1
    floor_wise, allocated = [], 0.0
    for i, f in enumerate(floors):
        amt = total - allocated if i == len(floors) - 1 else total * weights[i] / wsum
        allocated += amt
        floor_wise.append({"floor": f["name"], "area_sqft": f.get("area_sqft", 0), "amount": _r(amt)})
    amount_budget = float(budget.get("amount") or 0)
    return {
        "currency": budget.get("currency", "INR"),
        "quality": quality, "construction_type": budget.get("construction_type", "RCC"),
        "builtup_sqft": _r(builtup),
        "categories": categories, "breakdown": breakdown,
        "subtotal": _r(total), "total": _r(total), "total_cost": _r(total),
        "per_sqft": _r(total / builtup) if builtup else 0,
        "cost_per_sqft": _r(total / builtup) if builtup else 0,
        "contingency_pct": contingency_pct, "contingency_amount": _r(contingency),
        "grand_total": _r(grand), "total_with_contingency": _r(grand),
        "budget": amount_budget,
        "budget_utilization_pct": _r(grand / amount_budget * 100) if amount_budget else None,
        "tiers": tiers, "floor_wise": floor_wise,
        "rates_label": "Illustrative preliminary rates — verify with local contractors/suppliers before budgeting.",
        "assumptions": [
            "Rates are illustrative per-sqft-of-built-up-area figures for the selected quality tier"
            + (" scaled to your cost_per_sqft input." if user_rate else "."),
            "Excludes land, approvals, external utilities, furniture and escalation.",
            f"Contingency of {contingency_pct}% is shown separately as grand_total.",
            "Ground floor weighted +15% (foundation/site), top floor +5% (roofing) in the floor-wise split.",
        ],
    }

# ---------------- Materials ----------------
def estimate_materials(spec, plan):
    builtup = plan["total_builtup_sqft"] or plan["footprint"]["area_sqft"]
    ctype = spec.get("budget", {}).get("construction_type", "RCC")
    steel_rate = {"RCC": 4.2, "Steel": 6.0, "Load Bearing": 2.5, "Other": 4.0}.get(ctype, 4.2)
    rooms = [r for f in plan["floors"] for r in f["rooms"]]
    wet = sum(1 for r in rooms if r["type"] in ("bathroom", "attached_bathroom"))
    kitchens = sum(1 for r in rooms if r["type"] == "kitchen")
    tile_area = sum(r["area_sqft"] for r in rooms if r["type"] not in ("garage", "balcony", "circulation")) or builtup * 0.9
    qty = {
        "cement_bags": ("Cement", builtup * 0.42, "bags (50 kg)", "0.42 bags x built-up sqft"),
        "steel_kg": ("Steel Reinforcement", builtup * steel_rate, "kg", f"{steel_rate} kg x built-up sqft ({ctype})"),
        "sand_cft": ("Sand", builtup * 1.9, "cft", "1.9 cft x built-up sqft"),
        "aggregate_cft": ("Aggregate", builtup * 1.35, "cft", "1.35 cft x built-up sqft"),
        "bricks": ("Bricks / Blocks", builtup * 9.0, "nos", "9 nos x built-up sqft"),
        "tiles_sqft": ("Floor Tiles", tile_area * 1.08, "sqft", "tiled room area x 1.08 wastage"),
        "paint_litres": ("Paint (primer + finish)", builtup * 0.18, "litres", "0.18 L x built-up sqft"),
    }
    items = [{"key": k, "label": label, "quantity": _r(q), "unit": unit, "formula": formula}
             for k, (label, q, unit, formula) in qty.items()]
    electrical_points = int(round(builtup / 55)) + wet * 4 + kitchens * 8
    plumbing_fixtures = wet * 5 + kitchens * 3 + 2
    return {
        "builtup_sqft": _r(builtup), "items": items,
        **{k: _r(v[1]) for k, v in qty.items()},
        "electrical": {"points_estimate": electrical_points,
                       "note": "Lump estimate: ~1 point per 55 sqft + wet-area/kitchen points. Final count per electrical layout."},
        "plumbing": {"fixtures_estimate": plumbing_fixtures, "bathrooms": wet, "kitchens": kitchens,
                     "note": "Lump estimate: 5 fixtures per bathroom, 3 per kitchen + 2 utility. Excludes external drainage/septic."},
        "assumptions": [
            "Thumb-rule quantities per sqft of built-up area for preliminary budgeting only.",
            "Actual quantities depend on structural design, wall lengths, openings and finishes.",
            "Add 5-10% wastage/breakage when ordering; tiles already include 8%.",
        ],
    }

# ---------------- Feasibility ----------------
def assess_feasibility(spec, plan, cost):
    checks, recs = [], []
    def add(name, status, message, rec=None):
        checks.append({"name": name, "status": status, "message": message})
        if rec: recs.append(rec)
    coverage = plan["coverage_pct"]
    if coverage > 85:
        add("Setbacks & coverage", "fail", f"Footprint covers {coverage}% of the plot after setbacks; most local bylaws cap coverage well below this.",
            "Increase setbacks or reduce footprint; verify local FAR/coverage rules with the authority.")
    elif coverage > 70:
        add("Setbacks & coverage", "warn", f"Footprint covers {coverage}% of the plot; check local coverage/FAR limits.",
            "Confirm permissible ground coverage and FAR for your zone before proceeding.")
    else:
        add("Setbacks & coverage", "ok", f"Footprint covers {coverage}% of the plot after setbacks.")
    util = cost.get("budget_utilization_pct")
    if util is None:
        add("Budget vs estimate", "warn", "No budget amount provided, so budget fit cannot be assessed.",
            "Enter a budget to see utilization against the preliminary estimate.")
    elif util > 115:
        add("Budget vs estimate", "fail", f"Estimate (incl. contingency) is {util}% of budget — significantly over.",
            "Reduce built-up area, drop a floor, choose Economy finishes, or raise the budget.")
    elif util > 100:
        add("Budget vs estimate", "warn", f"Estimate (incl. contingency) is {util}% of budget — slightly over.",
            "Trim finishes/interiors or keep a larger contingency buffer.")
    elif util < 55:
        add("Budget vs estimate", "warn", f"Estimate uses only {util}% of budget; scope may be undersized for the budget.",
            "Consider Premium finishes or additional rooms if the budget is firm.")
    else:
        add("Budget vs estimate", "ok", f"Estimate (incl. contingency) uses {util}% of budget.")
    rooms = [r for f in plan["floors"] for r in f["rooms"]]
    warnings = [w for f in plan["floors"] for w in f["warnings"]]
    omitted = [w for w in warnings if "omitted" in w]
    below_min = [w for w in warnings if "below the recommended" in w]
    if omitted:
        add("Rooms vs space", "fail", f"{len(omitted)} room(s) could not fit and were omitted from the concept layout.",
            "Reduce room count/sizes or add a floor.")
    elif below_min:
        add("Rooms vs space", "warn", f"{len(below_min)} room(s) are below recommended minimum dimensions.",
            "Consider merging small rooms or enlarging the footprint.")
    else:
        add("Rooms vs space", "ok", f"All {len(rooms)} placed rooms meet recommended minimum dimensions.")
    prefs = spec.get("preferences", {})
    has_garage = any(r["type"] == "garage" for r in rooms)
    if prefs.get("parking") and not has_garage:
        add("Parking", "warn", "Parking requested but no garage/parking space is in the room list.",
            "Add a garage or reserve stilt/open parking within setbacks if bylaws allow.")
    elif has_garage:
        add("Parking", "ok", "Garage/parking is placed at the front (road side).")
    else:
        add("Parking", "ok", "Parking not requested.")
    win_width = sum(w["width_ft"] for r in rooms for w in r["windows"])
    perimeter = 2 * (plan["footprint"]["w_ft"] + plan["footprint"]["l_ft"]) * max(len(plan["floors"]), 1)
    ratio = win_width / perimeter if perimeter else 0
    if ratio < 0.12:
        add("Ventilation & light", "warn", f"Window width is {round(ratio*100)}% of exterior wall length; interiors may feel dark.",
            "Try the 'light' variant, larger openings, or a courtyard/light well.")
    else:
        add("Ventilation & light", "ok", f"Window width is {round(ratio*100)}% of exterior wall length, with windows on exterior walls.")
    circ = sum(r["area_sqft"] for r in rooms if r["type"] == "circulation")
    circ_pct = circ / plan["total_builtup_sqft"] * 100 if plan["total_builtup_sqft"] else 0
    if circ_pct > 25:
        add("Circulation", "warn", f"Open/circulation space is {round(circ_pct)}% of built-up area — generous but costly.",
            "Convert part of the open space into a room or reduce the footprint.")
    elif circ_pct < 2 and len(rooms) > 6:
        add("Circulation", "warn", "Layout is tightly packed with almost no dedicated circulation space.",
            "Keep door swings and passage widths in mind during detailed design.")
    else:
        add("Circulation", "ok", f"Open/circulation space is {round(circ_pct)}% of built-up area.")
    budget_floors = spec.get("budget", {}).get("floors")
    if budget_floors and budget_floors != len(plan["floors"]):
        add("Floors", "warn", f"Budget assumes {budget_floors} floor(s) but the room plan has {len(plan['floors'])}.",
            "Align the floor count in budget and room planning.")
    else:
        add("Floors", "ok", f"{len(plan['floors'])} floor(s) planned, {plan['total_builtup_sqft']} sqft built-up on a {plan['plot_area_sqft']} sqft plot.")
    if spec.get("budget", {}).get("future_expansion"):
        if coverage > 75:
            add("Future expansion", "warn", "Future expansion requested but coverage is already high; vertical expansion needs structural provision.",
                "Ask the structural engineer to design foundations/columns for one extra floor now.")
        else:
            add("Future expansion", "ok", "Coverage leaves room for expansion; still design structure for the future floor now.")
            recs.append("Design foundations and columns for the future floor during initial construction — retrofitting costs far more.")
    if prefs.get("vastu"):
        recs.append("Vastu preference noted: kitchen/bedroom placement follows zone logic only; have a Vastu consultant review the concept before finalising.")
    if prefs.get("solar"):
        recs.append("Solar requested: reserve unshaded terrace area and conduit runs during RCC stage.")
    if prefs.get("rainwater"):
        recs.append("Rainwater harvesting requested: plan a recharge pit within setbacks and separate roof drainage.")
    if prefs.get("accessibility"):
        recs.append("Accessibility requested: keep door widths >= 3 ft clear, add a lift/ramp provision and grab-bar blocking in one bathroom.")
    if prefs.get("open_kitchen") or prefs.get("open_plan"):
        recs.append("Open kitchen/plan preference noted: dining and kitchen are zoned adjacently so the partition can be dropped in detailed design.")
    score = 100 - sum(18 if c["status"] == "fail" else 7 if c["status"] == "warn" else 0 for c in checks)
    score = max(5, min(98, score))
    return {"score": score, "checks": checks}, recs

def run_all(spec: dict, variant: str = "balanced", rates=None) -> dict:
    plan = generate_plan(spec, variant)
    cost = estimate_cost(spec, plan, rates)
    materials = estimate_materials(spec, plan)
    feasibility, recommendations = assess_feasibility(spec, plan, cost)
    return {"plan": plan, "feasibility": feasibility, "cost": cost,
            "materials": materials, "recommendations": recommendations}
