import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { LookupsReadController } from './lookups-read.controller.js';
import { LookupReferenceCheck, NotReferencedCheck } from './lookup-reference-check.port.js';
import { LookupService } from './lookup.service.js';
import { LookupsRepository } from './lookups.repository.js';

@Module({
  imports: [DatabaseModule, SettingsModule],
  controllers: [LookupsReadController],
  providers: [
    LookupsRepository,
    LookupService,
    { provide: LookupReferenceCheck, useClass: NotReferencedCheck },
  ],
  exports: [LookupService],
})
export class LookupsModule {}
