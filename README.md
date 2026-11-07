# TDMS - Training and Development Management System

One web app for the Training Department (Training and Development Division, HRAD) of Figaro Culinary Group, covering Angel's Pizza, Angel's Pizza Express, Tien Ma's, Koobideh Kebab and Figaro Coffee.

**Status:** Phase 0 (repository, test runner, architecture checks). No app code yet. Current state: [docs/PROJECT-STATE.md](docs/PROJECT-STATE.md).

| What | Where |
| --- | --- |
| Implementation roadmap (the plan) | [docs/ROADMAP.md](docs/ROADMAP.md) |
| Documentation index | [docs/README.md](docs/README.md) |
| Old master plan (superseded, archived) | [docs/archive/PLAN.md](docs/archive/PLAN.md) |
| Old checklist (superseded, archived) | [docs/archive/CHECKLIST.md](docs/archive/CHECKLIST.md) |
| UI design (Claude Design, in progress) | [SVMI Command Center v2](https://claude.ai/design/p/2ed405f3-0ef3-42e2-9b79-93e0f03653d0?file=SVMI+Command+Center+v2.dc.html&via=share) |
| UI/UX design brief (in the archived plan, Section 5) | [Oct 3 modernization plan](https://claude.ai/share/99d7f117-2fcf-47eb-ae80-6266dc28fe82) |
| Module specs | [specs/](specs/) |
| Rules for Claude Code | [CLAUDE.md](CLAUDE.md) |

## What it replaces

| Module | Replaces |
| --- | --- |
| M0 Core master data | CONFIG tabs in TOIS PMS, SETTINGS tabs |
| M1 Trainee orientation | Manual lists |
| M2 Training programs and sessions | Training Program & Delivery Monitoring 2026 |
| M3 Team Leader program | [sys] Team leader Monitoring |
| M4 Proficiency and cross-training | TOIS PMS, Cross Trained Staffs Monitoring |
| M5 Store visits | SVMI |
| M6 CAPAR | CAPAR Rectification Monitoring |
| M7 Dashboards and reports | Summary tabs, manual reports |
| M8 Resource library (SOPs, manuals, memos, FAQs, forms, exams) | Scattered Drive folders and chat files |
| M9 KPI monitoring (restricted) | KPI Monitoring Hub (`lheiiyy/KPI-MONITORING-HUB`) |

The legacy SVMI and TL Monitoring code, and the SVMI PostgreSQL schema (`database/`), stay in `lheiiyy/TddProjectai` as reference.

## How it is built

Google Sheets is the database for now; the app is an Apps Script web app. It is built in four layers so the move to a full-stack app (PostgreSQL + REST API) only replaces the bottom layer:

```
screens (HTML/JS)  ->  api.js  ->  services (*.gs, business rules)  ->  repository (only file that touches Sheets)
                                                                        later: PostgreSQL
```

Repository layout ([ARCHITECTURE §0.3](docs/ARCHITECTURE.md)); each folder has a README with its layer rule:

```
CLAUDE.md        rules for Claude Code sessions
docs/            baseline documents, roadmap, archive/
specs/           one spec per module
config/          settings, schema, permissions
apps/api         NestJS API (GET /health, database module)
apps/web         React + Vite + Tailwind web app (hello page so far)
packages/shared  pure rules and types shared by api and web
db/migrations    plain SQL migrations (NNNN_name.up.sql / .down.sql); empty until FS-08
tools/           migration runner, dependency check (approved list), layer-lint tests
docker-compose.yml  local PostgreSQL 16
archive/         archive/apps-script/: the retired Apps Script code, tests, tools and runbooks (FS-01)
```

Node 22.12 or later. Install with `npm ci`, then `npm run lint`, `npm run typecheck`, `npm run build` and `npm test`. `npm test` runs the archived Apps Script suite (`npm run test:legacy`), the dependency check (`npm run check:deps`), the tools tests (migration helpers and layer lint) and the tests of every workspace; it needs no database.

Database: copy `.env.example` to `.env` and set `POSTGRES_PASSWORD` (never commit a real `.env`), run `docker compose up -d`, then `npm run db:up` (migrations; `db:down` and `db:status` also exist) and `npm run test:db` (integration tests; they need `TEST_DATABASE_URL` and each test file works in its own temporary database). Layer rules: `npm run lint:layers`.

## Planning skills

Two Claude Code skills live in `.claude/skills/`:

- `tdms-module-planning` - write the spec for one TDMS module.
- `web-app-project-planning` - plan any new web app from scratch.

## Rules that never change

- Never write to a live legacy sheet. Imports read from copies.
- Never commit `.clasprc.json`, passwords, tokens or private sheet IDs.
- Changes reach `main` through pull requests once building starts.
