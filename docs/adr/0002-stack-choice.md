# ADR-0002 · Stack choice: NestJS, PostgreSQL, React (Vite)

- **Status:** Accepted on 2026-11-06 (Leo merged PR #32). Prisma and the other tool details are confirmed in slice FS-03.
- **Decider:** Leo. **Date:** 2026-11-06. **Decision log entry:** D080 in [DECISIONS](../DECISIONS.md).
- **Depends on:** [ADR-0001](0001-drop-apps-script.md).

## Context

The architecture is layered with one-way calls (CLAUDE.md, ARCHITECTURE §0.2). The pure rules, the error model, the validation kernel and the date kernel are already written and tested in plain JavaScript. The owner is learning Git, so one language and a small number of moving parts matter.

## Decision

| Area | Choice |
| --- | --- |
| Language | TypeScript on server and client |
| API | NestJS, REST under `/api/v1`, same envelope and error codes as API-CONTRACT |
| Database | PostgreSQL 16, SQL migrations, Prisma Migrate (confirmed or replaced in slice FS-03, before any schema work) |
| Web | React with Vite, Tailwind CSS (mobile first), TanStack Query, React Router |
| Passwords | argon2id (security change, needs Leo's OK in slice FS-14) |
| Tests | Unit tests (Vitest or Jest), integration tests on a real Postgres in CI, Playwright at 360, 768 and 1280 px |
| Layout | npm workspaces: `apps/api`, `apps/web`, `packages/shared` (pure rules, DTO types, error codes) |
| Layer checks | dependency-cruiser or eslint-boundaries in CI, replacing `tests/arch` |

## Consequences

- Node 22 or later stays. Pinned versions, a lockfile and a dependency audit in CI become required.
- Nest modules, DI and guards map onto the existing pipeline (session, permission, service, repository).
- The shared package lets the pure rules run unchanged in server code and give types to the web app.
- Each new dependency still needs Leo's OK as a scope change (CLAUDE.md).

## Alternatives considered

- **Express or Fastify:** less structure to enforce the layer rule.
- **Drizzle, TypeORM or Kysely:** equally valid. Prisma is preferred for its migration tooling; the choice is easy to change before the first schema slice.
- **Next.js:** couples UI and API; Leo asked for NestJS with a Vite front end.
- **Django or Rails:** a different language, and the existing TypeScript-portable rules would be lost.
