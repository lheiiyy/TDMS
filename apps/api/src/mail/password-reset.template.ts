import { authRules } from '@tdms/shared';

/**
 * The reset mail (FS-17): a fixed plain-text template with no user-supplied text or HTML. The token is
 * in the URL fragment (`#token=`), so a browser never sends it to a server log or in a referrer.
 */
export function passwordResetMail(
  appBaseUrl: string,
  token: string,
): { subject: string; text: string } {
  const link = `${appBaseUrl}/reset-password#token=${token}`;
  return {
    subject: 'TDMS password reset',
    text: [
      'A password reset was requested for your TDMS account.',
      '',
      `Open this link within ${String(authRules.RESET_TOKEN_MINUTES)} minutes to choose a new password. The link works once.`,
      link,
      '',
      'If you did not ask for this, ignore this message. Your password stays the same.',
    ].join('\n'),
  };
}
