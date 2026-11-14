import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { LookupReferenceCheck, NotReferencedCheck } from './lookup-reference-check.port.js';
import { LookupService } from './lookup.service.js';
import { LookupsRepository } from './lookups.repository.js';

@Module({
  imports: [DatabaseModule],
  providers: [
    LookupsRepository,
    LookupService,
    { provide: LookupReferenceCheck, useClass: NotReferencedCheck },
  ],
  exports: [LookupService],
})
export class LookupsModule {}
