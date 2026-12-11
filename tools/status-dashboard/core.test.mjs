// TDMS-STATUS-DASH: unit tests for core.js (node:test). Run: node --test tools/status-dashboard/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');
const core = createRequire(import.meta.url)('./core.js');
const {
  parsePlan,
  parseStatusTable,
  parseMilestones,
  milestoneState,
  loopWork,
  turnOf,
  needsYou,
  parseLoopHeader,
  riskOf,
  stale,
  planProgress,
} = core;
const MIN = 60000;

test('parsePlan: all 41 FS rows from the current docs/PLAN.md', () => {
  const rows = parsePlan(read('../../docs/PLAN.md'));
  assert.equal(rows.length, 41);
  assert.deepEqual(
    rows.map((r) => r.id),
    Array.from({ length: 41 }, (_, i) => `FS-${String(i + 1).padStart(2, '0')}`),
  );
  const fs08 = rows.find((r) => r.id === 'FS-08');
  assert.equal(fs08.size, 'L (split when planned)', 'a size that is not S, M or L is kept');
  assert.equal(rows.find((r) => r.id === 'FS-41').blockedBy, 'FS-40');
});

test('parsePlan: excerpt fields and phase heading', () => {
  const rows = parsePlan(read('fixtures/plan-excerpt.md'));
  assert.equal(rows.length, 7);
  assert.equal(rows[0].id, 'FS-01');
  assert.equal(rows[0].feature, 'Archive Apps Script: tag and move');
  assert.equal(rows[0].blockedBy, 'none');
  assert.equal(rows[0].size, 'M');
  assert.match(rows[0].phase, /^11\.1 /);
  assert.match(rows[5].phase, /^11\.2 /);
});

test('parsePlan: FS-00 and FS-00b are ignored; a changed shape gives no rows', () => {
  const md =
    '### 11.1 X\n| ID | Feature | A | Blocked by | Size | W |\n| --- | --- | --- | --- | --- | --- |\n| FS-00 | a | b | none | S | w |\n| FS-00b | a | b | none | S | w |\n| FS-01 | a | b | none | S | w |\n';
  assert.deepEqual(
    parsePlan(md).map((r) => r.id),
    ['FS-01'],
  );
  assert.deepEqual(parsePlan(read('fixtures/plan-changed-shape.md')), []);
  assert.deepEqual(parsePlan(''), []);
});

test('turnOf: every label', () => {
  const t = (...labels) => turnOf({ labels: labels.map((name) => ({ name })) });
  assert.equal(t('to-code'), 'Lead');
  assert.equal(t('to-review'), 'Lead');
  assert.equal(t('awaiting-approval'), 'Owner');
  assert.equal(t('code-working'), 'Code');
  assert.equal(t('reviewed'), 'Code');
  assert.equal(t('reviewed', 'needs-leo'), 'Owner');
  assert.equal(t('needs-leo'), 'Owner');
  assert.equal(t('done'), 'none');
  assert.equal(t(), 'none');
  assert.equal(turnOf({ labels: ['to-code'] }), 'Lead', 'plain string labels work');
});

test('parseLoopHeader: plan, result, verdict, question, and no header', () => {
  const lines = read('fixtures/loop-headers.txt').trim().split('\n');
  assert.deepEqual(parseLoopHeader(lines[0]), {
    from: 'lead',
    type: 'plan',
    pr: null,
    head: null,
    verdict: null,
  });
  const r = parseLoopHeader(lines[1]);
  assert.equal(r.from, 'code');
  assert.equal(r.type, 'result');
  assert.equal(r.pr, 48);
  assert.equal(r.head, '0123abcd0123abcd0123abcd0123abcd0123abcd');
  const v = parseLoopHeader(lines[2]);
  assert.equal(v.verdict, 'approved');
  assert.equal(v.pr, 48);
  assert.equal(parseLoopHeader(lines[3]).type, 'question');
  assert.equal(parseLoopHeader('hello'), null);
  assert.equal(parseLoopHeader(null), null);
  assert.equal(
    parseLoopHeader('x\n<!-- loop:v1 from=lead type=plan -->'),
    null,
    'header must be the first line',
  );
});

test('riskOf: latest Lead plan comment decides', () => {
  const plan = read('fixtures/plan-comment.md');
  assert.equal(riskOf([{ body: plan }]), 'normal');
  assert.equal(riskOf([{ body: plan.replace('Risk: normal', 'Risk: high') }]), 'high');
  assert.equal(riskOf([{ body: plan.replace('Risk: normal', 'Risk: low') }]), 'low');
  const older = plan.replace('Risk: normal', 'Risk: high');
  assert.equal(riskOf([{ body: older }, { body: plan }]), 'normal', 'the later plan wins');
  const notLead = plan.replace('from=lead', 'from=code').replace('Risk: normal', 'Risk: high');
  assert.equal(
    riskOf([{ body: plan }, { body: notLead }]),
    'normal',
    'only Lead plan comments count',
  );
  assert.equal(riskOf([]), 'high', 'no plan: treat as high (owner taps Merge)');
});

test('stale: code-working older than 90 minutes', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  const issue = (min, labels = ['code-working']) => ({ labels, codeWorkingSince: now - min * MIN });
  assert.equal(stale(issue(89), now), false);
  assert.equal(stale(issue(90), now), false);
  assert.equal(stale(issue(91), now), true);
  assert.equal(stale(issue(500, ['to-review']), now), false, 'only code-working can be stale');
  assert.equal(stale({ labels: ['code-working'] }, now), false, 'unknown time is not stale');
});

const rowsFor = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: `FS-${String(i + 1).padStart(2, '0')}`,
    blockedBy: i % 2 ? 'none' : `decision ${i + 1}`,
  }));
const hdr = (o) => `<!-- loop:v1 ${o} -->\nbody`;
const planC = (risk) => ({
  body: `<!-- loop:v1 from=lead type=plan phase=1 turn=2 -->\nRisk: ${risk}\n`,
});
const resultC = (pr) => ({ body: hdr(`from=code type=result phase=2 pr=${pr} head=abc turn=3`) });
const lbl = (...n) => n.map((name) => ({ name }));

test('needsYou: order follows spec section 6 (rules 1 to 7)', () => {
  const now = Date.parse('2026-11-12T12:00:00Z');
  const state = {
    now,
    issues: [
      { number: 10, title: 'a', labels: lbl('awaiting-approval') },
      { number: 11, title: 'b', labels: lbl('reviewed', 'needs-leo') },
      { number: 12, title: 'c', labels: lbl('reviewed', 'needs-leo') },
      { number: 13, title: 'd', labels: lbl('needs-leo') },
      { number: 14, title: 'e', labels: lbl('code-working'), codeWorkingSince: now - 120 * MIN },
      { number: 15, title: 'f', labels: lbl('done') },
    ],
    prs: [
      { number: 21, title: 'x' },
      { number: 22, title: 'y' },
      { number: 23, title: 'orphan' },
    ],
    comments: {
      11: [planC('high'), resultC(21)],
      12: [planC('normal'), resultC(22)],
      13: [
        {
          body: hdr('from=code type=question phase=2 turn=5').replace(
            'body',
            'Which database?\nmore',
          ),
        },
      ],
    },
    plan: rowsFor(8),
    done: ['FS-01'],
  };
  const out = needsYou(state);
  assert.deepEqual(
    out.map((i) => i.rule),
    [1, 2, 3, 4, 5, 6, 7, 7, 7],
  );
  assert.match(out[0].text, /APPROVED/);
  assert.match(out[0].text, /#10/);
  assert.deepEqual(out[0].link, { type: 'issue', number: 10 });
  assert.match(out[1].text, /Tap Merge on PR #21/);
  assert.match(out[1].text, /CONTINUE: merged/);
  assert.match(out[1].text, /#11/);
  assert.deepEqual(out[1].link, { type: 'pr', number: 21 });
  assert.match(out[2].text, /OK i-merge #22/);
  assert.match(out[3].text, /CONTINUE:/);
  assert.match(out[3].text, /Which database\?/);
  assert.match(out[4].text, /Review PR #23/);
  assert.deepEqual(out[4].link, { type: 'pr', number: 23 });
  assert.match(out[5].text, /120 minutes/);
  assert.match(out[5].text, /Code task/);
  assert.equal(out.filter((i) => i.rule === 7).length, 3, 'only the next three blocked rows');
  assert.match(out[6].text, /Decision needed: decision 3/);
});

test('needsYou: rule 7 skips done rows and rows blocked by none; PRs linked to a loop issue are not orphans', () => {
  const state = {
    now: 0,
    issues: [{ number: 5, title: 't', labels: lbl('to-review') }],
    prs: [{ number: 9, title: 'p' }],
    comments: { 5: [resultC(9)] },
    plan: [
      { id: 'FS-01', blockedBy: 'decision A' },
      { id: 'FS-02', blockedBy: 'none' },
      { id: 'FS-03', blockedBy: 'none (hosting decided)' },
      { id: 'FS-04', blockedBy: 'decision B' },
    ],
    done: ['FS-01'],
  };
  const out = needsYou(state);
  assert.deepEqual(
    out.map((i) => i.rule),
    [7],
  );
  assert.match(out[0].text, /decision B/);
  assert.deepEqual(needsYou({ now: 0, issues: [], prs: [], comments: {}, plan: [], done: [] }), []);
});

const PLAN_IDS = parsePlan(read('../../docs/PLAN.md')).map((r) => r.id);
const stateExcerpt = read('fixtures/project-state-excerpt.md');

test('parseStatusTable: real excerpt gives 16 Done and FS-17 Blocked, the Note is kept', () => {
  const t = parseStatusTable(stateExcerpt, PLAN_IDS);
  assert.equal(t.size, 17);
  const done = [...t.values()].filter((r) => r.status === 'Done');
  assert.equal(done.length, 16);
  assert.equal(t.get('FS-17').status, 'Blocked');
  assert.match(t.get('FS-17').note, /Email provider/);
  assert.match(t.get('FS-16').note, /M1 reached/);
  assert.equal(t.has('FS-18'), false, 'a slice that is not listed is Not started');
});

const tableOf = (...rows) =>
  `## Slice status\n\n| ID | Status | Note |\n| --- | --- | --- |\n${rows.join('\n')}\n`;

test('parseStatusTable: errors for an unknown word, an unknown id, a duplicate and a missing table', () => {
  assert.throws(
    () => parseStatusTable(tableOf('| FS-01 | Finished | x |'), PLAN_IDS),
    /FS-01 has "Finished"/,
  );
  assert.throws(
    () => parseStatusTable(tableOf('| FS-99 | Done | x |'), PLAN_IDS),
    /"FS-99" is not an FS id/,
  );
  assert.throws(
    () => parseStatusTable(tableOf('| FS-01 | Done | a |', '| FS-01 | Next | b |'), PLAN_IDS),
    /duplicate row for FS-01/,
  );
  assert.throws(() => parseStatusTable('# no table here\n', PLAN_IDS), /no "## Slice status"/);
  assert.throws(() => parseStatusTable('', PLAN_IDS), /no "## Slice status"/);
});

test('parseStatusTable: all four status words are accepted, the case must match', () => {
  const t = parseStatusTable(
    tableOf(
      '| FS-01 | Done | a |',
      '| FS-02 | In progress | b |',
      '| FS-03 | Next | c |',
      '| FS-04 | Blocked | d |',
    ),
    PLAN_IDS,
  );
  assert.deepEqual(
    [...t.values()].map((r) => r.status),
    ['Done', 'In progress', 'Next', 'Blocked'],
  );
  assert.throws(() => parseStatusTable(tableOf('| FS-01 | done | a |'), PLAN_IDS), /"done"/);
});

test('parseMilestones: M1 to M3 and REL-1 from PLAN section 12 (fixture and the real PLAN.md)', () => {
  for (const md of [read('fixtures/plan-milestones.md'), read('../../docs/PLAN.md')]) {
    const ms = parseMilestones(md);
    assert.deepEqual(
      ms.map((m) => [m.id, m.after]),
      [
        ['M1', 'FS-16'],
        ['M2', 'FS-30'],
        ['M3', 'FS-40'],
        ['REL-1', 'PH-9'],
      ],
    );
  }
  assert.deepEqual(parseMilestones('no milestones'), []);
});

test('parity: the dashboard parsers return the same result as tools/roadmap-page', async () => {
  const road = await import('../roadmap-page/core.mjs');
  const plan = read('../../docs/PLAN.md');
  assert.deepEqual(
    [...parseStatusTable(stateExcerpt, PLAN_IDS)],
    [...road.parseStatusTable(stateExcerpt, PLAN_IDS)],
  );
  assert.deepEqual(parseMilestones(plan), road.parseMilestones(plan));
  for (const bad of [
    tableOf('| FS-01 | Finished | x |'),
    tableOf('| FS-99 | Done | x |'),
    tableOf('| FS-01 | Done | a |', '| FS-01 | Done | a |'),
    'nothing',
  ]) {
    let mine;
    let theirs;
    try {
      parseStatusTable(bad, PLAN_IDS);
    } catch (e) {
      mine = e.message;
    }
    try {
      road.parseStatusTable(bad, PLAN_IDS);
    } catch (e) {
      theirs = e.message;
    }
    assert.ok(mine, 'the dashboard parser throws');
    assert.equal(mine, theirs);
  }
});

const progressOf = (titles = []) =>
  planProgress(
    parsePlan(read('../../docs/PLAN.md')),
    parseStatusTable(stateExcerpt, PLAN_IDS),
    titles,
  );

test('planProgress: the table is the only source of Done and Blocked (16 of 41, FS-17 Blocked)', () => {
  const p = progressOf();
  assert.equal(p.total, 41);
  assert.equal(p.done, 16);
  assert.equal(p.blocked, 1);
  assert.equal(p.inProgress, 0);
  assert.equal(p.notStarted, 24);
  assert.equal(p.rows.find((r) => r.id === 'FS-17').status, 'Blocked');
  assert.equal(p.rows.find((r) => r.id === 'FS-18').status, 'Not started');
  assert.match(p.rows.find((r) => r.id === 'FS-16').note, /M1 reached/);
  assert.equal(p.next.id, 'FS-18', 'the first slice that is neither Done nor Blocked');
  assert.equal(p.phases[0].done, 5);
});

test('planProgress: an open title naming an FS id marks Not started or Next as In progress, never Done or Blocked', () => {
  const p = progressOf(['Autopilot: FS-18 audit', 'FS-17: email', 'FS-01 again', 'FS-19x thing']);
  assert.equal(p.rows.find((r) => r.id === 'FS-18').status, 'In progress');
  assert.equal(p.rows.find((r) => r.id === 'FS-17').status, 'Blocked');
  assert.equal(p.rows.find((r) => r.id === 'FS-01').status, 'Done');
  assert.equal(p.rows.find((r) => r.id === 'FS-19').status, 'Not started');
  assert.equal(p.inProgress, 1);
  assert.equal(p.done, 16);
  const nextRow = planProgress(
    [{ id: 'FS-02', feature: 'f', blockedBy: 'none', size: 'S', phase: 'P' }],
    new Map([['FS-02', { status: 'Next', note: '' }]]),
    ['FS-02 build'],
  );
  assert.equal(nextRow.rows[0].status, 'In progress');
});

test('milestoneState: M1 reached from the table, the others not, REL-1 not tracked', () => {
  const ms = milestoneState(parseMilestones(read('fixtures/plan-milestones.md')), progressOf());
  assert.deepEqual(
    ms.map((m) => [m.id, m.state]),
    [
      ['M1', 'reached'],
      ['M2', 'pending'],
      ['M3', 'pending'],
      ['REL-1', 'not tracked'],
    ],
  );
});

test('loopWork: open Autopilot issues including slices that are not FS rows', () => {
  const issues = [
    { number: 150, title: 'Autopilot: FS-04-BP2', labels: [{ name: 'awaiting-approval' }] },
    { number: 148, title: 'Autopilot: TDMS-STATUS-LIVE', labels: [{ name: 'code-working' }] },
    { number: 12, title: 'Some other issue', labels: [] },
    {
      number: 9,
      title: 'Autopilot: FS-04-BOOT',
      labels: [{ name: 'to-review' }],
      pull_request: {},
    },
  ];
  const w = loopWork(issues);
  assert.deepEqual(
    w.map((x) => [x.number, x.name, x.turn]),
    [
      [148, 'TDMS-STATUS-LIVE', 'Code'],
      [150, 'FS-04-BP2', 'Owner'],
    ],
  );
  assert.deepEqual(loopWork([]), []);
});

test('guard: the title-based fsDone count is gone from the dashboard files', () => {
  for (const f of ['core.js', 'app.js', 'README.md']) {
    assert.equal(/fsDone/.test(read(f)), false, `${f} still mentions fsDone`);
  }
});

test('hosting: the README build command publishes exactly index.html, app.js and core.js', () => {
  const m = /```\n(mkdir -p dist\/status && cp [^\n]+)\n```/.exec(read('README.md'));
  assert.ok(m, 'the README holds the Render build command');
  const tmp = mkdtempSync(join(tmpdir(), 'status-build-'));
  try {
    mkdirSync(join(tmp, 'tools'), { recursive: true });
    cpSync(here, join(tmp, 'tools', 'status-dashboard'), { recursive: true });
    execSync(m[1], { cwd: tmp, shell: '/bin/sh' });
    assert.deepEqual(readdirSync(join(tmp, 'dist', 'status')).sort(), [
      'app.js',
      'core.js',
      'index.html',
    ]);
    assert.equal(existsSync(join(tmp, 'dist', 'status', 'fixtures')), false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('guard: core.js has no fetch, Date, localStorage or document', () => {
  const src = read('core.js');
  for (const word of ['fetch', 'Date', 'localStorage', 'document', 'XMLHttpRequest']) {
    assert.equal(new RegExp(`\\b${word}\\b`).test(src), false, `core.js must not use ${word}`);
  }
});

test('guard: app.js renders data with textContent only (no innerHTML, outerHTML, insertAdjacentHTML, document.write)', () => {
  const src = read('app.js');
  for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(']) {
    assert.equal(src.includes(bad), false, `app.js must not use ${bad}`);
  }
  assert.ok(src.includes('textContent'));
});

test('guard: no token, repository name or ID in the dashboard code', () => {
  for (const f of ['core.js', 'app.js', 'index.html', 'README.md']) {
    const src = read(f);
    assert.equal(/ghp_|github_pat_|gho_|ghs_/.test(src), false, `${f} has a token-like string`);
    assert.equal(/lheiiyy/i.test(src), false, `${f} names the repository owner`);
  }
});

test('guard: index.html CSP limits connect-src to api.github.com and fetch lives only in app.js', () => {
  const html = read('index.html');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /connect-src https:\/\/api\.github\.com(?=[;"])/);
  assert.equal(/connect-src[^;"]*(\*|http:)/.test(html), false);
  assert.equal(/\bfetch\b/.test(html), false);
  assert.equal(/\binnerHTML\b/.test(html), false);
});

test('rule 7: a real decision is listed in Needs you now', () => {
  const state = {
    now: 0,
    issues: [],
    prs: [],
    comments: {},
    plan: [{ id: 'FS-09', blockedBy: 'schema OK' }],
    done: [],
  };
  const out = needsYou(state);
  assert.equal(out.length, 1);
  assert.match(out[0].text, /Decision needed: schema OK \(FS-09\)/);
});

test('rule 7: FS-only blockers are left out and shown as Waits for', () => {
  const state = {
    now: 0,
    issues: [],
    prs: [],
    comments: {},
    plan: [
      { id: 'FS-07', blockedBy: 'FS-06' },
      { id: 'FS-08', blockedBy: 'FS-06, FS-07' },
    ],
    done: [],
  };
  assert.equal(needsYou(state).length, 0);
  assert.equal(core.waitsFor('FS-06'), 'FS-06');
  assert.equal(core.waitsFor('FS-06, FS-07'), 'FS-06, FS-07');
  assert.equal(core.waitsFor('schema OK'), null);
});
