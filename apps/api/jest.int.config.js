/** Integration tests against a real PostgreSQL (npm run test:db). Needs TEST_DATABASE_URL. */
export default {
  rootDir: 'src',
  testRegex: '\\.int\\.spec\\.ts$',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  testEnvironment: 'node',
  testTimeout: 30000,
};
