# src/rules

Pure business rules (ARCHITECTURE §0.2). No I/O, no `Date`, no clock, no settings, no global state (ARC-07, ARC-10). A service reads the settings in force and passes plain values in.

- `dates.js` (`DateRules`, slice 1-001): yyyy-mm-dd and ISO-8601 UTC arithmetic, weekday (ISO 1 to 7), month boundaries, first Thursday on or after, working days. The working weekdays (CFG-108) and the holiday check (CFG-020) are inputs; `businessDate` takes a Clock port. Errors carry a `code` (`INVALID_DATE`, `INVALID_TIMESTAMP`, `INVALID_ARGUMENT`, `NO_WORKING_DAY`); the error model of slice 1-002 will wrap them.
