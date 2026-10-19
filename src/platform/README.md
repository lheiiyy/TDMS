# src/platform

Adapters: clock, ids, lock, cache, mail, filestore, pdf, http. Each wraps one Google service. Props (Script Properties) is read through `core/env`, the only user of `PropertiesService` (ARC-04, D076); there is no `platform/props.js`.

- `ports.js` (`Ports`): the method names every adapter must offer, and the shared platform limits. Data only.
- `DriveApp`: filestore and backup only (ARC-02). `MailApp`/`GmailApp`: mail only. `UrlFetchApp`: http only (ARC-03).
- May call: only the service it wraps. Nothing else may call that service.
- A service or core helper gets a port as an argument. `core/` never names a platform global (ARC-15).

Each port has an in-memory fake in `tests/fakes/` and a contract in `tests/platform/contracts/`. The contract runs against the fake now and against the Apps Script adapter in slice 1-004 (owner-run, dev).

Slice 1-004 added the Lock and Cache adapters (`lock.js`, `cache.js`; ARC-16 keeps `LockService` and `CacheService` in them). `Cache.create(epochStore)` takes the epoch store from `core/env` (`Env.epochStore()`, D077), so the epochs are durable and eviction cannot reset them. `bump` must be called under the script lock. Wiring: `Cache.create(Env.epochStore())` and `Lock.create()`, done where the pipeline is built, never at file load.

Still to do in later slices: the cache epoch counters must be durable (never go backwards, not reset by eviction); the Mail adapter reports `QUOTA`, `INVALID_ADDRESS` and `FAILED` as results, not exceptions; the Http adapter allows https and listed hosts only and never repeats a URL in an error; the FileStore adapter has no sharing method, returns ids and sizes only, and trashes instead of deleting.
