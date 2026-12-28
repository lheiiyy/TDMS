import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/**
 * Security response headers for the JSON API (FS-40-GAPS, checklist B5 and XS-4). Written by hand,
 * no helmet or other dependency. The Content-Security-Policy suits an API that returns JSON only:
 * nothing may load or frame. Strict-Transport-Security is sent only on a secure request and never in
 * development or test, so a plain local http address is not pinned to https in a browser.
 * Whether the host adds or removes headers cannot be tested here: verify on the host.
 */
const HSTS_VALUE = 'max-age=31536000; includeSubDomains';

export function securityHeaders(appEnv: string) {
  const hstsAllowed = appEnv !== 'development' && appEnv !== 'test';
  return (req: Request, res: Response, next: NextFunction): void => {
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    const forwarded = req.headers['x-forwarded-proto'];
    const proto = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
    const secure = req.secure || proto === 'https';
    if (hstsAllowed && secure) res.setHeader('Strict-Transport-Security', HSTS_VALUE);
    next();
  };
}

export function enableSecurityHeaders(app: INestApplication, appEnv: string): void {
  app.use(securityHeaders(appEnv));
}
