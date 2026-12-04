// FX-002 as a browser hint only (FS-16). The server is the authority and always checks again. The
// limits mirror packages/shared auth-rules (8 to 128 characters, a letter and a number).
export const PASSWORD_RULE_TEXT =
  'Use 8 to 128 characters, with at least one letter and one number, different from the current password.';

/** Returns hint messages for a new password; an empty list means the hint is satisfied. */
export function passwordHints(value: string, current: string): string[] {
  const length = [...value].length;
  const out: string[] = [];
  if (length < 8) out.push('The new password must have at least 8 characters.');
  if (length > 128) out.push('The new password must have at most 128 characters.');
  if (length >= 8 && length <= 128) {
    if (!/\p{L}/u.test(value)) out.push('The new password must contain a letter.');
    if (!/\p{N}/u.test(value)) out.push('The new password must contain a number.');
    if (value === current)
      out.push('The new password must be different from the current password.');
  }
  return out;
}

/**
 * FS-15-EXACT2: every unmet rule, each checked on its own (passwordHints stops early on a bad
 * length). Used to list all problems at once on the change-password screen.
 */
export function unmetPasswordRules(value: string, current: string): string[] {
  const length = [...value].length;
  const out: string[] = [];
  if (length < 8) out.push('The new password must have at least 8 characters.');
  if (length > 128) out.push('The new password must have at most 128 characters.');
  if (!/\p{L}/u.test(value)) out.push('The new password must contain a letter.');
  if (!/\p{N}/u.test(value)) out.push('The new password must contain a number.');
  if (value !== '' && value === current)
    out.push('The new password must be different from the current password.');
  return out;
}
