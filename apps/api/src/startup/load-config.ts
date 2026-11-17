import { configRules } from '@tdms/shared';

/** Where the refusal is written and how the process stops; replaced in tests. */
export interface StartupIo {
  write(line: string): void;
  exit(code: number): never;
}

const processIo: StartupIo = {
  write: (line) => {
    process.stderr.write(`${line}\n`);
  },
  exit: (code) => process.exit(code),
};

/**
 * Reads the API settings and checks them with the shared rule before Nest starts (FS-04). On any
 * problem it writes one line per refused setting (name and reason, never the value) and exits 1.
 */
export function loadConfigOrExit(
  env: Readonly<Record<string, string | undefined>> = process.env,
  io: StartupIo = processIo,
): configRules.ApiConfig {
  const result = configRules.validateConfig(env);
  if (result.ok) return result.config;
  io.write('TDMS API refused to start: configuration is missing or invalid.');
  for (const problem of result.problems) io.write(`- ${problem.message} [${problem.code}]`);
  return io.exit(1);
}
