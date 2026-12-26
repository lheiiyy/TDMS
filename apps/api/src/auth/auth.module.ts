import { Module } from '@nestjs/common';
import { AuthzModule } from '../authz/authz.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { Argon2idHasher, PasswordHasher } from './password-hasher.js';
import { PasswordResetController } from './password-reset.controller.js';
import { PasswordResetService } from './password-reset.service.js';
import { PasswordResetsRepository } from './password-resets.repository.js';
import { proxyHopsFromEnv, ResetRateLimiter, TRUSTED_PROXY_HOPS } from './reset-rate-limiter.js';
import { SessionGuard } from './session.guard.js';
import { SessionsRepository } from './sessions.repository.js';
import { UserPersonLinkService } from './user-person-link.service.js';
import { UsersRepository } from './users.repository.js';

@Module({
  // FS-17: JobsModule for the mail.send job that a reset request queues.
  imports: [DatabaseModule, SettingsModule, JobsModule, AuthzModule],
  controllers: [AuthController, PasswordResetController],
  providers: [
    { provide: PasswordHasher, useClass: Argon2idHasher },
    UsersRepository,
    UserPersonLinkService,
    SessionsRepository,
    AuthService,
    SessionGuard,
    PasswordResetsRepository,
    PasswordResetService,
    ResetRateLimiter,
    { provide: TRUSTED_PROXY_HOPS, useFactory: () => proxyHopsFromEnv() },
  ],
  exports: [
    AuthService,
    SessionGuard,
    PasswordHasher,
    UsersRepository,
    UserPersonLinkService,
    SessionsRepository,
    PasswordResetsRepository,
  ],
})
export class AuthModule {}
