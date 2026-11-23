# Roadmap page (TDMS-ROADMAP-PAGE)

A read-only, self-contained HTML page that shows the platform roadmap: the phase timeline, a status chip per FS slice, the overall progress, a "Needs Leo" panel, and the time and commit it was built from. It has no script, no framework and no runtime dependency, and it holds no secret and no personal data.

- Sources: `docs/PLAN.md` (FS rows of §11, milestones of §12, open items of §15) and the `## Slice status` table in `docs/PROJECT-STATE.md`.
- `core.mjs` is pure (no I/O, no clock); `build.mjs` reads the two docs and writes `dist/roadmap/index.html`.
- Build locally: `npm run build:roadmap`. Tests: `npm run test:roadmap`.
- The build fails on an unknown status word, an unknown FS id or a duplicate row in the status table, so a wrong table never becomes a wrong page.

## Keeping it current

Each slice updates its own row in the `## Slice status` table of `docs/PROJECT-STATE.md`. Status is exactly one of `Done`, `In progress`, `Next` or `Blocked`; a slice that is not listed shows as `Not started`.

## Who does what

- **GitHub Action** (`.github/workflows/roadmap.yml`): on each push to `main` that changes the sources, and when run by hand, it runs the parser tests, builds the page and keeps it as the `roadmap-page` artifact for 30 days. It does not deploy, push or comment, and it uses no stored value. If Cloudflare fails, download the page from that artifact.
- **Cloudflare Pages** (Git integration): watches `main`, runs the build itself and hosts the page. No Cloudflare token is stored in GitHub.

## Cloudflare Pages steps (Leo, one time)

1. Cloudflare dashboard -> **Workers & Pages** -> **Create** -> **Pages** -> **Connect to Git**. Authorize the Cloudflare GitHub app for the repository **lheiiyy/TDMS only** (not all repositories).
2. Build settings:
   - Production branch: `main`
   - Framework preset: **None**
   - Build command: `node tools/roadmap-page/build.mjs`
   - Build output directory: `dist/roadmap`
   - Root directory: leave blank
3. Environment variables (Production):
   - `SKIP_DEPENDENCY_INSTALL` = `1` (Cloudflare must not run `npm ci`; the build needs Node only)
   - `NODE_VERSION` = `22`
4. **Save and Deploy**. Then **Settings** -> **Builds** -> **Branch control**: Preview deployments **None** (only `main` is built).
5. Restrict the page to Leo: **Zero Trust** -> **Access** -> **Applications** -> **Add an application** -> **Self-hosted**. Application domain: the project's `<name>.pages.dev` address. Add a policy: Action **Allow**, Include **Emails** = Leo's own email address only. Login method: **One-time PIN**. Save, then open the page in a private window and check that it asks for the PIN.

Worked when: the `pages.dev` address asks for the one-time PIN, and after sign-in the page footer shows the commit of the latest `main`.

If the Cloudflare build fails before it starts (as happened for staging, D090), use the workflow artifact and tell the Lead; another host is a separate OK.
