// FS-04 PR 2: the container's first start step (apps/api/Dockerfile). It checks the settings with
// the shared rule and exits 1 with the named problems (never a value) before the migration runner
// or the API touches the database. main.ts checks again, so a direct start stays safe.
import { loadConfigOrExit } from './load-config.js';

loadConfigOrExit();
