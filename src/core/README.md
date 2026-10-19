# src/core

Ids, errors, validation, environment guard, schema check, job runner.

- `PropertiesService` only in `core/env` (ARC-04).
- No spreadsheet, folder or script ID literals anywhere (ARC-04).
- No I/O at file load (ARC-10).

Kernel files (slice 1-002). They reach each other through global names read at call time, never at load (ARC-10):

- `envelope.js` (`Envelope`): request check, `success`, `failure`, `fromError`. A failure keeps `rule_id`, `retry_after`, `current` and `fields` only for the code that owns them, and replaces an unsafe message (stack, URL, ID, several lines) with fixed text.
- `errors.js` (`Errors`): `AppError` and one factory per API-CONTRACT §4 code. Only a real `AppError` keeps its code; any other thrown value, including a plain Error with a `.code`, becomes `SERVER`.
- `validate.js` (`Validate`): schema in, `{ok, value}` or a `fields` list out. Field codes come from the one list `Envelope.FIELD_CODES` (`REQUIRED`, `TYPE`, `UNKNOWN_FIELD`, `FORMAT`, `VALUE`, `LENGTH`, `RANGE`, `ENUM`). Messages never echo the submitted value. `__proto__`, `constructor` and `prototype` are refused at every level. Date and timestamp types call `DateRules` (core may call rules, rules never call core: ARC-14, D075).
