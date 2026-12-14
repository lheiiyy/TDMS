import { configRules } from '@tdms/shared';

/** Injection token for the checked mail settings (FS-17). */
export const MAIL_CONFIG = Symbol('MAIL_CONFIG');

/**
 * The mail settings from the environment, checked by the same shared rule as the startup check
 * (`configRules.readMailConfig`). main.ts has already refused a bad value before Nest starts; this
 * throws too (naming the settings, never a value) so a direct module start cannot run with one.
 */
export function mailConfigFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): configRules.MailConfig {
  const appEnv = env.APP_ENV?.trim() ?? '';
  const r = configRules.readMailConfig(
    env,
    (configRules.APP_ENVS as readonly string[]).includes(appEnv) ? appEnv : null,
  );
  if (r.ok) return r.config;
  throw new Error(
    `Mail settings refused: ${r.problems.map((p) => `${p.name} ${p.code}`).join(', ')}.`,
  );
}
