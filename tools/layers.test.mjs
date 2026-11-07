// Proves the layer-boundary lint works: each rule is planted in a temporary tree and must fail,
// a clean tree must pass, and the real repository must be clean. Run by `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = join(ROOT, '.dependency-cruiser.cjs');
const DEPCRUISE = join(ROOT, 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs');
const SCAN = ['apps/api/src', 'apps/web/src', 'packages/shared/src'];

/** Writes a tree into a temp folder, cruises it with the real config, returns { code, output }. */
function cruise(files) {
  const dir = mkdtempSync(join(tmpdir(), 'tdms-layers-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    const run = (extra = []) =>
      execFileSync(
        process.execPath,
        [
          DEPCRUISE,
          ...SCAN.filter((p) => files && Object.keys(files).some((f) => f.startsWith(p))),
          '--config',
          CONFIG,
          ...extra,
        ],
        {
          cwd: dir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
    try {
      return { code: 0, output: run() };
    } catch (error) {
      return { code: error.status, output: `${error.stdout}${error.stderr}` };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const STUBS = {
  'apps/api/src/generated/client.ts': 'export class PrismaClient {}\n',
  'apps/api/src/database/prisma.service.ts':
    "import { PrismaClient } from '../generated/client.js';\nexport class PrismaService extends PrismaClient {}\n",
  'apps/api/src/orders/orders.repository.ts':
    "import { PrismaService } from '../database/prisma.service.js';\nexport const repo = PrismaService;\n",
  'apps/api/src/orders/orders.service.ts':
    "import { repo } from './orders.repository.js';\nexport const service = repo;\n",
  'apps/api/src/orders/orders.controller.ts':
    "import { service } from './orders.service.js';\nexport const controller = service;\n",
  'apps/api/src/test-support/helper.ts': 'export const helper = 1;\n',
  'apps/web/src/app.ts': 'export const web = 1;\n',
  'packages/shared/src/index.ts': 'export const rule = 1;\n',
};

const planted = {
  'no-upward-to-controller': {
    'apps/api/src/orders/orders.service.ts':
      "import { controller } from './orders.controller.js';\nexport const service = controller;\n",
  },
  'no-repository-to-service': {
    'apps/api/src/orders/orders.repository.ts':
      "import { service } from './orders.service.js';\nexport const repo = service;\n",
  },
  'no-controller-to-repository': {
    'apps/api/src/orders/orders.controller.ts':
      "import { repo } from './orders.repository.js';\nexport const controller = repo;\n",
  },
  'db-driver-only-in-repositories': {
    'apps/api/src/orders/orders.service.ts':
      "import { PrismaClient } from '../generated/client.js';\nexport const service = PrismaClient;\n",
  },
  'db-driver-only-in-repositories (the adapter)': {
    'apps/api/src/orders/orders.controller.ts':
      "import { PrismaService } from '../database/prisma.service.js';\nexport const controller = PrismaService;\n",
  },
  'shared-imports-no-app': {
    'packages/shared/src/index.ts':
      "import { web } from '../../../apps/web/src/app.js';\nexport const rule = web;\n",
  },
  'no-api-web-crossing': {
    'apps/api/src/orders/orders.service.ts':
      "import { web } from '../../../web/src/app.js';\nexport const service = web;\n",
  },
  'no-web-api-crossing': {
    'apps/web/src/app.ts':
      "import { service } from '../../api/src/orders/orders.service.js';\nexport const web = service;\n",
  },
  'no-test-code-in-production-code': {
    'apps/api/src/orders/orders.service.ts':
      "import { helper } from '../test-support/helper.js';\nexport const service = helper;\n",
  },
  'no-circular': {
    'apps/api/src/a.service.ts': "import { b } from './b.service.js';\nexport const a = b;\n",
    'apps/api/src/b.service.ts': "import { a } from './a.service.js';\nexport const b = a;\n",
  },
};

test('a clean layered tree passes the layer lint', () => {
  const result = cruise(STUBS);
  assert.equal(result.code, 0, result.output);
});

for (const [rule, change] of Object.entries(planted)) {
  test(`a planted violation fails the layer lint: ${rule}`, () => {
    const result = cruise({ ...STUBS, ...change });
    assert.notEqual(result.code, 0, `expected a failure for ${rule}`);
    assert.match(result.output, new RegExp(rule.split(' ')[0]));
  });
}

test('the real repository passes the layer lint', () => {
  const output = execFileSync(process.execPath, [DEPCRUISE, ...SCAN, '--config', CONFIG], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(output, /no dependency violations found/);
});

// "Rules do no I/O and do not read the clock" for packages/shared, enforced by ESLint.
async function lintShared(code, file = 'packages/shared/src/planted.ts') {
  const eslint = new ESLint({ cwd: ROOT });
  const [result] = await eslint.lintText(code, { filePath: join(ROOT, file) });
  return result.messages.map((m) => `${m.ruleId}: ${m.message}`);
}

test('packages/shared: a pure rule passes the lint', async () => {
  assert.deepEqual(
    await lintShared('export const add = (a: number, b: number): number => a + b;\n'),
    [],
  );
});

for (const [name, code] of Object.entries({
  'Date.now()': 'export const t = Date.now();\n',
  'new Date()': 'export const t = new Date();\n',
  'Math.random()': 'export const r = Math.random();\n',
  'node:fs': "import { readFileSync } from 'node:fs';\nexport const f = readFileSync;\n",
  'node:crypto': "import { randomUUID } from 'node:crypto';\nexport const id = randomUUID;\n",
  'a database driver': "import pg from 'pg';\nexport const p = pg;\n",
  'a framework': "import { Injectable } from '@nestjs/common';\nexport const i = Injectable;\n",
  process: 'export const e = process.cwd();\n',
  fetch: "export const r = fetch('x');\n",
})) {
  test(`packages/shared: a planted violation fails the lint: ${name}`, async () => {
    const messages = await lintShared(code);
    assert.ok(messages.length > 0, `expected a lint error for ${name}`);
  });
}

test('packages/shared: a test file may use Node built-ins', async () => {
  assert.deepEqual(
    await lintShared(
      "import test from 'node:test';\nexport const t = test;\n",
      'packages/shared/src/planted.test.ts',
    ),
    [],
  );
});
