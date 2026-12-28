import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STEPS, redact, runSteps, formatLine } from './lib/ship-check-steps.mjs';
import { main } from './ship-check.mjs';

const ENV = { TEST_DATABASE_URL: 'postgres://u:hunter2pass@h/db', PATH: '/bin' };
const okRun = () => ({ status: 0, output: '' });

test('the step list is checklist A-1 to A-8 and A-10 to A-13, in order', () => {
  assert.deepEqual(
    STEPS.map((s) => s.id),
    ['A-1', 'A-2', 'A-3', 'A-4', 'A-5', 'A-6', 'A-7', 'A-8', 'A-10', 'A-11', 'A-12', 'A-13'],
  );
  assert.deepEqual(
    STEPS.map((s) => [s.cmd, ...s.args].join(' ')),
    [
      'npm ci',
      'npm run lint',
      'npm run typecheck',
      'npm run build',
      'npm test',
      'npm run test:db',
      'npm audit --omit=dev',
      'node tools/audit-exceptions.mjs',
      'npm ls --all',
      'npm run check:deps',
      'npm run lint:layers',
      'docker compose config -q',
    ],
  );
});

test('every step id and command matches a row of the checklist', () => {
  const doc = readFileSync(new URL('../docs/FS-40-CHECKLIST.md', import.meta.url), 'utf8');
  for (const s of STEPS) assert.match(doc, new RegExp(`\\| ${s.id} \\|`), s.id);
});

test('all steps pass: every step runs once, in order', () => {
  const seen = [];
  const r = runSteps({ run: (s) => (seen.push(s.id), okRun()), env: ENV });
  assert.equal(r.ok, true);
  assert.deepEqual(
    seen,
    STEPS.map((s) => s.id),
  );
});

test('stops at the first failure and runs nothing after it', () => {
  const seen = [];
  const r = runSteps({
    run: (s) => (seen.push(s.id), s.id === 'A-3' ? { status: 2, output: 'boom' } : okRun()),
    env: ENV,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(seen, ['A-1', 'A-2', 'A-3']);
  assert.equal(r.results.at(-1).note, 'exit 2');
});

test('a missing command counts as a failure', () => {
  const r = runSteps({ run: () => ({ status: null, output: '' }), env: ENV });
  assert.equal(r.ok, false);
  assert.equal(r.results.length, 1);
});

test('A-6 fails without TEST_DATABASE_URL and never runs the command', () => {
  const seen = [];
  const r = runSteps({ run: (s) => (seen.push(s.id), okRun()), env: { PATH: '/bin' } });
  assert.equal(r.ok, false);
  assert.equal(r.results.at(-1).id, 'A-6');
  assert.match(r.results.at(-1).note, /TEST_DATABASE_URL is not set/);
  assert.ok(!seen.includes('A-6'));
});

test('one PASS or FAIL line per step', () => {
  const lines = [];
  runSteps({ run: okRun, env: ENV, log: (r) => lines.push(formatLine(r)) });
  assert.equal(lines.length, STEPS.length);
  assert.ok(lines.every((l) => /^PASS A-\d+ /.test(l)));
  assert.match(
    formatLine({ id: 'A-2', label: 'x', ok: false, note: 'exit 1' }),
    /^FAIL A-2 x \(exit 1\)$/,
  );
});

test('no secret value reaches the output of a failed step', () => {
  const leak = 'connect failed postgres://u:hunter2pass@h/db';
  const r = runSteps({ run: () => ({ status: 1, output: leak }), env: ENV });
  const printed = JSON.stringify(r.results);
  assert.ok(!printed.includes('hunter2pass'));
  assert.equal(redact(leak, ENV), 'connect failed [redacted]');
});

test('a password inside a URL is redacted raw and decoded, even when the variable name is not secret', () => {
  const env = {
    DATABASE_URL: 'postgresql://tdms:p%40ss%2Fword99@h/db',
    OTHER: 'redis://u:plainpw123@h',
    SESSION_SECRET: 'only-in-dot-env-value',
  };
  const text = 'a p%40ss%2Fword99 b p@ss/word99 c plainpw123 d only-in-dot-env-value e';
  const out = redact(text, env);
  for (const v of ['p%40ss%2Fword99', 'p@ss/word99', 'plainpw123', 'only-in-dot-env-value']) {
    assert.ok(!out.includes(v), v);
  }
});

test('a scheme://user:pass@ URL in the output is redacted even when no variable holds it', () => {
  const out = redact('failed mysql://root:topsecret1@db:3306/x', {});
  assert.ok(!out.includes('topsecret1'));
  assert.match(out, /mysql:\/\/root:\[redacted\]@db/);
});

test('the npm calls use a shell on Windows only, and the script reads .env', () => {
  const src = readFileSync(new URL('./ship-check.mjs', import.meta.url), 'utf8');
  assert.match(src, /shell: process\.platform === 'win32'/);
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.scripts['ship-check'], /--env-file-if-exists=\.env/);
});

const clean = (args) => ({ ok: true, text: args[0] === 'rev-parse' ? 'abc123' : '' });

test('main: all steps pass on a clean tree prints the commit line and returns 0', () => {
  const lines = [];
  const code = main({ run: okRun, env: ENV, out: (l) => lines.push(l), git: clean });
  assert.equal(code, 0);
  assert.equal(lines.at(-1), 'ship-check PASS on commit abc123');
});

test('main: a failing step returns 1 and prints no PASS line', () => {
  const lines = [];
  const code = main({
    run: (s) => (s.id === 'A-2' ? { status: 1, output: 'x' } : okRun()),
    env: ENV,
    out: (l) => lines.push(l),
    git: clean,
  });
  assert.equal(code, 1);
  assert.equal(lines.at(-1), 'ship-check FAIL on commit abc123 at A-2');
  assert.ok(!lines.some((l) => l.startsWith('ship-check PASS')));
});

test('main: a dirty working tree fails and runs no step', () => {
  const lines = [];
  const seen = [];
  const code = main({
    run: (s) => (seen.push(s.id), okRun()),
    env: ENV,
    out: (l) => lines.push(l),
    git: (a) => ({ ok: true, text: a[0] === 'rev-parse' ? 'abc123' : ' M file' }),
  });
  assert.equal(code, 1);
  assert.equal(seen.length, 0);
  assert.ok(!lines.some((l) => l.includes('PASS')));
});
