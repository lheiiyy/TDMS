import { Injectable } from '@nestjs/common';
import { errors, masterData } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { LookupService } from '../../lookups/lookup.service.js';
import { MasterRecordService } from '../master-record.service.js';
import { ProgramsRepository, type ProgramRow } from './programs.repository.js';

/** Audit event names (API-CONTRACT section 8.4: `PROGRAM.*`; plan S5). No delete event. */
export const PROGRAM_EVENTS = {
  created: 'PROGRAM.CREATED',
  updated: 'PROGRAM.UPDATED',
  deactivated: 'PROGRAM.DEACTIVATED',
  reactivated: 'PROGRAM.REACTIVATED',
} as const;

/**
 * ProgramsService (FS-29 T5; DATA-MODEL ENT-019 training_programs; API-CONTRACT section 8.4 `programs.*`).
 * The shared master data service with the program rules: name (trimmed, unique among active programs
 * without regard to case), training_type (a value of the lookup category `training_type`, checked against
 * an active lookup through the FS-11 LookupService), duration_days (1 to 3650; plan S2: days) and
 * has_post_test (required on create, no default). Audit `PROGRAM.*` (API-CONTRACT section 8.4).
 */
@Injectable()
export class ProgramsService extends MasterRecordService<
  ProgramRow,
  masterData.ProgramCreateInput,
  masterData.ProgramUpdateInput
> {
  constructor(
    uow: UnitOfWork,
    repo: ProgramsRepository,
    audit: AuditWriter,
    history: HistoryWriter,
    ids: IdService,
    private readonly lookups: LookupService,
  ) {
    super(uow, repo, audit, history, ids, {
      entity: 'training_programs',
      prefix: 'PRG',
      label: 'program',
      events: PROGRAM_EVENTS,
      idPattern: masterData.PROGRAM_ID_PATTERN,
      checkCreate: masterData.checkProgramCreate,
      checkUpdate: masterData.checkProgramUpdate,
      historyFields: ['name', 'training_type', 'duration_days', 'has_post_test'],
    });
  }

  /**
   * Plan S1: `training_type` must be the value of an active lookup of the category `training_type`; an
   * unknown or inactive value is VALIDATION on that field. Read before the write transaction opens.
   */
  protected override async checkInput(
    input: Partial<masterData.ProgramCreateInput>,
  ): Promise<void> {
    if (input.training_type === undefined) return;
    const active = await this.lookups.list(masterData.TRAINING_TYPE_CATEGORY, true);
    if (!active.some((l) => l.value === input.training_type))
      throw errors.validation([
        { path: 'training_type', code: 'VALUE', message: 'Not an allowed value.' },
      ]);
  }
}
