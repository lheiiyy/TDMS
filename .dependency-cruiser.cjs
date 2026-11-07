/**
 * Layer boundaries (CLAUDE.md "Layers", PLAN section 1), checked by `npm run lint:layers`.
 * A layer calls only the layers below it; nothing calls upward:
 *   controller -> service -> repository / adapters (database/), rules in packages/shared.
 * File names carry the layer: *.controller.ts, *.service.ts, *.repository.ts.
 * "Rules do no I/O" for packages/shared is enforced by ESLint (eslint.config.mjs).
 * tools/layers.test.mjs plants violations and proves each rule fails.
 */
const DB_DRIVER = '(^|/)node_modules/(@prisma|pg)(/|$)';
const DB_ADAPTER = '^apps/api/src/(generated/|database/prisma\\.service\\.ts$)';
const DB_ALLOWED_FROM = [
  '\\.repository\\.ts$',
  '^apps/api/src/database/',
  '^apps/api/src/generated/',
  '\\.spec\\.ts$',
  '^apps/api/src/test-support/',
  '^tools/',
];

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-upward-to-controller',
      severity: 'error',
      comment: 'Services and repositories must not import a controller (nothing calls upward).',
      from: { path: '\\.(service|repository)\\.ts$' },
      to: { path: '\\.controller\\.ts$' },
    },
    {
      name: 'no-repository-to-service',
      severity: 'error',
      comment: 'A repository must not import a service (nothing calls upward).',
      from: { path: '\\.repository\\.ts$' },
      // src/database/prisma.service.ts is the database adapter, not an application service.
      to: { path: '\\.service\\.ts$', pathNot: '^apps/api/src/database/' },
    },
    {
      name: 'no-controller-to-repository',
      severity: 'error',
      comment: 'A controller reaches data only through a service.',
      from: { path: '\\.controller\\.ts$' },
      to: { path: '\\.repository\\.ts$' },
    },
    {
      name: 'db-driver-only-in-repositories',
      severity: 'error',
      comment:
        'Only repositories (and src/database, the adapter) touch the database driver, Prisma or the generated client.',
      from: { pathNot: DB_ALLOWED_FROM },
      to: { path: [DB_DRIVER, DB_ADAPTER] },
    },
    {
      name: 'shared-imports-no-app',
      severity: 'error',
      comment: 'packages/shared holds pure rules and types; it must not import an app.',
      from: { path: '^packages/shared/' },
      to: { path: '^apps/' },
    },
    {
      name: 'no-api-web-crossing',
      severity: 'error',
      comment: 'apps/api and apps/web share code only through packages/shared.',
      from: { path: '^apps/api/' },
      to: { path: '^apps/web/' },
    },
    {
      name: 'no-web-api-crossing',
      severity: 'error',
      comment: 'apps/api and apps/web share code only through packages/shared.',
      from: { path: '^apps/web/' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'no-test-code-in-production-code',
      severity: 'error',
      comment: 'Production code must not import test support.',
      from: { pathNot: ['\\.spec\\.ts$', '\\.test\\.tsx?$', '^apps/api/src/test-support/'] },
      to: { path: '^apps/api/src/test-support/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'No import cycles.',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    doNotFollow: { path: ['node_modules', '^apps/api/src/generated/'] },
    exclude: { path: '(^|/)(dist|coverage)/' },
  },
};
