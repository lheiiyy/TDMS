// TDMS-ROADMAP-PAGE: unit tests for core.mjs (node:test). Run: node --test tools/roadmap-page/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  STATUSES,
  STYLE,
  escapeHtml,
  plainText,
  parseStatusTable,
  parseOpenItems,
  parseMilestones,
  buildModel,
  renderHtml,
} from './core.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');
const PLAN = read('../../docs/PLAN.md');
const STATE = read('../../docs/PROJECT-STATE.md');
const EXCERPT = read('fixtures/state-excerpt.md');
const KNOWN = ['FS-01', 'FS-14', 'FS-16', 'FS-17', 'FS-30'];
const OPTS = {
  builtAt: '2026-11-21T10:00:00.000Z',
  sha: 'abcdef1234567890',
  styleHash: 'sha256-x',
};

const table = (rows) =>
  ['## Slice status', '', '| ID | Status | Note |', '| --- | --- | --- |', ...rows, ''].join('\n');

test('STATUSES: the four table words in order', () => {
  assert.deepEqual(STATUSES, ['Done', 'In progress', 'Next', 'Blocked']);
});

test('parseStatusTable: reads only the Slice status table', () => {
  const s = parseStatusTable(EXCERPT, KNOWN);
  assert.deepEqual([...s.keys()], ['FS-01', 'FS-14', 'FS-16', 'FS-17']);
  assert.deepEqual(s.get('FS-14'), { status: 'In progress', note: 'PR 2 of 4 merged' });
  assert.equal(s.has('FS-30'), false);
});

test('parseStatusTable: a missing table fails the build', () => {
  assert.throws(() => parseStatusTable('# Project State\n\nprose only\n', KNOWN), /Slice status/);
});

test('parseStatusTable: an unknown status word fails', () => {
  assert.throws(() => parseStatusTable(table(['| FS-01 | Merged | x |']), KNOWN), /FS-01.*Merged/);
});

test('parseStatusTable: an FS id that is not in PLAN fails', () => {
  assert.throws(() => parseStatusTable(table(['| FS-99 | Done | x |']), KNOWN), /FS-99/);
});

test('parseStatusTable: a duplicate row fails', () => {
  assert.throws(
    () => parseStatusTable(table(['| FS-01 | Done | a |', '| FS-01 | Next | b |']), KNOWN),
    /duplicate.*FS-01/i,
  );
});

test('parseStatusTable: a row that is not an FS id fails', () => {
  assert.throws(() => parseStatusTable(table(['| TDMS-1 | Done | x |']), KNOWN), /TDMS-1/);
});

test('parseOpenItems: numbered §15 items, struck-through ones skipped, markdown stripped', () => {
  const items = parseOpenItems(PLAN);
  assert.ok(items.length >= 5);
  assert.ok(items.every((t) => !t.includes('~~') && !t.includes('**') && !t.includes('`')));
  assert.ok(!items.some((t) => t.startsWith('Hosting choice')));
  assert.ok(items.some((t) => t.startsWith('Email provider')));
});

test('parseOpenItems: stops at the next heading', () => {
  const md =
    '## 15. Open items for Leo\n\n1. A\n2. ~~B~~ Done.\n3. C `x`\n\n## 16. Next\n\n1. Not this\n';
  assert.deepEqual(parseOpenItems(md), ['A', 'C x']);
});

test('parseOpenItems: a missing section gives an empty list', () => {
  assert.deepEqual(parseOpenItems('# nothing'), []);
});

test('parseMilestones: M1 to M3 from PLAN §12', () => {
  const ms = parseMilestones(PLAN);
  assert.deepEqual(
    ms.filter((m) => m.after.startsWith('FS-')).map((m) => [m.id, m.after]),
    [
      ['M1', 'FS-16'],
      ['M2', 'FS-30'],
      ['M3', 'FS-40'],
    ],
  );
});

test('buildModel: the real docs give 41 slices in 7 phases, all with a known status', () => {
  const m = buildModel({ plan: PLAN, state: STATE });
  assert.equal(m.total, 41);
  assert.equal(m.phases.length, 7);
  const all = m.phases.flatMap((p) => p.slices);
  assert.equal(all.length, 41);
  assert.ok(all.every((s) => [...STATUSES, 'Not started'].includes(s.status)));
  assert.equal(m.done, all.filter((s) => s.status === 'Done').length);
  assert.equal(m.percent, Math.round((m.done / 41) * 100));
});

test('buildModel: missing rows are Not started; progress and milestones', () => {
  const plan =
    '### 11.1 A\n\n| ID | Feature | AC | Blocked by | Size | Workflow |\n| --- | --- | --- | --- | --- | --- |\n' +
    '| FS-01 | One | ac | none | S | w |\n| FS-02 | Two | ac | none | S | w |\n' +
    "### 11.2 B\n\n| FS-03 | Three | ac | FS-02, G-06 | M | w |\n| FS-04 | Four | ac | Leo's security OK | M | w |\n\n" +
    '## 12. Milestones\n\n| M | After | What works |\n| --- | --- | --- |\n| M1 | FS-02 | demo |\n';
  const state = table([
    '| FS-01 | Done | PR #1 |',
    '| FS-02 | Blocked | waits on CD-01 |',
    '| FS-03 | Next | |',
    '| FS-04 | Next | |',
  ]);
  const m = buildModel({ plan, state });
  assert.equal(m.total, 4);
  assert.equal(m.done, 1);
  assert.equal(m.percent, 25);
  assert.deepEqual(
    m.phases.map((p) => [p.name, p.done, p.total]),
    [
      ['11.1 A', 1, 2],
      ['11.2 B', 0, 2],
    ],
  );
  assert.equal(m.phases[0].slices[1].milestone, 'M1');
  assert.deepEqual(
    m.needsLeo.map((n) => n.text),
    [
      'FS-02 is blocked: waits on CD-01',
      'FS-03 waits on: FS-02, G-06',
      "FS-04 waits on: Leo's security OK",
    ],
  );
});

test('buildModel: a Next row blocked only by other slices is not a Leo item', () => {
  const plan =
    '### 11.1 A\n\n| FS-01 | One | ac | none | S | w |\n| FS-02 | Two | ac | FS-01 | S | w |\n';
  const m = buildModel({ plan, state: table(['| FS-02 | Next | |']) });
  assert.deepEqual(m.needsLeo, []);
  assert.equal(m.phases[0].slices[0].status, 'Not started');
});

test('buildModel: a PLAN with no FS rows fails instead of showing 0%', () => {
  assert.throws(() => buildModel({ plan: '# empty', state: table([]) }), /no FS rows/);
});

test('escapeHtml and plainText', () => {
  assert.equal(
    escapeHtml(`<a href="x">'&'</a>`),
    '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
  );
  assert.equal(plainText('**Bold** `code` ~~old~~ [link](x.md)'), 'Bold code old link');
});

test('renderHtml: escapes doc text, shows progress, SHA and time', () => {
  const plan =
    '### 11.1 A\n\n| FS-01 | <script>alert(1)</script> | ac | none | S | w |\n| FS-02 | Two | ac | none | S | w |\n';
  const m = buildModel({ plan, state: table(['| FS-01 | Done | <img src=x> |']) });
  const html = renderHtml(m, OPTS);
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('1 of 2'));
  assert.ok(html.includes('50%'));
  assert.ok(html.includes('abcdef1'));
  assert.ok(!html.includes('abcdef1234567890'));
  assert.ok(html.includes('2026-11-21 10:00 UTC'));
  assert.match(html, /^<!doctype html>/);
});

test('renderHtml: CSP allows no script, no network and only the hashed style', () => {
  const m = buildModel({ plan: PLAN, state: STATE });
  const html = renderHtml(m, OPTS);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /style-src 'sha256-x'/);
  assert.doesNotMatch(csp, /script-src|unsafe/);
  assert.ok(html.includes(`<style>${STYLE}</style>`));
  assert.ok(!/<script|https?:\/\//i.test(html.replace(/<meta[^>]*>/g, '')));
});

test('renderHtml: an invalid SHA shows unknown', () => {
  const m = buildModel({ plan: PLAN, state: STATE });
  assert.ok(renderHtml(m, { ...OPTS, sha: 'not a sha' }).includes('commit unknown'));
});

test('renderHtml: every status chip carries its word, not only a colour', () => {
  const m = buildModel({ plan: PLAN, state: STATE });
  const html = renderHtml(m, OPTS);
  for (const s of m.phases.flatMap((p) => p.slices)) {
    assert.ok(html.includes(`<span class="chip ${s.status.toLowerCase().replace(' ', '-')}">`));
  }
});

test('guard: the page holds no email address or long ID string', () => {
  const html = renderHtml(buildModel({ plan: PLAN, state: STATE }), OPTS);
  assert.doesNotMatch(html, /[\w.+-]+@[\w-]+\.[\w.]+/);
  assert.doesNotMatch(html, /[A-Za-z0-9_-]{40,}/);
});

test('guard: core.mjs does no I/O and reads no clock or environment', () => {
  const src = read('core.mjs');
  for (const bad of ['node:fs', 'node:child_process', 'fetch(', 'Date', 'process.', 'readFile']) {
    assert.ok(!src.includes(bad), `core.mjs must not use ${bad}`);
  }
});
