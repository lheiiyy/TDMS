import { Injectable } from '@nestjs/common';
import { masterData } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { MasterRecordService } from '../master-record.service.js';
import { RegionsRepository, type RegionRow } from './regions.repository.js';

/** Audit event names (API-CONTRACT section 8.4: `MASTER.<ENTITY>.*`; plan S5). No delete event. */
export const REGION_EVENTS = {
  created: 'MASTER.REGION.CREATED',
  updated: 'MASTER.REGION.UPDATED',
  deactivated: 'MASTER.REGION.DEACTIVATED',
  reactivated: 'MASTER.REGION.REACTIVATED',
} as const;

/**
 * RegionsService (FS-29 T2; DATA-MODEL ENT-011; API-CONTRACT section 8.4). The shared master data service
 * with the region rules: a name only, trimmed, unique among active regions without regard to case. A
 * region is a filter only, not an assignment (D005). No delete (FS-24).
 */
@Injectable()
export class RegionsService extends MasterRecordService<
  RegionRow,
  masterData.RegionCreateInput,
  masterData.RegionUpdateInput
> {
  constructor(
    uow: UnitOfWork,
    repo: RegionsRepository,
    audit: AuditWriter,
    history: HistoryWriter,
    ids: IdService,
  ) {
    super(uow, repo, audit, history, ids, {
      entity: 'regions',
      prefix: 'REG',
      label: 'region',
      events: REGION_EVENTS,
      idPattern: masterData.REGION_ID_PATTERN,
      checkCreate: masterData.checkRegionCreate,
      checkUpdate: masterData.checkRegionUpdate,
      historyFields: ['name'],
    });
  }
}
