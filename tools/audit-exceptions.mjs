// Audit gate for all dependencies with a narrow, dated allowlist (D086).
// Fails on any high or critical advisory that no valid entry in tools/audit-exceptions.json covers.
// Plain Node, no dependencies. Run with: node tools/audit-exceptions.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIELDS = ['id', 'package', 'reason', 'decision', 'added', 'expires'];
const GHSA_ID = /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/;
const GHSA_IN_URL = /(GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4})\/?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FAILING = new Set(['high', 'critical']);
// Fail closed: any severity outside exactly these values (missing, unknown, other case) fails.
const NOT_FAILING = new Set(['info', 'low', 'moderate']);
const MAX_DAYS = 30;
const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a valid yyyy-mm-dd text, otherwise null. */
function dayNumber(text) {
  if (typeof text !== 'string') return null;
  const m = DATE.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return null;
  }
  return ms / DAY_MS;
}

/** Parses raw JSON text; a value that is not a string is returned unchanged. */
function parse(value) {
  if (typeof value !== 'string') return { ok: true, value };
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch {
    return { ok: false };
  }
}

/**
 * Returns a list of problems with the allowlist (empty when it is well formed).
 * When `today` (yyyy-mm-dd) is given, an entry added after today is a problem too.
 */
export function validateAllowlist(raw, today) {
  const todayDay = today === undefined ? null : dayNumber(today);
  const parsed = parse(raw);
  if (!parsed.ok) return ['allowlist: not valid JSON'];
  const list = parsed.value;
  if (!Array.isArray(list)) return ['allowlist: not a JSON array'];
  const problems = [];
  const seen = new Set();
  list.forEach((entry, i) => {
    const at = `allowlist entry ${i + 1}`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      problems.push(`${at}: not an object`);
      return;
    }
    for (const field of FIELDS) {
      const v = entry[field];
      if (typeof v !== 'string' || v.trim() === '')
        problems.push(`${at}: "${field}" is missing or empty`);
    }
    if (typeof entry.id === 'string' && entry.id.trim() !== '') {
      if (!GHSA_ID.test(entry.id))
        problems.push(`${at}: id is not of the form GHSA-xxxx-xxxx-xxxx`);
      if (seen.has(entry.id)) problems.push(`${at}: duplicate id ${entry.id}`);
      seen.add(entry.id);
    }
    const added = dayNumber(entry.added);
    const expires = dayNumber(entry.expires);
    if (typeof entry.added === 'string' && entry.added !== '' && added === null) {
      problems.push(`${at}: "added" is not a valid yyyy-mm-dd date`);
    }
    if (typeof entry.expires === 'string' && entry.expires !== '' && expires === null) {
      problems.push(`${at}: "expires" is not a valid yyyy-mm-dd date`);
    }
    if (added !== null && todayDay !== null && added > todayDay) {
      problems.push(`${at}: "added" (${entry.added}) is later than today (${today})`);
    }
    if (added !== null && expires !== null) {
      if (expires < added) problems.push(`${at}: "expires" is before "added"`);
      else if (expires - added > MAX_DAYS) {
        problems.push(`${at}: "expires" is more than ${MAX_DAYS} days after "added"`);
      }
    }
  });
  return problems;
}

/** Every advisory (object entries of `via`) in an npm audit v2 report, keyed by GHSA id or url. */
function advisoriesOf(report) {
  const found = new Map();
  for (const row of Object.values(report.vulnerabilities)) {
    for (const via of Array.isArray(row?.via) ? row.via : []) {
      if (via === null || typeof via !== 'object') continue;
      const url = typeof via.url === 'string' ? via.url : '';
      const ghsa = GHSA_IN_URL.exec(url);
      const id = ghsa ? ghsa[1] : url || `source ${via.source ?? 'unknown'}`;
      if (!found.has(id)) {
        found.set(id, {
          id,
          package: typeof via.name === 'string' ? via.name : (row.name ?? 'unknown'),
          severity: typeof via.severity === 'string' ? via.severity : 'missing',
          title: typeof via.title === 'string' ? via.title : '',
        });
      } else {
        // Keep the worst severity seen: non-standard > high/critical > the rest.
        const seen = found.get(id);
        const next = typeof via.severity === 'string' ? via.severity : 'missing';
        if (isNonStandard(next) && !isNonStandard(seen.severity)) seen.severity = next;
        else if (
          FAILING.has(next) &&
          !FAILING.has(seen.severity) &&
          !isNonStandard(seen.severity)
        ) {
          seen.severity = next;
        }
      }
    }
  }
  return found;
}

function isNonStandard(severity) {
  return !NOT_FAILING.has(severity) && !FAILING.has(severity);
}

function readReport(raw, label, failures) {
  const parsed = parse(raw);
  const r = parsed.ok ? parsed.value : null;
  if (
    r === null ||
    typeof r !== 'object' ||
    r.vulnerabilities === null ||
    typeof r.vulnerabilities !== 'object' ||
    Array.isArray(r.vulnerabilities)
  ) {
    failures.push(`${label} audit report: not a readable npm audit JSON report`);
    return null;
  }
  return r;
}

/**
 * Pure judgement of the two audit reports against the allowlist.
 * `full` and `prod` are npm audit v2 reports (objects or raw JSON text); `allowlist` is the parsed
 * array or its raw JSON text; `today` is the UTC date as yyyy-mm-dd.
 * Returns { ok, ignored, failures }.
 */
export function evaluate({ full, prod, allowlist, today }) {
  const failures = [];
  const ignored = [];
  const todayDay = dayNumber(today);
  if (todayDay === null) failures.push('today: not a valid yyyy-mm-dd date');

  const allowProblems = validateAllowlist(allowlist, todayDay === null ? undefined : today);
  failures.push(...allowProblems);
  // A malformed allowlist is never applied in part: no entry covers anything.
  const entries = allowProblems.length === 0 ? parse(allowlist).value : [];

  const fullReport = readReport(full, 'full', failures);
  const prodReport = readReport(prod, 'production', failures);
  const fullAdvisories = fullReport ? advisoriesOf(fullReport) : new Map();
  const prodAdvisories = prodReport ? advisoriesOf(prodReport) : new Map();

  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const entry of entries) {
    if (prodReport && prodAdvisories.has(entry.id)) {
      failures.push(
        `${entry.id} (${entry.package}): allowlisted but found in the production report; the exception covers dev tools only`,
      );
    }
    if (fullReport && !fullAdvisories.has(entry.id)) {
      failures.push(
        `${entry.id} (${entry.package}): stale allowlist entry, the advisory is no longer reported; remove the entry`,
      );
    }
  }

  for (const adv of fullAdvisories.values()) {
    if (NOT_FAILING.has(adv.severity)) continue;
    if (!FAILING.has(adv.severity)) {
      // Fail closed and never allowlistable: the severity cannot be judged.
      failures.push(
        `${adv.id} (${adv.package}): unrecognised severity "${adv.severity}" (expected info, low, moderate, high or critical); treated as failing`,
      );
      continue;
    }
    const entry = byId.get(adv.id);
    if (!entry) {
      failures.push(`${adv.id} (${adv.package}, ${adv.severity}): not covered by the allowlist`);
      continue;
    }
    if (entry.package !== adv.package) {
      failures.push(
        `${adv.id} (${adv.package}, ${adv.severity}): allowlist entry names package "${entry.package}" but the advisory is in "${adv.package}"; the entry does not cover it`,
      );
      continue;
    }
    if (todayDay === null || todayDay > dayNumber(entry.expires)) {
      failures.push(
        `${adv.id} (${adv.package}, ${adv.severity}): allowlist entry expired on ${entry.expires} (decision ${entry.decision}); renew with Leo's OK or remove it`,
      );
      continue;
    }
    ignored.push({
      id: adv.id,
      package: entry.package,
      severity: adv.severity,
      reason: entry.reason,
      decision: entry.decision,
      expires: entry.expires,
    });
  }

  return { ok: failures.length === 0, ignored, failures };
}

function runAudit(args) {
  const res = spawnSync('npm', ['audit', ...args, '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  // npm exits non-zero when it finds advisories, so the exit code is not the result: stdout is.
  return typeof res.stdout === 'string' ? res.stdout : '';
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  let allowlist;
  try {
    allowlist = readFileSync(join(root, 'tools', 'audit-exceptions.json'), 'utf8');
  } catch {
    allowlist = '';
  }
  const result = evaluate({
    full: runAudit([]),
    prod: runAudit(['--omit=dev']),
    allowlist,
    today: new Date().toISOString().slice(0, 10),
  });
  for (const i of result.ignored) {
    console.log(
      `Ignored ${i.id} (${i.package}, ${i.severity}): ${i.reason} Decision ${i.decision}; expires ${i.expires}.`,
    );
  }
  if (!result.ok) {
    console.error('Audit check failed:');
    for (const f of result.failures) console.error(`- ${f}`);
    process.exit(1);
  }
  console.log(
    `Audit check passed: no high or critical advisory outside the allowlist (${result.ignored.length} ignored).`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
