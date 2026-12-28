// `npm run ship-check`: checklist group A of docs/FS-40-CHECKLIST.md on one exact commit.
// Stops at the first failure, prints one PASS or FAIL line per step and the commit hash.
// Prints no environment value (output of a failed step is redacted and cut to its last lines).
// Uses no network of its own; `npm ci` and `npm audit` are the only steps that reach the registry.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { formatLine, runSteps } from './lib/ship-check-steps.mjs';

export function spawnStep(step) {
  const r = spawnSync(step.cmd, step.args, {
    encoding: 'utf8',
    env: process.env,
    // npm is npm.cmd on Windows; the arguments are constants from the step list.
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function gitOut(args) {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: r.status === 0, text: (r.stdout ?? '').trim() };
}

export function main({
  run = spawnStep,
  env = process.env,
  out = (s) => console.log(s),
  git = gitOut,
} = {}) {
  const head = git(['rev-parse', 'HEAD']);
  const commit = head.ok ? head.text : 'unknown';
  const dirty = git(['status', '--porcelain']);
  if (!dirty.ok || dirty.text) {
    out(
      `ship-check FAIL on commit ${commit}: the working tree is not clean (or git status failed)`,
    );
    return 1;
  }
  out(`ship-check on commit ${commit}`);
  const { ok, results } = runSteps({
    run,
    env,
    log: (r) => {
      out(formatLine(r));
      if (!r.ok && r.output) out(r.output);
    },
  });
  out(
    ok
      ? `ship-check PASS on commit ${commit}`
      : `ship-check FAIL on commit ${commit} at ${results.at(-1).id}`,
  );
  return ok ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
