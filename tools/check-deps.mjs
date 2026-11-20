// Checks the new-stack dependencies against the list Leo approved (tools/approved-dependencies.json).
// Plain Node, no dependencies. Run with: node tools/check-deps.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
const EXACT = /^\d+\.\d+\.\d+$/;

/** Returns a list of problems (empty when everything is approved). */
export function findProblems({ approved, manifests, trackedFiles, hasLockfile }) {
  const problems = [];
  const allowed = approved.packages;
  for (const path of Object.keys(manifests)) {
    if (!(path in allowed)) problems.push(`${path}: package.json is not in the approved list`);
  }
  for (const [path, want] of Object.entries(allowed)) {
    const have = manifests[path];
    if (!have) {
      problems.push(`${path}: missing`);
      continue;
    }
    for (const section of SECTIONS) {
      const w = want[section] ?? {};
      const h = have[section] ?? {};
      for (const [name, version] of Object.entries(h)) {
        if (!(name in w)) problems.push(`${path}: ${section} "${name}" is not approved`);
        else if (w[name] !== version)
          problems.push(`${path}: ${name} is ${version}, approved ${w[name]}`);
        if (!EXACT.test(version))
          problems.push(`${path}: ${name} "${version}" is not an exact pin`);
      }
      for (const name of Object.keys(w)) {
        if (!(name in h)) problems.push(`${path}: approved ${section} "${name}" is missing`);
      }
    }
  }
  // npm "overrides" in the root package.json: each must be approved with the same exact pin.
  const wantOv = approved.overrides ?? {};
  const haveOv = manifests['package.json']?.overrides ?? {};
  for (const [name, version] of Object.entries(haveOv)) {
    if (typeof version !== 'string' || !EXACT.test(version))
      problems.push(`package.json: override "${name}" is not an exact pin`);
    else if (!(name in wantOv)) problems.push(`package.json: override "${name}" is not approved`);
    else if (wantOv[name].version !== version)
      problems.push(
        `package.json: override ${name} is ${version}, approved ${wantOv[name].version}`,
      );
  }
  for (const name of Object.keys(wantOv)) {
    if (!(name in haveOv)) problems.push(`package.json: approved override "${name}" is missing`);
  }
  if (!hasLockfile) problems.push('package-lock.json is missing');
  for (const f of trackedFiles) {
    if (/(^|\/)\.env(\.|$)/.test(f) && f !== '.env.example') {
      problems.push(`${f}: only the root .env.example may be committed`);
    }
  }
  return problems;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const approved = JSON.parse(
    readFileSync(join(root, 'tools', 'approved-dependencies.json'), 'utf8'),
  );
  const tracked = existsSync(join(root, '.git'))
    ? execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
    : [];
  const manifests = {};
  for (const path of Object.keys(approved.packages)) {
    const file = join(root, path);
    if (existsSync(file)) manifests[path] = JSON.parse(readFileSync(file, 'utf8'));
  }
  for (const f of tracked) {
    if (/(^|\/)package\.json$/.test(f) && !f.startsWith('archive/') && !(f in manifests)) {
      manifests[f] = JSON.parse(readFileSync(join(root, f), 'utf8'));
    }
  }
  const problems = findProblems({
    approved,
    manifests,
    trackedFiles: tracked,
    hasLockfile: existsSync(join(root, 'package-lock.json')),
  });
  if (problems.length) {
    console.error('Dependency check failed:\n- ' + problems.join('\n- '));
    process.exit(1);
  }
  console.log('Dependency check passed: every dependency is on the approved list, pinned exactly.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
