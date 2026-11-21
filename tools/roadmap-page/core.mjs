// TDMS-ROADMAP-PAGE: pure parser and renderer for the static roadmap page (docs/plan-roadmap-page.md).
// No I/O, no clock and no environment: build.mjs reads the docs and passes the build time and commit in.
import statusCore from '../status-dashboard/core.js';

const { parsePlan } = statusCore;

/** The status words allowed in the Slice status table of docs/PROJECT-STATE.md. */
export const STATUSES = ['Done', 'In progress', 'Next', 'Blocked'];
const NOT_STARTED = 'Not started';
const GATE = /\b(?:G|CD|AMB|ISS|D)-[\w-]+|\bLeo\b|\bOK\b/;

export function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

/** Markdown to plain text for display: links keep their label; bold, code and strike marks go. */
export function plainText(value) {
  return String(value ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|~~|`/g, '')
    .trim();
}

function cells(line) {
  return line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
}

/** Lines of the section that starts with a heading matching `heading`, up to the next heading of any level. */
function section(markdown, heading) {
  const lines = String(markdown || '').split(/\r?\n/);
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) return null;
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line)) break;
    out.push(line);
  }
  return out;
}

/**
 * Reads the `## Slice status` table. Returns a Map of FS id to { status, note }.
 * Throws on a missing table, an unknown status word, an id not in `knownIds` or a duplicate row,
 * so a wrong table fails the build instead of showing a silent wrong page.
 */
export function parseStatusTable(markdown, knownIds) {
  const lines = section(markdown, /^##\s+Slice status\s*$/);
  if (!lines) throw new Error('docs/PROJECT-STATE.md has no "## Slice status" table');
  const known = new Set(knownIds);
  const rows = new Map();
  let inTable = false;
  for (const line of lines) {
    if (!line.startsWith('|')) {
      if (inTable) break;
      continue;
    }
    inTable = true;
    const [id, status, note = ''] = cells(line);
    if (id === 'ID' || /^-+$/.test(id)) continue;
    if (!/^FS-\d{2}$/.test(id) || !known.has(id)) {
      throw new Error(`Slice status: "${id}" is not an FS id in docs/PLAN.md`);
    }
    if (!STATUSES.includes(status)) {
      throw new Error(`Slice status: ${id} has "${status}"; use one of ${STATUSES.join(', ')}`);
    }
    if (rows.has(id)) throw new Error(`Slice status: duplicate row for ${id}`);
    rows.set(id, { status, note });
  }
  return rows;
}

/** The numbered items of PLAN §15 that are still open (struck-through items are resolved). */
export function parseOpenItems(planMarkdown) {
  const lines = section(planMarkdown, /^##\s+15\.\s/);
  if (!lines) return [];
  return lines
    .map((l) => /^\d+\.\s+(.*)$/.exec(l))
    .filter((m) => m && !m[1].startsWith('~~'))
    .map((m) => plainText(m[1]));
}

/** Rows of the PLAN §12 milestone table: { id, after, what }. */
export function parseMilestones(planMarkdown) {
  const lines = section(planMarkdown, /^##\s+12\.\s/) || [];
  return lines
    .filter((l) => /^\|\s*(?:M\d+|REL-\d+)\s*\|/.test(l))
    .map((l) => {
      const [id, after, what] = cells(l);
      return { id, after, what: plainText(what) };
    });
}

/** Joins PLAN rows with the status table into the page model. */
export function buildModel({ plan, state }) {
  const rows = parsePlan(plan);
  if (rows.length === 0) throw new Error('docs/PLAN.md has no FS rows; the page would show 0%');
  const status = parseStatusTable(
    state,
    rows.map((r) => r.id),
  );
  const milestones = parseMilestones(plan);
  const milestoneOf = new Map(milestones.map((m) => [m.after, m.id]));

  const phases = [];
  const needsLeo = parseOpenItems(plan).map((text) => ({ source: 'PLAN §15', text }));
  const blocked = [];
  const waiting = [];
  for (const r of rows) {
    let phase = phases[phases.length - 1];
    if (!phase || phase.name !== r.phase) {
      phase = { name: r.phase, slices: [], done: 0, total: 0 };
      phases.push(phase);
    }
    const s = status.get(r.id) || { status: NOT_STARTED, note: '' };
    const slice = {
      id: r.id,
      feature: plainText(r.feature),
      size: plainText(r.size),
      blockedBy: plainText(r.blockedBy),
      status: s.status,
      note: plainText(s.note),
      milestone: milestoneOf.get(r.id) || '',
    };
    phase.slices.push(slice);
    phase.total += 1;
    if (slice.status === 'Done') phase.done += 1;
    if (slice.status === 'Blocked') {
      blocked.push({
        source: slice.id,
        text: `${slice.id} is blocked: ${slice.note || slice.blockedBy}`,
      });
    }
    if (slice.status === 'Next' && GATE.test(slice.blockedBy)) {
      waiting.push({ source: slice.id, text: `${slice.id} waits on: ${slice.blockedBy}` });
    }
  }
  const done = phases.reduce((n, p) => n + p.done, 0);
  return {
    phases,
    milestones,
    done,
    total: rows.length,
    percent: Math.round((done / rows.length) * 100),
    needsLeo: [...blocked, ...waiting, ...needsLeo],
  };
}

const chipClass = (status) => status.toLowerCase().replace(' ', '-');
const anchor = (name) => 'p-' + (/^[\d.]+/.exec(name) || [name])[0].replace(/\W+/g, '-');

function formatBuiltAt(iso) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(iso || ''));
  return m ? `${m[1]} ${m[2]} UTC` : 'unknown time';
}

/** The page stylesheet. build.mjs hashes it for the CSP, so the page needs no 'unsafe-inline'. */
export const STYLE = `
:root{--bg:#f6f7f9;--surface:#fff;--text:#1a1d23;--muted:#5b6472;--line:#dde1e7;--accent:#2f5fd0;
--done:#17733f;--done-bg:#e3f4ea;--prog:#1f56b8;--prog-bg:#e2ebfb;--next:#8a5a00;--next-bg:#fbf0d9;
--blocked:#b42318;--blocked-bg:#fde7e5;--idle:#5b6472;--idle-bg:#eceff3;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#12151a;--surface:#1b1f26;--text:#e8ebf0;--muted:#9aa3b2;
--line:#2c323c;--accent:#7ea2ff;--done:#6fd49a;--done-bg:#173325;--prog:#8fb3ff;--prog-bg:#1a2a49;
--next:#f2c46b;--next-bg:#3a2d10;--blocked:#ff8f85;--blocked-bg:#46201d;--idle:#a3abb8;--idle-bg:#262b33;color-scheme:dark}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1200px;margin:0 auto;padding:16px}
header h1{font-size:1.5rem;margin:0 0 4px}
.sub,.meta{color:var(--muted);font-size:.875rem;margin:0}
.card,.panel{background:var(--surface);border:1px solid var(--line);border-radius:10px}
.panel{padding:16px;margin:16px 0}
.panel h2{font-size:1.05rem;margin:0 0 8px}
progress{width:100%;height:12px;border:0;border-radius:6px;background:var(--idle-bg);overflow:hidden;appearance:none}
progress::-webkit-progress-bar{background:var(--idle-bg);border-radius:6px}
progress::-webkit-progress-value{background:var(--done);border-radius:6px}
progress::-moz-progress-bar{background:var(--done);border-radius:6px}
.big{font-size:1.75rem;font-weight:700;margin:0}
.counts{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0;padding:0;list-style:none}
.needs ul{margin:0;padding-left:20px}
.needs li{margin:4px 0}
.needs{border-left:4px solid var(--next)}
.timeline{list-style:none;margin:0;padding:0;display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.timeline a{display:block;padding:10px;border:1px solid var(--line);border-radius:8px;color:inherit;text-decoration:none;background:var(--bg)}
.timeline a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.timeline b{display:block;font-size:.875rem}
.timeline small{color:var(--muted)}
.ms{display:inline-block;font-size:.75rem;font-weight:700;padding:0 6px;border-radius:4px;background:var(--accent);color:var(--surface);margin-left:4px}
details{margin:12px 0}
summary{cursor:pointer;font-weight:600;font-size:1.05rem;padding:8px 0}
summary small{color:var(--muted);font-weight:400}
.grid{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));list-style:none;margin:0;padding:0}
.card{padding:12px}
.card .top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.card h3{font-size:.95rem;margin:0}
.card p{margin:6px 0 0;font-size:.875rem;overflow-wrap:anywhere}
.card .by{color:var(--muted);font-size:.8rem}
.chip{display:inline-block;font-size:.75rem;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap}
.chip.done{color:var(--done);background:var(--done-bg)}
.chip.in-progress{color:var(--prog);background:var(--prog-bg)}
.chip.next{color:var(--next);background:var(--next-bg)}
.chip.blocked{color:var(--blocked);background:var(--blocked-bg)}
.chip.not-started{color:var(--idle);background:var(--idle-bg)}
footer{color:var(--muted);font-size:.8rem;padding:16px 0 32px}
.layout{display:grid;grid-template-columns:minmax(0,1fr);grid-template-areas:"aside" "main"}
.layout>main{grid-area:main;min-width:0}.layout>aside{grid-area:aside;min-width:0}
@media (min-width:1024px){.layout{grid-template-columns:minmax(0,1fr) 320px;grid-template-areas:"main aside";gap:16px;align-items:start}
.layout>aside{position:sticky;top:0}}
`;

const CHIP = { Done: '✓', 'In progress': '◐', Next: '→', Blocked: '■', [NOT_STARTED]: '○' };
const chip = (status) =>
  `<span class="chip ${chipClass(status)}">${CHIP[status]} ${escapeHtml(status)}</span>`;

/**
 * Renders the self-contained page. `builtAt` is an ISO time, `sha` the commit and `styleHash`
 * the CSP source for STYLE (for example "sha256-...").
 */
export function renderHtml(model, { builtAt, sha, styleHash }) {
  const shortSha = /^[0-9a-f]{7,40}$/i.test(String(sha || ''))
    ? String(sha).slice(0, 7)
    : 'unknown';
  const when = formatBuiltAt(builtAt);
  const all = model.phases.flatMap((p) => p.slices);
  const counts = [...STATUSES, NOT_STARTED]
    .map((s) => [s, all.filter((x) => x.status === s).length])
    .filter(([, n]) => n > 0)
    .map(([s, n]) => `<li>${chip(s)} ${n}</li>`)
    .join('');
  const msBadge = (m) =>
    m ? `<span class="ms" title="Milestone ${escapeHtml(m)}">${escapeHtml(m)}</span>` : '';

  const timeline = model.phases
    .map((p) => {
      const ms = p.slices
        .filter((s) => s.milestone)
        .map((s) => msBadge(s.milestone))
        .join('');
      return `<li><a href="#${anchor(p.name)}"><b>${escapeHtml(p.name)}${ms}</b><small>${p.done} of ${p.total} done</small><progress max="${p.total}" value="${p.done}">${p.done} of ${p.total}</progress></a></li>`;
    })
    .join('');

  const phases = model.phases
    .map((p) => {
      const cards = p.slices
        .map(
          (s) =>
            `<li class="card"><div class="top"><h3>${escapeHtml(s.id)} ${msBadge(s.milestone)}</h3>${chip(s.status)}</div>` +
            `<p>${escapeHtml(s.feature)}</p>` +
            (s.note ? `<p><em>${escapeHtml(s.note)}</em></p>` : '') +
            `<p class="by">Size ${escapeHtml(s.size || '-')} · Blocked by: ${escapeHtml(s.blockedBy || 'none')}</p></li>`,
        )
        .join('');
      const open = p.done < p.total ? ' open' : '';
      return `<details id="${anchor(p.name)}"${open}><summary>${escapeHtml(p.name)} <small>${p.done} of ${p.total} done</small></summary><ul class="grid">${cards}</ul></details>`;
    })
    .join('');

  const needs = model.needsLeo.length
    ? `<ul>${model.needsLeo.map((n) => `<li>${escapeHtml(n.text)}</li>`).join('')}</ul>`
    : '<p class="sub">Nothing waits on Leo.</p>';

  const milestones = model.milestones.length
    ? `<ul>${model.milestones
        .map(
          (m) =>
            `<li><b>${escapeHtml(m.id)}</b> after ${escapeHtml(m.after)}: ${escapeHtml(m.what)}</li>`,
        )
        .join('')}</ul>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src '${escapeHtml(styleHash)}'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex, nofollow">
<title>TDMS Roadmap</title>
<style>${STYLE}</style>
</head>
<body>
<div class="wrap">
<header>
<h1>TDMS roadmap</h1>
<p class="sub">Platform phases FS-01 to FS-41. Read-only, built from docs/PLAN.md and docs/PROJECT-STATE.md.</p>
<p class="meta">Last updated ${escapeHtml(when)} · commit ${escapeHtml(shortSha)}</p>
</header>
<div class="layout">
<aside>
<section class="panel needs" aria-labelledby="needs-h">
<h2 id="needs-h">Needs Leo</h2>
${needs}
</section>
<section class="panel" aria-labelledby="ms-h">
<h2 id="ms-h">Milestones</h2>
${milestones}
</section>
</aside>
<main>
<section class="panel" aria-labelledby="progress-h">
<h2 id="progress-h">Overall progress</h2>
<p class="big">${model.percent}%</p>
<p class="sub">${model.done} of ${model.total} slices done</p>
<progress max="${model.total}" value="${model.done}">${model.done} of ${model.total}</progress>
<ul class="counts">${counts}</ul>
</section>
<section class="panel" aria-labelledby="timeline-h">
<h2 id="timeline-h">Phase timeline</h2>
<ol class="timeline">${timeline}</ol>
</section>
${phases}
</main>
</div>
<footer>Status comes from the Slice status table in docs/PROJECT-STATE.md; a slice not in that table is shown as Not started. No personal data.</footer>
</div>
</body>
</html>
`;
}
