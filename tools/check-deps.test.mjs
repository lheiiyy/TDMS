import test from 'node:test';
import assert from 'node:assert/strict';
import { findProblems } from './check-deps.mjs';

const approved = {
  packages: { 'a/package.json': { dependencies: { x: '1.0.0' }, devDependencies: { y: '2.0.0' } } },
};
const ok = () => ({
  approved,
  manifests: {
    'a/package.json': { dependencies: { x: '1.0.0' }, devDependencies: { y: '2.0.0' } },
  },
  trackedFiles: ['.env.example', 'a/package.json'],
  hasLockfile: true,
});

test('an approved, exactly pinned tree has no problems', () => {
  assert.deepEqual(findProblems(ok()), []);
});

test('an unapproved dependency is reported', () => {
  const c = ok();
  c.manifests['a/package.json'].dependencies.z = '3.0.0';
  assert.match(findProblems(c).join('\n'), /"z" is not approved/);
});

test('a range or a different version is reported', () => {
  const c = ok();
  c.manifests['a/package.json'].dependencies.x = '^1.0.0';
  const text = findProblems(c).join('\n');
  assert.match(text, /not an exact pin/);
  assert.match(text, /approved 1\.0\.0/);
});

test('a missing approved dependency is reported', () => {
  const c = ok();
  delete c.manifests['a/package.json'].devDependencies.y;
  assert.match(findProblems(c).join('\n'), /approved devDependencies "y" is missing/);
});

test('an unlisted package.json and a missing lockfile are reported', () => {
  const c = ok();
  c.manifests['b/package.json'] = {};
  c.hasLockfile = false;
  const text = findProblems(c).join('\n');
  assert.match(text, /b\/package.json: package.json is not in the approved list/);
  assert.match(text, /package-lock.json is missing/);
});

test('only the root .env.example may be committed', () => {
  const c = ok();
  c.trackedFiles.push('.env', 'apps/api/.env.example');
  const text = findProblems(c).join('\n');
  assert.match(text, /\.env: only/);
  assert.match(text, /apps\/api\/\.env\.example: only/);
});
