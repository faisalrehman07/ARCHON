# ARCHON Backend

Intelligent Architectural Planning & Blueprint Studio — API for preliminary,
rule-based concept planning: layout generation, cost/material estimates and
feasibility checks. **Honest scope:** deterministic planning logic, not AI
image generation, not CAD, not structural design. Every plan is a
"Preliminary concept plan — not an approved construction drawing", and cost /
material figures are illustrative thumb-rules to verify locally.

## Run

```bash
cd backend
python -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env        # set a real SECRET_KEY
SEED_DEMO=true .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
# API docs: http://localhost:8000/docs
```

Docker: `docker build -t archon-backend . && docker run -p 8000:8000 -e SECRET_KEY=<random> -e SEED_DEMO=true archon-backend`

Tests: `.venv/bin/python -m pytest tests -q`

## Demo account

`demo@archon.app` / `Demo@1234` — created by `python seed.py` or automatically
when `SEED_DEMO=true`. It owns a fully generated demo project
("Demo — 30x40 Modern Duplex": 30x40 ft plot, 3BHK duplex, Modern, saved
blueprint version v1) so first login immediately shows plan/cost/feasibility.
Disable seeding in real production.

## Design decisions (improvised defaults)

- Blank/partial specs get sensible defaults: 30x40 ft south-facing plot,
  setbacks 3/3/2/2 ft, INR 65,00,000 budget, Standard RCC, 2 floors, 3BHK
  duplex room programme, Modern style with open kitchen / solar / rainwater.
- Front/entrance sits on the road side; the drawing is flipped for a south
  road so the entrance is at the bottom, with a north note in plan + PDF.
- Rooms are zone-ordered (garage/living front, dining-kitchen adjacent in the
  middle, bedrooms/bathrooms rear), staircase pinned front-right and aligned
  across floors, windows only on exterior walls.
- Over-wide rooms are capped and the excess becomes labelled
  circulation/open space rather than one stretched room.

## Engines

- **Layout** (`app/engines.py`): buildable envelope = plot − setbacks;
  deterministic band/slicing packing guaranteeing no overlaps and rooms inside
  the envelope. Minimum dimensions per room type; rooms that cannot fit are
  omitted lowest-priority-first with explicit warnings — never silently
  forced. Variants: `balanced` / `space` (bigger living/bedrooms) / `light`
  (bigger balcony/living, wider windows).
- **Cost**: 17 categories with transparent `rate x built-up area` formulas,
  quality tiers (Economy/Standard/Premium/Luxury), construction-type factor,
  optional user `cost_per_sqft` scaling, editable per-category `rates`
  override, floor-wise split (ground +15%, top +5%), 7.5% contingency shown
  separately, budget utilization %. Rates are illustrative.
- **Materials**: thumb-rule quantities (cement bags, steel kg, sand/aggregate
  cft, bricks, tiles, paint) + electrical/plumbing lump estimates, each with
  its formula and assumptions.
- **Feasibility**: 0–100 score with ok/warn/fail checks (coverage/setbacks,
  budget, rooms vs space, parking, light/ventilation window ratio,
  circulation %, floors, future expansion) and actionable recommendations.
- **PDF** (`app/pdf.py`, reportlab): project/plot info, per-floor room tables,
  cost breakdown, materials, feasibility, assumptions, disclaimer, title
  block and north-direction text.

## API (base http://localhost:8000, Bearer JWT)

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{status:"ok"}` |
| GET | `/ready` | DB connectivity check (503 if down) |
| POST | `/auth/register` `/auth/login` | `{token, user}`; Argon2 hashing |
| GET | `/auth/me` | current user |
| GET/POST | `/projects` | list (owned + invited, with `role`) / create |
| GET/PUT/DELETE | `/projects/{id}` | RBAC below |
| POST | `/projects/{id}/duplicate` | copy spec, status Draft |
| POST | `/projects/{id}/generate` | `{variant?, rates?}` → plan/feasibility/cost/materials/recommendations; saves a version |
| GET | `/projects/{id}/versions` | summaries |
| GET/POST | `/projects/{id}/versions/{vid}` `/restore` | full result / restore |
| POST | `/estimate` | no-save live estimate (also returns `plan`) |
| GET | `/projects/{id}/export/pdf` | PDF download |
| POST/GET | `/projects/{id}/invites` | owner invites viewer/editor by email |
| POST/GET | `/projects/{id}/comments` | any member may comment |
| GET | `/projects/{id}/audit` | owner only |

Errors are consistent: `{detail, error_code}` (validation adds `errors[]`).

## Industrial-readiness notes

- **RBAC**: owner = full; invited `editor` = modify/generate/comment;
  `viewer` = read + comment only (writes → 403). Non-members get 404 so
  project existence is not leaked. Invites match the account email.
- **Audit log**: project create/update/duplicate/generate/restore/invite are
  stored and readable by the owner at `GET /projects/{id}/audit`.
- **Rate limiting**: in-memory sliding window per IP — auth
  (`RATE_LIMIT_AUTH_PER_MIN`, default 30) and generate/estimate
  (`RATE_LIMIT_GENERATE_PER_MIN`, default 60); excess → 429. Production path:
  move the bucket store to Redis so limits are shared across replicas
  (interface in `app/ratelimit.py` stays the same).
- **Logging**: structured JSON logs (`archon` logger) incl. request lines.
- **CORS**: from `CORS_ORIGINS` env (Vite dev origins by default; `*` only
  for local dev).
- **Config**: see `.env.example`. `SECRET_KEY` must be a long random value in
  production; the dev fallback logs a warning.
- **Database**: SQLite by default; set `DATABASE_URL=postgresql://...` for
  PostgreSQL (psycopg driver included). Schema is created via `create_all`
  on startup for zero-friction dev, and Alembic is wired for production
  migrations: `alembic upgrade head` (initial revision in
  `migrations/versions/0001_initial.py`; generate further revisions with
  `alembic revision --autogenerate` as models evolve).
- **Dockerfile** included with a `/health` healthcheck.

## Limitations

- Rectangular-envelope approximation for L-shaped/Custom plots (warned).
- Band packing is a concept layout: no wall thickness, door swings, structural
  grid, plumbing stacks or bylaw/FAR verification.
- Cost/material rates are illustrative Indian-market thumb-rules; localise
  before quoting. Excludes land, approvals, external utilities, escalation.
