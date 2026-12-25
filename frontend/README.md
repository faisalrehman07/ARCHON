# ARCHON Frontend

Intelligent Architectural Planning & Blueprint Studio — React + TypeScript + Vite, plain structured CSS (no Tailwind config risk), Three.js for 3D, custom SVG charts/blueprint.

## Run
```bash
npm install
cp .env.example .env   # set VITE_API_URL (dev default http://localhost:8000)
npm run dev            # http://localhost:5173
npm run build          # tsc --noEmit && vite build  -> dist/
npm run preview
```

## Production / Docker
```bash
docker build --build-arg VITE_API_URL=https://api.example.com -t archon-frontend .
docker run -p 8080:80 archon-frontend
```
`VITE_API_URL` is baked in at build time. In production builds there is **no hardcoded localhost**: unset means same-origin `/api` (see the commented nginx proxy in `nginx.conf`). Localhost is only the Vite *dev* fallback.

## Demo / offline resilience
If the backend is unreachable (network error/timeout), the app switches to a clearly badged **Demo mode**: local auth stub (`demo@archon.app`, any 6+ char password — hint shown on login), projects/versions/invites/comments in `localStorage`, and a deterministic client-side concept generator (area-weighted slicing layout) + cost/material estimator returning the exact API shapes. A labelled sample project auto-seeds on first demo run so blueprint/3D/cost are visible immediately. HTTP errors from a reachable backend are surfaced, not masked as demo.

## Screens
- **Auth + Dashboard** — stats, search/status filter/sort, create/duplicate/delete, inline status change, sample loader.
- **Wizard (4 steps)** — Project & Plot (live area/envelope/coverage + validation), Budget & Construction (debounced live feasibility via `/estimate`), Rooms per floor (steppers, add/remove floor, suggested dimensions), Preferences (10 style cards, toggles, dream-house text). Smart presets: 20×30 compact 2BHK, 30×40 family 3BHK, 40×60 4BHK duplex.
- **Blueprint studio** — interactive SVG per floor: colour-coded rooms, labels/dimensions/area, door/window marks, dimension lines, north arrow, road direction, scale bar, title block; zoom (+/−/wheel/buttons), pan, `0` fit, `Esc` deselect; click/drag rooms, inspector rename/resize/reposition with collision + envelope validation (invalid edits revert with a message), add/remove room, floor tabs, Balanced / More Space / More Light regeneration + 3-concept compare (area/rooms/feasibility/cost), warnings, SVG/PNG export, backend PDF export.
- **3D** — Three.js (lazy-loaded chunk) extruded walls/slabs/roof/parapet, glass windows, doors, trees/driveway/solar hint; orbit controls, all/single floor, wall-height + daylight sliders, exterior finish swatches. Reflects the edited plan.
- **Cost & Materials** — category bar chart, floor-wise table, finish tiers, budget-utilisation gauge, editable rate × multiplier re-estimate, materials table + assumptions, feasibility checks + recommendations.
- **Collaboration** — invites (email + viewer/editor/owner) and comments thread.
- **Versions & Audit** — version list with restore, plus a visible audit/activity trail per project.

## Industrial-ready details
- Error boundary around the app; loading spinners, empty states and error+retry states on dashboard, collaboration and history.
- Form validation with inline messages (auth, wizard steps, invites, comments, rates).
- Role-aware UI: if the API returns `role`/`my_role: "viewer"` on a project, edit/generate/delete/duplicate/invite controls are disabled and the studio is read-only (defensive: absent role = owner).
- Accessibility basics: labels on inputs, `aria-label`/`role` on controls, switches, tabs and plan rooms, visible focus ring, keyboard shortcuts, high-contrast ink-on-paper palette.
- Defensive rendering of cost/materials/feasibility payloads (missing fields degrade gracefully).

## Design decisions (improvised)
- **Dark blueprint + light drafting hybrid**: deep-navy studio chrome with a faint blueprint grid in the hero; warm drafting-paper canvas for plans so drawings read like a real sheet. Amber accent = surveyor's mark; red reserved for selection/warnings.
- **Never an empty first run**: demo account hint + auto-seeded sample project with a generated plan, because a blueprint studio must show a blueprint immediately.
- **Presets over blank forms**: the three most common Indian plot programmes pre-fill the wizard; every value stays editable.
- **Honest labels everywhere**: "preliminary concept — not for construction", "illustrative rates", demo-mode badge, thumb-rule material quantities. The plan is a concept aid, not sanction drawings.
- **Editing with guardrails**: free drag/resize, but collision/envelope validation reverts invalid edits with a plain-language reason instead of silently corrupting the plan.
- **No heavy chart/UI libraries**: custom SVG keeps the bundle lean and the drawing crisp at any zoom; Three.js is code-split so first paint stays fast.

## API contract
Bearer token in `localStorage` (`archon_token`); endpoints per spec: `/auth/*`, `/projects` CRUD + duplicate, `/projects/{id}/generate|versions|export/pdf|invites|comments`, `/estimate`. See `src/api.ts` and `src/types.ts`.
