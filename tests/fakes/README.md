# tests/fakes

In-memory fakes of the platform ports (slice 1-003, ARCHITECTURE §0.2). Node only: they live outside `src/`, so `tools/deploy.js` (clasp `rootDir` is `src`) never pushes them. The check `tests/tools/push-contents.test.js` fails if a fake or a test file ever appears under `src/`.

Each file exports `create(options)` returning `{ port, ...controls }`. `port` has exactly the methods of the port (`src/platform/ports.js`); the controls (`advanceMs`, `evictAll`, `failNext`, `sent`, …) are for the test only, so a service cannot lean on them. Every fake passes the port contract in `tests/platform/contracts/`.
