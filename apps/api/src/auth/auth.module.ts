import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { Argon2idHasher, PasswordHasher } from './password-hasher.js';
import { SessionGuard } from './session.guard.js';
import { SessionsRepository } from './sessions.repository.js';
import { UsersRepository } from './users.repository.js';

@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [AuthController],
  providers: [
    { provide: PasswordHasher, useClass: Argon2idHasher },
    UsersRepository,
    SessionsRepository,
    AuthService,
    SessionGuard,
  ],
  exports: [AuthService, SessionGuard, PasswordHasher, UsersRepository],
})
export class AuthModule {}
