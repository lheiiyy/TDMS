#!/usr/bin/env node
// TDMS-ROADMAP-PAGE: build the static roadmap page from docs/PLAN.md and docs/PROJECT-STATE.md.
// Usage: node tools/roadmap-page/build.mjs [--out <dir>]   (default dist/roadmap)
// The commit comes from GITHUB_SHA (GitHub Actions), CF_PAGES_COMMIT_SHA (Cloudflare Pages) or git.
// It needs Node 22 only: no npm install, no network.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STYLE, buildModel, renderHtml } from './core.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const outArg = process.argv.indexOf('--out');
const outDir = resolve(root, outArg > -1 ? process.argv[outArg + 1] : 'dist/roadmap');

function commitSha() {
  const fromEnv = process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

const model = buildModel({
  plan: readFileSync(join(root, 'docs/PLAN.md'), 'utf8'),
  state: readFileSync(join(root, 'docs/PROJECT-STATE.md'), 'utf8'),
});
const styleHash = 'sha256-' + createHash('sha256').update(STYLE, 'utf8').digest('base64');
const html = renderHtml(model, { builtAt: new Date().toISOString(), sha: commitSha(), styleHash });

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'index.html'), html);
console.log(
  `roadmap page: ${model.done} of ${model.total} slices done (${model.percent}%), ` +
    `${model.needsLeo.length} Needs Leo items -> ${join(outDir, 'index.html')}`,
);
