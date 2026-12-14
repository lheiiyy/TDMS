import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { Public } from '../authz/perm.decorator.js';
import { Clock } from '../settings/clock.port.js';
import { successEnvelope, textFields, type AuthRequest, type AuthResponse } from './auth-http.js';
import { PasswordResetService } from './password-reset.service.js';
import { clientAddress, ResetRateLimiter, TRUSTED_PROXY_HOPS } from './reset-rate-limiter.js';

/** The request fields the limiter reads (Express): the forwarding header and socket address, never stored or logged. */
interface ClientRequest extends AuthRequest {
  socket?: { remoteAddress?: string };
}

/**
 * The two password reset routes (FS-17; API-CONTRACT sections 5 and 12). Public by nature: a person who
 * forgot the password has no session (Leo's OK, issue #164, decision 3; listed in the FS-18 PERM registry
 * test). The CSRF header is still required (global CsrfGuard). Both routes share the per-address limit;
 * a refusal is AUTH_LOCKED (429) with `retry_after` and a Retry-After header. The token travels only in
 * the body of `complete`, never in a URL, a log or an error.
 */
@Controller('api/v1/auth/password-reset')
export class PasswordResetController {
  constructor(
    private readonly resets: PasswordResetService,
    private readonly limiter: ResetRateLimiter,
    private readonly clock: Clock,
    @Inject(TRUSTED_PROXY_HOPS) private readonly proxyHops: number,
  ) {}

  /** Always `{}` for a well-formed body: the answer never tells whether the identifier exists. */
  @Post('request')
  @HttpCode(200)
  @Public()
  async request(
    @Req() req: ClientRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: AuthResponse,
  ) {
    this.limit(req, res);
    const { identifier } = textFields(body, ['identifier']);
    await this.resets.requestReset(identifier);
    return successEnvelope({}, this.clock);
  }

  @Post('complete')
  @HttpCode(200)
  @Public()
  async complete(
    @Req() req: ClientRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: AuthResponse,
  ) {
    this.limit(req, res);
    const { token, new_password } = textFields(body, ['token', 'new_password']);
    await this.resets.completeReset(token, new_password);
    return successEnvelope({}, this.clock);
  }

  private limit(req: ClientRequest, res: AuthResponse): void {
    const verdict = this.limiter.hit(
      clientAddress(req.headers?.['x-forwarded-for'], req.socket?.remoteAddress, this.proxyHops),
    );
    if (verdict.allowed) return;
    res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
    throw errors.authLocked(verdict.retryAfterSeconds, 'Too many requests. Try again later.');
  }
}
