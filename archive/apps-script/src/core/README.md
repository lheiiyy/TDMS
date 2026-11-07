# src/core

Ids, errors, validation, environment guard, schema check, job runner.

- `PropertiesService` only in `core/env` (ARC-04).
- No spreadsheet, folder or script ID literals anywhere (ARC-04).
- No I/O at file load (ARC-10).

Kernel files (slice 1-002). They reach each other through global names read at call time, never at load (ARC-10):

- `envelope.js` (`Envelope`): request check, `success`, `failure`, `fromError`. A failure keeps `rule_id`, `retry_after`, `current` and `fields` only for the code that owns them, and replaces an unsafe message (stack, URL, ID, several lines) with fixed text.
- `errors.js` (`Errors`): `AppError` and one factory per API-CONTRACT §4 code. Only a real `AppError` keeps its code; any other thrown value, including a plain Error with a `.code`, becomes `SERVER`.
- `validate.js` (`Validate`): schema in, `{ok, value}` or a `fields` list out. Field codes come from the one list `Envelope.FIELD_CODES` (`REQUIRED`, `TYPE`, `UNKNOWN_FIELD`, `FORMAT`, `VALUE`, `LENGTH`, `RANGE`, `ENUM`). Messages never echo the submitted value. `__proto__`, `constructor` and `prototype` are refused at every level. Date and timestamp types call `DateRules` (core may call rules, rules never call core: ARC-14, D075).

Slice 1-004 (D076, D077):

- `portHelpers.js` also has `mapPlatformError(e)`: a quota error from Apps Script becomes `QUOTA`, an `AppError` is kept, anything else becomes `SERVER`. Use it in the catch block around a platform call.
- `env.js` offers three things: `read()` (ENV and DB_ID for the environment guard), `propsPort()` (the Props port, read only: `get`, `keys`), and `epochStore()` (`read`, `bump`). The epoch store touches only `EPOCH_<name>` keys (names of 1 to 40 letters, digits or underscores), holds whole numbers from 0, and never lowers one.
- **`bump` must be called under `withLock`.** It reads, adds 1, reads again and writes; the script lock is what keeps two executions from racing. The Cache adapter cannot check this, so the caller (the repository flush, pipeline step 10) must hold the lock.
