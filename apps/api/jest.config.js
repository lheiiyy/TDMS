/** Unit tests: every *.spec.ts except the integration specs (*.int.spec.ts, see jest.int.config.js). */
export default {
  rootDir: 'src',
  testRegex: '(?<!\\.int)\\.spec\\.ts$',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': ['ts-jest', { useESM: true, tsconfig: '<rootDir>/../tsconfig.json' }],
  },
  testEnvironment: 'node',
};
