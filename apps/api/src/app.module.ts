import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthzGuard } from './authz/authz.guard.js';
import { AuthzModule } from './authz/authz.module.js';
import { CsrfGuard } from './auth/csrf.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ApprovalsModule } from './approvals/approvals.module.js';
import { DelegationsModule } from './delegations/delegations.module.js';
import { DeactivationsModule } from './deactivations/deactivations.module.js';
import { QueueModule } from './queue/queue.module.js';
import { RecycleModule } from './recycle/recycle.module.js';
import { ReadinessRepository } from './database/readiness.repository.js';
import { BackupModule } from './backup/backup.module.js';
import { FilesModule } from './files/files.module.js';
import { HealthController } from './health.controller.js';
import { AllExceptionsFilter } from './observability/all-exceptions.filter.js';
import { ReadinessService } from './readiness.service.js';
import { ReadyController } from './ready.controller.js';
import { ImportsModule } from './imports/imports.module.js';
import { HolidaysModule } from './holidays/holidays.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { LookupsModule } from './lookups/lookups.module.js';
import { MailModule } from './mail/mail.module.js';
import { MasterDataModule } from './master-data/master-data.module.js';
import { EmployeesModule } from './employees/employees.module.js';
import { PersonsModule } from './persons/persons.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { WorkingDaysModule } from './working-days/working-days.module.js';

@Module({
  imports: [
    DatabaseModule,
    SettingsModule,
    AuthModule,
    AuthzModule,
    LookupsModule,
    HolidaysModule,
    WorkingDaysModule,
    JobsModule,
    // FS-17: the Mail port (provider chosen by MAIL_PROVIDER; off by default).
    MailModule,
    MasterDataModule,
    // FS-23: the audit viewer (PERM-113).
    AuditModule,
    // FS-23: Admin correction (PERM-114).
    AdminModule,
    // FS-24: the Recycle bin (PERM-114).
    RecycleModule,
    // FS-24: the reassignment queue and the deactivation hook registry (PERM-116).
    QueueModule,
    // FS-19: the approvals core (PERM-100).
    ApprovalsModule,
    DelegationsModule,
    DeactivationsModule,
    // FS-25: the file service (PERM-130; orphan report PERM-114).
    FilesModule,
    // FS-26: backups, the restore drill and the integrity job (PERM-114; no restore route).
    BackupModule,
    // FS-31: the import framework (PERM-044; the verify, commit and reject rule follows PERM-045).
    ImportsModule,
    // FS-34: persons and aliases (PERM-061, PERM-110, PERM-114; duplicate check D006).
    PersonsModule,
    // FS-35: employees and assignments (PERM-061, PERM-110, PERM-114; Admin writes only, AMB-04 open).
    EmployeesModule,
  ],
  controllers: [HealthController, ReadyController],
  providers: [
    ReadinessRepository,
    ReadinessService,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthzGuard },
  ],
})
export class AppModule {}
