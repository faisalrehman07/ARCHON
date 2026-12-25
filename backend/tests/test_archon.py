import os
from conftest import make_user
from app.schemas import default_spec, normalize_spec
from app.engines import run_all, generate_plan

def spec_30x40():
    return default_spec()

def overlaps(a, b):
    return not (a["x_ft"] + a["w_ft"] <= b["x_ft"] + 0.01 or b["x_ft"] + b["w_ft"] <= a["x_ft"] + 0.01
                or a["y_ft"] + a["l_ft"] <= b["y_ft"] + 0.01 or b["y_ft"] + b["l_ft"] <= a["y_ft"] + 0.01)

# ---- health / readiness ----
def test_health_and_ready(client):
    assert client.get("/health").json() == {"status": "ok"}
    r = client.get("/ready")
    assert r.status_code == 200 and r.json()["database"] == "ok"

# ---- auth ----
def test_auth_flow(client):
    u = make_user(client)
    me = client.get("/auth/me", headers=u["headers"])
    assert me.status_code == 200 and me.json()["email"] == u["email"]
    login = client.post("/auth/login", json={"email": u["email"], "password": u["password"]})
    assert login.status_code == 200 and login.json()["token"]
    bad = client.post("/auth/login", json={"email": u["email"], "password": "wrong-password"})
    assert bad.status_code == 401 and "detail" in bad.json()
    dup = client.post("/auth/register", json={"name": "X", "email": u["email"], "password": "Password123"})
    assert dup.status_code == 409
    weak = client.post("/auth/register", json={"name": "X", "email": "new@example.com", "password": "short"})
    assert weak.status_code == 422 and weak.json()["error_code"] == "validation_error"
    assert client.get("/auth/me").status_code == 401

# ---- CRUD / ownership ----
def test_project_crud_duplicate_and_isolation(client):
    a, b = make_user(client), make_user(client)
    r = client.post("/projects", headers=a["headers"],
                    json={"name": "Villa", "client_name": "C", "location": "Dubai", "spec": spec_30x40()})
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    assert client.get(f"/projects/{pid}", headers=b["headers"]).status_code == 404
    assert client.put(f"/projects/{pid}", headers=b["headers"], json={"name": "Hijack"}).status_code == 404
    assert client.get("/projects", headers=b["headers"]).json() == []
    upd = client.put(f"/projects/{pid}", headers=a["headers"], json={"status": "Under Review"})
    assert upd.json()["status"] == "Under Review"
    bad = client.put(f"/projects/{pid}", headers=a["headers"], json={"status": "Bogus"})
    assert bad.status_code == 422
    dup = client.post(f"/projects/{pid}/duplicate", headers=a["headers"])
    assert dup.status_code == 201 and dup.json()["name"].endswith("(Copy)")
    assert client.delete(f"/projects/{pid}", headers=a["headers"]).json() == {"ok": True}
    assert client.get(f"/projects/{pid}", headers=a["headers"]).status_code == 404

def test_blank_project_gets_defaults(client):
    a = make_user(client)
    r = client.post("/projects", headers=a["headers"], json={"name": "Blank"})
    assert r.status_code == 201 and r.json()["spec"]["floors"]
    gen = client.post(f"/projects/{r.json()['id']}/generate", headers=a["headers"], json={})
    assert gen.status_code == 200 and gen.json()["plan"]["floors"]

def test_ui_labels_are_normalised_to_canonical_values():
    spec = normalize_spec({
        "plot": {"road_direction": "North-East", "shape": "L-Shaped"},
        "budget": {"construction_type": "RCC Framed"},
        "floors": [{"name": "Ground Floor", "rooms": [{"type": "living"}]}]})
    assert spec["plot"]["road_direction"] == "East"
    assert spec["plot"]["shape"] == "L-shaped"
    assert spec["budget"]["construction_type"] == "RCC"
    assert generate_plan(spec)["floors"]

# ---- layout engine ----
def test_layout_no_overlap_inside_envelope_setbacks():
    plan = generate_plan(normalize_spec(spec_30x40()))
    # 30 wide -2-2 = 26 ; 40 long -3-3 = 34
    assert plan["footprint"]["w_ft"] == 26 and plan["footprint"]["l_ft"] == 34
    for floor in plan["floors"]:
        rooms = floor["rooms"]
        for r in rooms:
            assert r["x_ft"] >= -0.01 and r["y_ft"] >= -0.01
            assert r["x_ft"] + r["w_ft"] <= floor["width_ft"] + 0.02
            assert r["y_ft"] + r["l_ft"] <= floor["length_ft"] + 0.02
            assert r["area_sqft"] > 0
        for i in range(len(rooms)):
            for j in range(i + 1, len(rooms)):
                assert not overlaps(rooms[i], rooms[j]), (rooms[i]["label"], rooms[j]["label"])

def test_staircase_aligned_across_floors_and_living_front():
    plan = generate_plan(normalize_spec(spec_30x40()))
    stairs = [next(r for r in f["rooms"] if r["type"] == "staircase") for f in plan["floors"]]
    assert len(stairs) == 2
    assert stairs[0]["x_ft"] == stairs[1]["x_ft"] and stairs[0]["y_ft"] == stairs[1]["y_ft"]
    living = next(r for r in plan["floors"][0]["rooms"] if r["type"] == "living")
    # road South -> front is bottom edge
    assert living["y_ft"] + living["l_ft"] >= plan["footprint"]["l_ft"] - 0.02
    garage = next(r for r in plan["floors"][0]["rooms"] if r["type"] == "garage")
    assert garage["y_ft"] + garage["l_ft"] >= plan["footprint"]["l_ft"] - 0.02
    assert any(d["wall"] == "S" for d in garage["doors"])

def test_windows_on_exterior_and_doors_present():
    plan = generate_plan(normalize_spec(spec_30x40()))
    for floor in plan["floors"]:
        for r in floor["rooms"]:
            if r["type"] in ("living", "bedroom", "master_bedroom", "kitchen"):
                assert r["doors"], r["label"]
            for w in r["windows"]:
                if w["wall"] == "W": assert r["x_ft"] <= 0.02
                if w["wall"] == "E": assert r["x_ft"] + r["w_ft"] >= floor["width_ft"] - 0.02
                if w["wall"] == "N": assert r["y_ft"] <= 0.02
                if w["wall"] == "S": assert r["y_ft"] + r["l_ft"] >= floor["length_ft"] - 0.02

def test_tiny_plot_warns_and_omits():
    spec = normalize_spec({
        "plot": {"length_ft": 20, "width_ft": 15, "setback_front_ft": 2, "setback_rear_ft": 2,
                 "setback_left_ft": 1, "setback_right_ft": 1},
        "budget": {"amount": 100000, "floors": 1},
        "floors": [{"name": "Ground Floor", "rooms": [
            {"type": "living"}, {"type": "master_bedroom"}, {"type": "bedroom", "count": 3},
            {"type": "kitchen"}, {"type": "theatre"}, {"type": "balcony"}, {"type": "store"}]}]})
    result = run_all(spec)
    warnings = result["plan"]["floors"][0]["warnings"]
    assert warnings, "tiny plot must warn"
    assert any("omitted" in w or "below" in w for w in warnings)
    checks = {c["name"]: c["status"] for c in result["feasibility"]["checks"]}
    assert checks["Rooms vs space"] in ("warn", "fail")
    assert checks["Budget vs estimate"] == "fail"
    assert result["feasibility"]["score"] < 70

def test_variants_differ_and_deterministic():
    spec = normalize_spec(spec_30x40())
    a = generate_plan(spec, "balanced"); b = generate_plan(spec, "balanced")
    assert a == b
    light = generate_plan(spec, "light")
    win = lambda p: sum(w["width_ft"] for f in p["floors"] for r in f["rooms"] for w in r["windows"])
    assert win(light) >= win(a)

# ---- cost / materials ----
def test_cost_totals_tiers_and_rates_override():
    result = run_all(normalize_spec(spec_30x40()))
    cost = result["cost"]
    assert abs(sum(c["amount"] for c in cost["categories"]) - cost["total"]) < 1.0
    assert len(cost["categories"]) == 17
    assert cost["tiers"]["Economy"]["total"] < cost["tiers"]["Standard"]["total"] < cost["tiers"]["Premium"]["total"]
    assert abs(sum(f["amount"] for f in cost["floor_wise"]) - cost["total"]) < 1.0
    assert cost["budget_utilization_pct"] is not None
    cheap = run_all(normalize_spec(spec_30x40()), rates={"rcc": 10})
    assert cheap["cost"]["breakdown"]["rcc"] < cost["breakdown"]["rcc"]

def test_materials_positive_and_scale():
    small = run_all(normalize_spec(spec_30x40()))["materials"]
    big_spec = spec_30x40(); big_spec["plot"]["width_ft"] = 60; big_spec["plot"]["length_ft"] = 80
    big = run_all(normalize_spec(big_spec))["materials"]
    for k in ("cement_bags", "steel_kg", "sand_cft", "aggregate_cft", "bricks", "tiles_sqft", "paint_litres"):
        assert small[k] > 0 and big[k] > small[k], k
    assert small["assumptions"]

# ---- generate / versions / estimate / pdf ----
def test_generate_versions_restore_estimate_pdf(client):
    a = make_user(client)
    pid = client.post("/projects", headers=a["headers"],
                      json={"name": "Gen", "spec": spec_30x40()}).json()["id"]
    gen = client.post(f"/projects/{pid}/generate", headers=a["headers"], json={"variant": "space"})
    assert gen.status_code == 200, gen.text
    body = gen.json()
    for k in ("plan", "feasibility", "cost", "materials", "recommendations"):
        assert k in body
    assert client.get(f"/projects/{pid}", headers=a["headers"]).json()["status"] == "Blueprint Generated"
    versions = client.get(f"/projects/{pid}/versions", headers=a["headers"]).json()
    assert len(versions) == 1 and versions[0]["summary"]["room_count"] > 0
    vid = versions[0]["id"]
    full = client.get(f"/projects/{pid}/versions/{vid}", headers=a["headers"])
    assert full.status_code == 200 and full.json()["plan"]["floors"]
    restored = client.post(f"/projects/{pid}/versions/{vid}/restore", headers=a["headers"])
    assert restored.status_code == 200 and restored.json()["cost"]["total"] == body["cost"]["total"]
    est = client.post("/estimate", headers=a["headers"], json={"spec": spec_30x40()})
    assert est.status_code == 200
    for k in ("feasibility", "cost", "materials", "recommendations"):
        assert k in est.json()
    pdf = client.get(f"/projects/{pid}/export/pdf", headers=a["headers"])
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert "application/pdf" in pdf.headers["content-type"]

# ---- collaboration / RBAC / audit ----
def test_viewer_readonly_editor_can_modify_and_audit(client):
    owner, viewer, editor = make_user(client), make_user(client), make_user(client)
    pid = client.post("/projects", headers=owner["headers"],
                      json={"name": "Collab", "spec": spec_30x40()}).json()["id"]
    r = client.post(f"/projects/{pid}/invites", headers=owner["headers"],
                    json={"email": viewer["email"], "role": "viewer"})
    assert r.status_code == 201
    client.post(f"/projects/{pid}/invites", headers=owner["headers"],
                json={"email": editor["email"], "role": "editor"})
    # viewer: read + comment ok, modify/generate/delete forbidden
    assert client.get(f"/projects/{pid}", headers=viewer["headers"]).status_code == 200
    assert client.get(f"/projects/{pid}", headers=viewer["headers"]).json()["role"] == "viewer"
    assert client.put(f"/projects/{pid}", headers=viewer["headers"], json={"name": "No"}).status_code == 403
    assert client.post(f"/projects/{pid}/generate", headers=viewer["headers"], json={}).status_code == 403
    assert client.delete(f"/projects/{pid}", headers=viewer["headers"]).status_code == 403
    c = client.post(f"/projects/{pid}/comments", headers=viewer["headers"], json={"body": "Looks good"})
    assert c.status_code == 201 and c.json()["author"]
    # editor: modify + generate ok, invite/audit owner-only
    assert client.put(f"/projects/{pid}", headers=editor["headers"], json={"location": "Sharjah"}).status_code == 200
    assert client.post(f"/projects/{pid}/generate", headers=editor["headers"], json={}).status_code == 200
    assert client.post(f"/projects/{pid}/invites", headers=editor["headers"],
                       json={"email": "x@example.com", "role": "viewer"}).status_code == 403
    assert client.get(f"/projects/{pid}/audit", headers=editor["headers"]).status_code == 403
    comments = client.get(f"/projects/{pid}/comments", headers=owner["headers"]).json()
    assert len(comments) == 1
    invites = client.get(f"/projects/{pid}/invites", headers=owner["headers"]).json()
    assert len(invites) == 2
    audit = client.get(f"/projects/{pid}/audit", headers=owner["headers"])
    assert audit.status_code == 200
    actions = [a["action"] for a in audit.json()]
    for expected in ("project.create", "project.invite", "project.update", "project.generate"):
        assert expected in actions, actions

def test_seed_demo_project(client):
    from app.database import SessionLocal
    from app.seed import seed_demo
    db = SessionLocal()
    try:
        info = seed_demo(db)
        info2 = seed_demo(db)  # idempotent
    finally:
        db.close()
    assert info["project_id"] == info2["project_id"]
    login = client.post("/auth/login", json={"email": "demo@archon.app", "password": "Demo@1234"})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['token']}"}
    projects = client.get("/projects", headers=headers).json()
    assert projects and "Demo" in projects[0]["name"]
    versions = client.get(f"/projects/{info['project_id']}/versions", headers=headers).json()
    assert len(versions) >= 1 and versions[0]["summary"]["est_cost"] > 0

# ---- rate limiting (last: manipulates env) ----
def test_rate_limit_triggers(client):
    os.environ["RATE_LIMIT_AUTH_PER_MIN"] = "3"
    try:
        statuses = [client.post("/auth/login", json={"email": "nobody@example.com",
                                                     "password": "whatever123"}).status_code
                    for _ in range(6)]
        assert 429 in statuses, statuses
    finally:
        os.environ.pop("RATE_LIMIT_AUTH_PER_MIN", None)
