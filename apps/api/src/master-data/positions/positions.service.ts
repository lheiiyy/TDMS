import { Injectable } from '@nestjs/common';
import { masterData } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { MasterRecordService } from '../master-record.service.js';
import { PositionsRepository, type PositionRow } from './positions.repository.js';

/** Audit event names (API-CONTRACT section 8.4: `MASTER.POSITION.*`; plan S5). No delete event. */
export const POSITION_EVENTS = {
  created: 'MASTER.POSITION.CREATED',
  updated: 'MASTER.POSITION.UPDATED',
  deactivated: 'MASTER.POSITION.DEACTIVATED',
  reactivated: 'MASTER.POSITION.REACTIVATED',
} as const;

/**
 * PositionsService (FS-29 T3; DATA-MODEL ENT-013; API-CONTRACT section 8.4). The shared master data service
 * with the position rules: name (trimmed, unique among active positions without regard to case), level
 * (staff or manager) and requires_ho_techval (required on create, no default). Brand scope is not built
 * (plan S3). No delete (FS-24).
 */
@Injectable()
export class PositionsService extends MasterRecordService<
  PositionRow,
  masterData.PositionCreateInput,
  masterData.PositionUpdateInput
> {
  constructor(
    uow: UnitOfWork,
    repo: PositionsRepository,
    audit: AuditWriter,
    history: HistoryWriter,
    ids: IdService,
  ) {
    super(uow, repo, audit, history, ids, {
      entity: 'positions',
      prefix: 'POS',
      label: 'position',
      events: POSITION_EVENTS,
      idPattern: masterData.POSITION_ID_PATTERN,
      checkCreate: masterData.checkPositionCreate,
      checkUpdate: masterData.checkPositionUpdate,
      historyFields: ['name', 'level', 'requires_ho_techval'],
    });
  }
}
