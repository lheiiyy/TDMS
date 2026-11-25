import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { errors } from '@tdms/shared';
import { Clock } from '../settings/clock.port.js';
import { PublicAuthEndpoint, SessionOnlyEndpoint } from './auth-endpoint.js';
import {
  configuredAppEnv,
  successEnvelope,
  type AuthRequest,
  type AuthResponse,
} from './auth-http.js';
import { AuthService, type AuthUser, type CurrentSession } from './auth.service.js';
import { clearedCookie, cookieSettings, sessionCookie } from './session-cookie.js';

function userBody(user: AuthUser): Record<string, unknown> {
  return {
    user: {
      user_id: user.userId,
      hr_employee_no: user.hrEmployeeNo,
      short_name: user.shortName,
      role_code: user.roleCode,
    },
    must_change_password: user.mustChangePassword,
  };
}

/** The body must be an object whose named fields are text; a problem names the field, never a value. */
function textFields(body: unknown, names: readonly string[]): Record<string, string> {
  const fields: { path: string; code: string; message: string }[] = [];
  const source =
    body !== null && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  if (source === null) fields.push({ path: '$', code: 'TYPE', message: 'Must be an object.' });
  const out: Record<string, string> = {};
  for (const name of names) {
    const value = source?.[name];
    if (value === undefined) fields.push({ path: name, code: 'REQUIRED', message: 'Required.' });
    else if (typeof value !== 'string')
      fields.push({ path: name, code: 'TYPE', message: 'Must be text.' });
    else out[name] = value;
  }
  if (source !== null)
    for (const key of Object.keys(source))
      if (!names.includes(key))
        fields.push({ path: 'unknown', code: 'UNKNOWN_FIELD', message: 'Unknown field.' });
  if (fields.length > 0) throw errors.validation(fields, 'The request is not valid.');
  return out;
}

/**
 * Sign-in, sign-out, me and change-password (FS-14 PR 3; API-CONTRACT section 12). The session token
 * travels only in the cookie, never in a body, a log or an error.
 */
@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly clock: Clock,
  ) {}

  @Post('sign-in')
  @HttpCode(200)
  @PublicAuthEndpoint()
  async signIn(@Body() body: unknown, @Res({ passthrough: true }) res: AuthResponse) {
    const { hr_employee_no, password } = textFields(body, ['hr_employee_no', 'password']);
    const result = await this.auth.signIn(hr_employee_no, password);
    res.setHeader('Set-Cookie', sessionCookie(cookieSettings(configuredAppEnv()), result.token));
    return successEnvelope(userBody(result.user), this.clock);
  }

  @Post('sign-out')
  @HttpCode(200)
  @SessionOnlyEndpoint({ allowWhileMustChange: true })
  async signOut(@Req() req: AuthRequest, @Res({ passthrough: true }) res: AuthResponse) {
    await this.auth.signOut(req.authSession as CurrentSession);
    res.setHeader('Set-Cookie', clearedCookie(cookieSettings(configuredAppEnv())));
    return successEnvelope({ signed_out: true }, this.clock);
  }

  @Get('me')
  @SessionOnlyEndpoint({ allowWhileMustChange: true })
  me(@Req() req: AuthRequest) {
    return successEnvelope(userBody((req.authSession as CurrentSession).user), this.clock);
  }

  @Post('change-password')
  @HttpCode(200)
  @SessionOnlyEndpoint({ allowWhileMustChange: true })
  async changePassword(@Req() req: AuthRequest, @Body() body: unknown) {
    const { current_password, new_password } = textFields(body, [
      'current_password',
      'new_password',
    ]);
    await this.auth.changePassword(
      req.authSession as CurrentSession,
      current_password,
      new_password,
    );
    return successEnvelope({ changed: true, must_change_password: false }, this.clock);
  }
}
