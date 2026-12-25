# ARCHON — Intelligent Architectural Planning & Blueprint Studio

Industrial-grade preliminary architectural planning platform: enter plot, budget,
room programme and preferences → generate constraint-checked 2D floor plans,
interactive blueprint editing, Three.js 3D massing, construction cost and
material estimates, feasibility analysis, version history, collaboration, and
PDF/SVG/PNG export.

> **Honest scope:** ARCHON produces *preliminary concept plans* for discussion
> and feasibility. It is **not** an approved construction drawing. Structural
> design, MEP, soil testing, bylaw/approval verification and construction
> documents require licensed architects/engineers. Cost and material rates are
> **illustrative, configurable thumb-rules**, not live market prices.

## Live demo

**https://faisalrehman07.github.io/ARCHON/** — the frontend runs on GitHub
Pages in demo mode (seeded 30×40 Modern Duplex, blueprint/3D/cost fully
usable in the browser; data stays local). Accounts, cloud sync,
collaboration and backend PDF export need the FastAPI backend — run the full
stack with Docker below. Pages setup: repo Settings → Pages → Deploy from a
branch → `main` → `/docs`.

## Architecture

```
┌────────────────────────────┐      REST/JSON (JWT)      ┌─────────────────────────────┐
│ Frontend (React+TS+Vite)   │ ────────────────────────▶ │ Backend (FastAPI)           │
│ · Dashboard + 4-step wizard│                           │ · Auth (Argon2 + JWT)       │
│ · Interactive SVG blueprint│                           │ · Layout engine (constraint │
│ · Three.js 3D massing      │                           │   packing, no overlaps)     │
│ · Cost/material charts     │                           │ · Cost/material/feasibility │
│ · Demo/offline fallback    │                           │ · PDF export (reportlab)    │
└────────────────────────────┘                           │ · RBAC + audit + versions   │
        nginx (/api proxy)                               └──────────────┬──────────────┘
                                                                        │ SQLAlchemy
                                                              ┌─────────▼─────────┐
                                                              │ PostgreSQL/SQLite │
                                                              └───────────────────┘
```

- `frontend/` — React 18, TypeScript, Vite, structured CSS, Three.js (lazy chunk), custom SVG blueprint/charts.
- `backend/` — FastAPI, SQLAlchemy, Alembic migrations, JWT, structured JSON logging, rate limiting, health/readiness.
- `docker-compose.yml` — PostgreSQL + backend + frontend (nginx, same-origin `/api` proxy).
- `.github/workflows/ci.yml` — backend pytest + frontend typecheck/build.

## Quick start (Docker, recommended)

```bash
cp .env.example .env        # edit SECRET_KEY and POSTGRES_PASSWORD
docker compose up --build
```

Open http://localhost:8080 — demo login `demo@archon.app` / `Demo@1234`
(seeded 30×40 Modern Duplex with a generated blueprint; disable with
`SEED_DEMO=false` in production). API docs: http://localhost:8000/docs

## Local development (Windows)

Backend (PowerShell):

```powershell
cd archon\backend
py -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:SEED_DEMO = "true"
uvicorn app.main:app --reload --port 8000
```

Frontend (second PowerShell):

```powershell
cd archon\frontend
npm install
npm run dev
```

Open http://localhost:5173. If the backend is unreachable the UI enters a
clearly badged **Demo mode** (local data + client-side generator) so it never
dead-ends.

## Workflow

1. **Project & plot** — client, location, dimensions/unit, road direction,
   shape, setbacks; plot area and buildable envelope auto-calculated/validated.
   Smart presets: 20×30 2BHK, 30×40 3BHK, 40×60 4BHK duplex.
2. **Budget & construction** — budget/currency, cost per sq ft, floors, RCC/
   Steel/Load Bearing, quality tier, timeline, future expansion; live
   feasibility score.
3. **Rooms per floor** — 19 room types with counts and suggested dimensions.
4. **Preferences** — 10 architectural styles, open kitchen/plan, light,
   ventilation, Vastu (optional), gardens, parking, accessibility,
   sustainability/solar/rainwater, free-text dream house.
5. **Blueprint studio** — zoom/pan, select/drag/resize/rename rooms with
   collision + envelope validation (invalid edits revert), add/remove rooms,
   floor tabs, 3 design concepts (Balanced / More Space / More Light) with
   comparison, version history with restore, warnings never hidden.
6. **3D** — extruded walls/slabs/roof/windows/doors from the plan, orbit/zoom,
   floor toggle, wall height, daylight slider, exterior finishes.
7. **Cost & materials** — 17-category breakdown, Economy/Standard/Premium
   comparison, budget utilisation, editable rates, material quantities with
   formulas/assumptions, feasibility checks and recommendations.
8. **Export & collaborate** — PDF report, SVG/PNG blueprint; invite
   viewer/editor collaborators, comments, audit trail.

## Engines (deterministic, tested — no fake AI/CAD)

- **Layout:** buildable envelope = plot − setbacks; zone-ordered slicing/band
  packing guaranteeing no overlaps and rooms inside the envelope; living/garage
  toward the road, kitchen–dining adjacency, bathrooms in the bedroom zone,
  staircase pinned identically across floors; doors on shared/front walls,
  windows only on exterior walls; minimum room dimensions enforced, un-fittable
  rooms omitted lowest-priority-first **with explicit warnings**.
- **Cost:** transparent `rate × built-up area` per category, quality-tier and
  construction-type factors, editable rate overrides, floor-wise split,
  7.5% contingency, budget utilisation. Illustrative Indian-market thumb-rules
  excluding land, approvals, utilities and escalation.
- **Materials:** cement bags, steel kg, sand/aggregate cft, bricks, tiles,
  paint, electrical/plumbing estimates — each with formula + assumptions.
- **Feasibility:** 0–100 score with ok/warn/fail checks (coverage, budget,
  rooms vs space, parking, light/ventilation window-wall ratio, circulation,
  expansion) and recommendations.

## API overview

`GET /health`, `GET /ready` · `POST /auth/register|login`, `GET /auth/me` ·
`GET/POST /projects`, `GET/PUT/DELETE /projects/{id}`,
`POST /projects/{id}/duplicate` · `POST /projects/{id}/generate`,
`GET /projects/{id}/versions`, restore · `POST /estimate` ·
`GET /projects/{id}/export/pdf` · invites/comments/audit.
Role-based access: owner > editor > viewer (viewer read/comment only).
Rate limits on auth and generation; consistent `{detail,error_code}` errors.

## Deployment notes

- Set a long random `SECRET_KEY`, real `POSTGRES_PASSWORD`, `SEED_DEMO=false`,
  and restrict `CORS_ORIGINS`.
- Run Alembic migrations (`alembic upgrade head` in `backend/`) for schema
  changes; `create_all` covers first-boot/dev.
- Put the stack behind HTTPS (reverse proxy / cloud load balancer). The
  in-memory rate limiter is per-process — move to Redis when scaling replicas.
- Frontend API URL is build-time (`VITE_API_URL`); Compose uses same-origin
  `/api` via nginx proxy.

## Tests

```bash
cd backend && python -m pytest -q     # auth, RBAC, layout, cost, materials, feasibility, PDF
cd frontend && npx tsc --noEmit && npm run build
```

## Limitations

Rectangular-envelope approximation for L-shaped/Custom plots (warned in-plan);
no wall thickness/door swings/structural grid/bylaw verification; 3D is
massing, not photoreal; concept-compare previews use the local generator
(Apply uses the backend); PDF export needs the backend (SVG/PNG work offline).
