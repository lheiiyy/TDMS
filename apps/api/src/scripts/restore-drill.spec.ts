import { runRestoreDrill, type DrillRuntime } from './restore-drill.js';

const ID = 'BKP-20261221T010203Z-nightly';
const MAIN = 'postgres://main_user:main-secret@db.example.test:5432/tdms';
const TARGET = 'postgres://drill_user:drill-secret@localhost:5432/tdms_drill';
const ENV = {
  DATABASE_URL: MAIN,
  RESTORE_TARGET_DATABASE_URL: TARGET,
  RESTORE_TARGET_CONFIRM_DB: 'tdms_drill',
};

function run(argv: string[], env: Record<string, string | undefined>, runtime?: DrillRuntime) {
  const out: string[] = [];
  const err: string[] = [];
  const calls: unknown[][] = [];
  const rt: DrillRuntime = runtime ?? {
    run: (id, url) => {
      calls.push([id, url]);
      return Promise.resolve({ backup_id: id, ok: true, problems: [], tables_checked: 12 });
    },
  };
  return runRestoreDrill(
    argv,
    env,
    (l) => out.push(l),
    (l) => err.push(l),
    () => rt,
  ).then((code) => ({ code, out, err, calls }));
}

const noSecret = (lines: string[]): void => {
  const all = lines.join('\n');
  for (const s of ['main-secret', 'drill-secret', 'main_user', 'drill_user', 'postgres://'])
    expect(all).not.toContain(s);
};

describe('restore:drill command (FS-40-GAPS B3)', () => {
  it('passes: prints ok, problems and the table count, exit 0, no connection string', async () => {
    const r = await run([ID], ENV);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([`backup: ${ID}`, 'ok: true', 'tables_checked: 12', 'problems: []']);
    expect(r.calls).toEqual([[ID, TARGET]]);
    noSecret([...r.out, ...r.err]);
  });

  it('a mismatch prints the problems and exits 1', async () => {
    const r = await run([ID], ENV, {
      run: (id) =>
        Promise.resolve({
          backup_id: id,
          ok: false,
          problems: ['brands: 1 row, manifest 2'],
          tables_checked: 12,
        }),
    });
    expect(r.code).toBe(1);
    expect(r.out).toContain('ok: false');
    expect(r.out).toContain('problems: ["brands: 1 row, manifest 2"]');
  });

  it.each([
    ['no backup id', [], ENV],
    ['two backup ids', [ID, ID], ENV],
    ['a path instead of an id', ['../../etc/passwd'], ENV],
    ['a blank id', ['  '], ENV],
    ['no DATABASE_URL', [ID], { ...ENV, DATABASE_URL: undefined }],
    ['no target URL', [ID], { ...ENV, RESTORE_TARGET_DATABASE_URL: undefined }],
    ['a blank target URL', [ID], { ...ENV, RESTORE_TARGET_DATABASE_URL: ' ' }],
    ['a target that is not a URL', [ID], { ...ENV, RESTORE_TARGET_DATABASE_URL: 'drill-secret' }],
    ['no confirmation of the target name', [ID], { ...ENV, RESTORE_TARGET_CONFIRM_DB: undefined }],
    ['a wrong confirmation (the main name)', [ID], { ...ENV, RESTORE_TARGET_CONFIRM_DB: 'tdms' }],
    [
      'swapped variables (the main URL as target)',
      [ID],
      { ...ENV, RESTORE_TARGET_DATABASE_URL: MAIN },
    ],
    [
      'swapped variables with the same database name on both (both named tdms)',
      [ID],
      {
        DATABASE_URL: 'postgres://u:drill-secret@localhost:5433/tdms',
        RESTORE_TARGET_DATABASE_URL: 'postgres://main_user:main-secret@db.example.test:5432/tdms',
        RESTORE_TARGET_CONFIRM_DB: 'tdms',
      },
    ],
    [
      'a target name that differs from the main name only in case',
      [ID],
      {
        ...ENV,
        RESTORE_TARGET_DATABASE_URL: TARGET,
        DATABASE_URL: `${MAIN.slice(0, -4)}TDMS_Drill`,
      },
    ],
    [
      'a percent-encoded host on the main URL with the same database name',
      [ID],
      {
        DATABASE_URL: 'postgres://u:main-secret@%6cocalhost:5432/tdms',
        RESTORE_TARGET_DATABASE_URL: 'postgres://u:drill-secret@localhost:5432/tdms',
        RESTORE_TARGET_CONFIRM_DB: 'tdms',
      },
    ],
    [
      'a percent-encoded database name equal to the main name',
      [ID],
      {
        DATABASE_URL: MAIN,
        RESTORE_TARGET_DATABASE_URL: 'postgres://u:drill-secret@localhost:5432/%74dms',
        RESTORE_TARGET_CONFIRM_DB: 'tdms',
      },
    ],
    [
      'a socket scheme on the target',
      [ID],
      { ...ENV, RESTORE_TARGET_DATABASE_URL: 'socket:/var/run/postgresql?db=tdms_drill' },
    ],
    ['a non-postgres scheme on the main URL', [ID], { ...ENV, DATABASE_URL: 'socket:/x?db=tdms' }],
    [
      'a malformed percent sequence in the database name',
      [ID],
      { ...ENV, RESTORE_TARGET_DATABASE_URL: 'postgres://u:drill-secret@localhost:5432/td%zz' },
    ],
    [
      'a host override in the target query string',
      [ID],
      { ...ENV, RESTORE_TARGET_DATABASE_URL: `${TARGET}?host=db.example.test` },
    ],
    [
      'a port override in the target query string',
      [ID],
      { ...ENV, RESTORE_TARGET_DATABASE_URL: `${TARGET}?port=5432` },
    ],
    [
      'a pooled target host',
      [ID],
      {
        ...ENV,
        RESTORE_TARGET_DATABASE_URL:
          'postgres://drill_user:drill-secret@ep-x-pooler.example.test/tdms_drill',
      },
    ],
  ])('refuses %s, exit 1, runs nothing, echoes no secret', async (_n, argv, env) => {
    const r = await run(argv, env);
    expect(r.code).toBe(1);
    expect(r.calls).toEqual([]);
    expect(r.err[0]).toMatch(/^Refused:/);
    noSecret([...r.out, ...r.err]);
  });

  it('refuses when the file store settings are invalid', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runRestoreDrill(
      [ID],
      ENV,
      (l) => out.push(l),
      (l) => err.push(l),
      () => {
        throw new Error('FILE_STORE_PROVIDER secret-key');
      },
    );
    expect(code).toBe(1);
    expect(err).toEqual(['Refused: the file store settings are missing or invalid.']);
  });

  it('a service error prints only the code, never the message', async () => {
    const r = await run([ID], ENV, {
      run: () =>
        Promise.reject(
          Object.assign(new Error(`connect to ${TARGET} failed`), { code: 'BLOCKED_BY_RULE' }),
        ),
    });
    expect(r.code).toBe(1);
    expect(r.err).toEqual(['Restore drill failed (BLOCKED_BY_RULE).']);
    noSecret(r.err);
  });
});
