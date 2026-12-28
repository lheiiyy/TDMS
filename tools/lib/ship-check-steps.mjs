// The ship check: checklist group A of docs/FS-40-CHECKLIST.md (A-1 to A-8 and A-10 to A-13),
// in order. Pure data and pure helpers; tools/ship-check.mjs runs them.
// A-9 is the ship check itself. A-14 to A-16 are read from git and CI, not run here.
// A-8 runs `node tools/audit-exceptions.mjs` only: plain `npm audit` exits 1 while any moderate
// advisory exists, and the FS-40 rule fails on high or critical only (checklist A-8).

export const STEPS = Object.freeze([
  { id: 'A-1', label: 'npm ci', cmd: 'npm', args: ['ci'] },
  { id: 'A-2', label: 'npm run lint', cmd: 'npm', args: ['run', 'lint'] },
  { id: 'A-3', label: 'npm run typecheck', cmd: 'npm', args: ['run', 'typecheck'] },
  { id: 'A-4', label: 'npm run build', cmd: 'npm', args: ['run', 'build'] },
  { id: 'A-5', label: 'npm test', cmd: 'npm', args: ['test'] },
  {
    id: 'A-6',
    label: 'npm run test:db',
    cmd: 'npm',
    args: ['run', 'test:db'],
    needsEnv: 'TEST_DATABASE_URL',
  },
  { id: 'A-7', label: 'npm audit --omit=dev', cmd: 'npm', args: ['audit', '--omit=dev'] },
  {
    id: 'A-8',
    label: 'node tools/audit-exceptions.mjs',
    cmd: 'node',
    args: ['tools/audit-exceptions.mjs'],
  },
  { id: 'A-10', label: 'npm ls --all', cmd: 'npm', args: ['ls', '--all'] },
  { id: 'A-11', label: 'npm run check:deps', cmd: 'npm', args: ['run', 'check:deps'] },
  { id: 'A-12', label: 'npm run lint:layers', cmd: 'npm', args: ['run', 'lint:layers'] },
  {
    id: 'A-13',
    label: 'docker compose config -q',
    cmd: 'docker',
    args: ['compose', 'config', '-q'],
  },
]);

const SECRET_NAME = /(SECRET|TOKEN|PASSWORD|PASSWD|KEY|URL|DSN|CREDENTIAL|AUTH)/i;
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:)([^\s@/]+)(@)/gi;

function decoded(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Every string that must never be printed: the full value of each variable whose name looks
// secret, and the password of any URL found in any variable value (raw and percent-decoded).
export function secretsOf(env) {
  const found = new Set();
  for (const [name, value] of Object.entries(env ?? {})) {
    if (typeof value !== 'string') continue;
    if (SECRET_NAME.test(name) && value.length >= 4) found.add(value);
    for (const m of value.matchAll(URL_CREDENTIALS)) {
      for (const pw of [m[2], decoded(m[2])]) if (pw.length >= 4) found.add(pw);
    }
  }
  return [...found].sort((x, y) => y.length - x.length);
}

// Replaces every known secret wherever it appears, and the password of any scheme://user:pass@
// URL in the text, even one that is in no variable.
export function redact(text, env) {
  let out = String(text ?? '');
  for (const secret of secretsOf(env)) out = out.split(secret).join('[redacted]');
  return out.replace(URL_CREDENTIALS, '$1[redacted]$3');
}

export function tail(text, lines = 15) {
  return String(text ?? '')
    .trimEnd()
    .split('\n')
    .slice(-lines)
    .join('\n');
}

export function formatLine(result) {
  const status = result.ok ? 'PASS' : 'FAIL';
  return `${status} ${result.id} ${result.label}${result.note ? ` (${result.note})` : ''}`;
}

// run(step) -> { status: number | null, output: string }. Stops at the first failure.
export function runSteps({ steps = STEPS, run, env = {}, log = () => {} }) {
  const results = [];
  for (const step of steps) {
    let result;
    if (step.needsEnv && !env[step.needsEnv]) {
      result = {
        id: step.id,
        label: step.label,
        ok: false,
        note: `${step.needsEnv} is not set`,
        output: '',
      };
    } else {
      const r = run(step);
      const ok = r.status === 0;
      result = {
        id: step.id,
        label: step.label,
        ok,
        note: ok ? '' : r.status === null ? 'command not found or killed' : `exit ${r.status}`,
        output: ok ? '' : redact(tail(r.output), env),
      };
    }
    results.push(result);
    log(result);
    if (!result.ok) break;
  }
  return { ok: results.length === steps.length && results.every((r) => r.ok), results };
}
