// FS-04-BP: plain text check of render.yaml (no YAML parser, no dependency).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../render.yaml', import.meta.url), 'utf8');
const lines = text.split('\n');

function serviceBlock(name) {
  const start = lines.findIndex((l) => l.trim() === `name: ${name}`);
  if (start === -1) return null;
  let first = start;
  while (first > 0 && !/^ {2}- type:/.test(lines[first])) first -= 1;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^ {2}- type:/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(first, end).join('\n');
}

test('both staging services exist', () => {
  assert.ok(serviceBlock('tdms-api-staging'), 'api entry');
  assert.ok(serviceBlock('tdms-web-staging'), 'web entry');
});

test('no value line anywhere and every envVars entry has sync: false', () => {
  // A value: line is allowed only in the public headers block of the static site (FS-40-GAPS), never in envVars.
  const outsideHeaders = text.replace(/^ {4}headers:\n(?: {6,}.*\n)+/m, '');
  assert.equal(/^\s*(-\s*)?value:/m.test(outsideHeaders), false, 'a value: line exists');
  const keys = (text.match(/^\s*- key:/gm) || []).length;
  const syncs = (text.match(/^\s*sync: false\s*$/gm) || []).length;
  assert.ok(keys >= 5, 'expected at least 5 envVars entries');
  assert.equal(syncs, keys);
});

test('web entry is a static site with checksPass and the /api/* rewrite', () => {
  const web = serviceBlock('tdms-web-staging');
  assert.match(web, /^\s*- type: web$/m);
  assert.match(web, /^\s*runtime: static$/m);
  assert.match(web, /^\s*autoDeployTrigger: checksPass$/m);
  assert.match(web, /^\s*staticPublishPath: apps\/web\/dist$/m);
  assert.match(
    web,
    /^\s*buildCommand: npm ci && npm run build -w packages\/shared && npm run build -w apps\/web$/m,
  );
  assert.match(
    web,
    /type: rewrite\s*\n\s*source: \/api\/\*\s*\n\s*destination: https:\/\/tdms-api-staging\.onrender\.com\/api\/\*/,
  );
  assert.match(web, /key: VITE_API_BASE_URL/);
  assert.match(web, /key: NODE_VERSION/);
});

test('api entry keeps the keys and values it had on main', () => {
  const api = serviceBlock('tdms-api-staging');
  const expected = `  - type: web
    name: tdms-api-staging
    runtime: docker
    region: singapore
    plan: free
    branch: main
    autoDeployTrigger: checksPass
    dockerfilePath: ./apps/api/Dockerfile
    dockerContext: .
    healthCheckPath: /health
    envVars:
      - key: APP_ENV
        sync: false
      - key: DATABASE_URL
        sync: false
      - key: WEB_ORIGIN
        sync: false`;
  assert.equal(api.trimEnd(), expected);
});

// FS-04-BP2: Render refuses a region on a static site ("static sites cannot have a region").
test('static entry has no region key', () => {
  const web = serviceBlock('tdms-web-staging');
  assert.match(web, /^\s*runtime: static$/m);
  assert.equal(/^\s*region:/m.test(web), false, 'a static site cannot have a region');
});

// FS-04-BP3: Render refuses a plan on a static site ("no such plan free for service type web").
test('static entry has no plan key', () => {
  const web = serviceBlock('tdms-web-staging');
  assert.match(web, /^\s*runtime: static$/m);
  assert.equal(/^\s*plan:/m.test(web), false, 'a static site cannot have a plan');
});

test('api entry still has region: singapore and plan: free', () => {
  const api = serviceBlock('tdms-api-staging');
  assert.match(api, /^\s*runtime: docker$/m);
  assert.match(api, /^\s*region: singapore$/m);
  assert.match(api, /^\s*plan: free$/m);
});

test('web entry sets the security headers and no envVars entry holds a value (FS-40-GAPS, B5)', () => {
  const web = serviceBlock('tdms-web-staging');
  const headers = web.slice(web.indexOf('    headers:'), web.indexOf('    envVars:'));
  assert.ok(headers.includes('headers:'), 'headers block');
  const want = {
    'X-Content-Type-Options': /^nosniff$/,
    'X-Frame-Options': /^DENY$/,
    'Referrer-Policy': /^no-referrer$/,
    'Content-Security-Policy': /default-src 'self'.*connect-src 'self'.*frame-ancestors 'none'/,
  };
  const names = [...headers.matchAll(/^\s*name: (.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(names.sort(), Object.keys(want).sort(), 'only the four planned header names');
  for (const [name, re] of Object.entries(want)) {
    const m = headers.match(new RegExp(`name: ${name}\\n\\s*value: "?(.*?)"?\\s*$`, 'm'));
    assert.ok(m, `header ${name}`);
    assert.match(m[1], re);
  }
  const csp = headers.match(/Content-Security-Policy\n\s*value: "(.*)"/)[1];
  assert.equal(
    /unsafe-inline|unsafe-eval|\*/.test(csp.replace(/\/\*/g, '')),
    false,
    'no unsafe CSP',
  );
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe/);
  const envPart = web.slice(web.indexOf('    envVars:'));
  assert.equal(/^\s*value:/m.test(envPart), false, 'no value under envVars');
});
