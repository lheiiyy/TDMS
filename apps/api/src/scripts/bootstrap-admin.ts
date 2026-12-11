import { pathToFileURL } from 'node:url';
import { authRules, configRules } from '@tdms/shared';
import { PasswordHasher, Argon2idHasher } from '../auth/password-hasher.js';
import { UsersRepository } from '../auth/users.repository.js';
import { AuditWriter } from '../database/audit.writer.js';
import { IdService } from '../database/id.service.js';
import { openDatabase } from '../database/open-database.js';
import { UnitOfWork } from '../database/unit-of-work.js';
import { Clock, SystemClock } from '../settings/clock.port.js';
import { SETTING_DEFINITIONS, SettingRegistry } from '../settings/setting-registry.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SettingsService } from '../settings/settings.service.js';

/**
 * Owner-run first-Admin bootstrap (FS-14 PR 4, plan decision 6). Leo runs it by hand, once, on an
 * empty database. Claude and CI never run it against staging or production. It creates one Admin with
 * the forced password change on, one `AUTH.BOOTSTRAP` audit row (no secret) and the documented
 * CFG-001 to CFG-003 values when none exist, all in one transaction. It prints only the new user ID.
 * The temporary password is never printed, logged, audited or put in an error message.
 */

/** A refusal with a fixed message. The message never contains an input value. */
export class BootstrapRefused extends Error {
  override readonly name = 'BootstrapRefused';
}

export interface BootstrapDeps {
  uow: UnitOfWork;
  users: UsersRepository;
  hasher: PasswordHasher;
  settings: SettingsService;
  clock: Clock;
  audit: AuditWriter;
  ids: IdService;
}

export interface BootstrapInput {
  appEnv: string;
  hrEmployeeNo: string;
  shortName: string;
  password: string;
}

const MAX_ID_LENGTH = 32;
const MAX_NAME_LENGTH = 60;
const SECURITY_KEYS = ['CFG-001', 'CFG-002', 'CFG-003'] as const;

/** Creates the first Admin. Returns the new user ID, or throws BootstrapRefused with no write. */
export async function bootstrapAdmin(deps: BootstrapDeps, input: BootstrapInput): Promise<string> {
  if (!/^[0-9]+$/.test(input.hrEmployeeNo) || input.hrEmployeeNo.length > MAX_ID_LENGTH)
    throw new BootstrapRefused('The Employee ID must be digits only, up to 32 characters.');
  const shortName = input.shortName.trim();
  if (shortName === '' || [...shortName].length > MAX_NAME_LENGTH)
    throw new BootstrapRefused('The short name must have 1 to 60 characters.');
  const problems = authRules.checkPassword(input.password, false);
  if (problems.length > 0)
    throw new BootstrapRefused(
      `The temporary password is not allowed: ${problems.map((p) => p.message).join(' ')}`,
    );
  const passwordHash = await deps.hasher.hash(input.password);

  return deps.uow.run(async (tx) => {
    const existing = await deps.users.lockAndCount(tx);
    if (input.appEnv === 'production') {
      throw new BootstrapRefused(
        existing > 0
          ? 'Refused: this is a production database and it already holds users.'
          : 'Refused: production is not available yet (FS-40).',
      );
    }
    if (existing > 0) throw new BootstrapRefused('Refused: the database already holds a user.');

    const id = await deps.ids.allocate('USR', undefined, tx);
    await deps.users.insertBootstrapAdmin(tx, {
      id,
      hrEmployeeNo: input.hrEmployeeNo,
      shortName,
      passwordHash,
    });
    // The documented defaults, only where no value exists (a missing value fails sign-in closed).
    const today = deps.clock.today();
    for (const key of SECURITY_KEYS) {
      if (await deps.settings.effectiveInTx(tx, key, today)) continue;
      const def = SETTING_DEFINITIONS.find((d) => d.key === key);
      await deps.settings.save({
        key,
        value: def?.defaultValue ?? '',
        effectiveFrom: today,
        supersedesId: null,
        userId: id,
        reason: 'First Admin bootstrap (documented default).',
      });
    }
    await deps.audit.write(tx, {
      id: await deps.ids.allocate('AUD', undefined, tx),
      action: 'AUTH.BOOTSTRAP',
      entity: 'users',
      recordId: id,
      newValue: { role_code: 'admin', must_change_password: true },
      userId: id,
      hrEmployeeNo: input.hrEmployeeNo,
    });
    return id;
  });
}

/** Where the script writes and reads; replaced in tests. */
export interface CliIo {
  out(line: string): void;
  err(line: string): void;
  /** True when a person can type a hidden answer. */
  hasTerminal: boolean;
  /** Asks for the temporary password twice without echo; returns it, or null when the two differ. */
  promptPassword(): Promise<string | null>;
}

export interface CliRuntime {
  deps: BootstrapDeps;
  close(): Promise<void>;
}

/** Builds the real services over one database connection. */
export function createRuntime(databaseUrl: string): CliRuntime {
  const { uow, ids, audit, close } = openDatabase(databaseUrl);
  const clock = new SystemClock();
  const settings = new SettingsService(
    uow,
    new SettingsRepository(),
    new SettingRegistry(SETTING_DEFINITIONS, []),
    clock,
    audit,
    ids,
  );
  return {
    deps: {
      uow,
      users: new UsersRepository(),
      hasher: new Argon2idHasher(),
      settings,
      clock,
      audit,
      ids,
    },
    close,
  };
}

type Env = Readonly<Record<string, string | undefined>>;

/** Reads `--employee-no` and `--short-name`. Any other argument is refused without echoing it. */
function parseArgs(argv: readonly string[]): { employeeNo?: string; shortName?: string } | null {
  const out: { employeeNo?: string; shortName?: string } = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) return null;
    if (flag === '--employee-no') out.employeeNo = value;
    else if (flag === '--short-name') out.shortName = value;
    else return null;
  }
  return out;
}

/** The whole command. Returns the exit code: 0 created, 1 refused or failed. No write on a refusal. */
export async function runCli(
  argv: readonly string[],
  env: Env,
  io: CliIo,
  runtimeFor: (databaseUrl: string) => CliRuntime = createRuntime,
): Promise<number> {
  const fail = (message: string): number => {
    io.err(message);
    return 1;
  };
  if ((env['CI'] ?? '') !== '') return fail('Refused: the bootstrap does not run in CI.');
  const args = parseArgs(argv);
  if (!args)
    return fail(
      'Usage: bootstrap-admin [--employee-no <digits>] [--short-name <name>]. The password is never an argument.',
    );

  const appEnv = (env['APP_ENV'] ?? '').trim();
  let databaseUrl: string;
  if (appEnv === 'production') {
    // The loader refuses production until FS-40; here the database check gives the named refusal.
    databaseUrl = (env['DATABASE_URL'] ?? '').trim();
    if (databaseUrl === '') return fail('DATABASE_URL: is missing or blank.');
  } else {
    // The script opens no port, so a missing or blank PORT gets a fixed internal value (FS-04-BOOT).
    // A PORT that is given is passed on unchanged, so the shared rule still refuses an invalid one.
    const checked: Env = (env['PORT'] ?? '').trim() === '' ? { ...env, PORT: '1' } : env;
    const config = configRules.validateConfig(checked);
    if (!config.ok) {
      io.err('Refused: configuration is missing or invalid.');
      for (const p of config.problems) io.err(`- ${p.message} [${p.code}]`);
      return 1;
    }
    databaseUrl = config.config.databaseUrl;
  }

  const employeeNo = args.employeeNo ?? env['BOOTSTRAP_ADMIN_EMPLOYEE_NO'] ?? '';
  const shortName = args.shortName ?? env['BOOTSTRAP_ADMIN_SHORT_NAME'] ?? '';
  if (employeeNo.trim() === '' || shortName.trim() === '')
    return fail(
      'The Employee ID and the short name are required (--employee-no and --short-name, or BOOTSTRAP_ADMIN_EMPLOYEE_NO and BOOTSTRAP_ADMIN_SHORT_NAME).',
    );

  let password = env['BOOTSTRAP_ADMIN_PASSWORD'] ?? '';
  if (password === '') {
    if (!io.hasTerminal)
      return fail(
        'Refused: no password. Set BOOTSTRAP_ADMIN_PASSWORD, or run in a terminal to be asked for it.',
      );
    const typed = await io.promptPassword();
    if (typed === null) return fail('Refused: the two passwords did not match.');
    password = typed;
  }

  const runtime = runtimeFor(databaseUrl);
  try {
    const id = await bootstrapAdmin(runtime.deps, {
      appEnv,
      hrEmployeeNo: employeeNo.trim(),
      shortName,
      password,
    });
    io.out(id);
    io.err('First Admin created. Sign in with the temporary password and change it at once.');
    return 0;
  } catch (error) {
    if (error instanceof BootstrapRefused) return fail(error.message);
    // Never the message: a driver message can carry a query or a value.
    return fail(
      `Bootstrap failed (${error instanceof Error ? error.name : 'unknown error'}). Nothing was saved.`,
    );
  } finally {
    await runtime.close();
  }
}

/** The real terminal: reads without echo, twice. */
function terminalIo(): CliIo {
  const stdin = process.stdin;
  const readHidden = (question: string): Promise<string> =>
    new Promise((resolve) => {
      process.stderr.write(question);
      let buffer = '';
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding('utf8');
      const done = (value: string): void => {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stderr.write('\n');
        resolve(value);
      };
      const onData = (chunk: string): void => {
        for (const ch of chunk) {
          if (ch === '\r' || ch === '\n' || ch === '\u0004') return done(buffer);
          if (ch === '\u0003') {
            stdin.setRawMode(false);
            process.stderr.write('\n');
            process.exit(130);
          }
          if (ch === '\u007f' || ch === '\b') buffer = buffer.slice(0, -1);
          else buffer += ch;
        }
      };
      stdin.on('data', onData);
    });
  return {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    hasTerminal: Boolean(stdin.isTTY),
    async promptPassword() {
      const first = await readHidden('Temporary password (not shown): ');
      const second = await readHidden('Type it again: ');
      return first === second ? first : null;
    },
  };
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  runCli(process.argv.slice(2), process.env, terminalIo()).then(
    (code) => process.exit(code),
    () => process.exit(1),
  );
}
