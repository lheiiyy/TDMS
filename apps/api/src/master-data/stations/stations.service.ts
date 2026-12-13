import { Injectable } from '@nestjs/common';
import { errors, masterData } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { MasterRecordService } from '../master-record.service.js';
import { StationsRepository, type StationRow } from './stations.repository.js';

/** Audit event names (API-CONTRACT section 8.4: `MASTER.STATION.*`; plan S5). No delete event. */
export const STATION_EVENTS = {
  created: 'MASTER.STATION.CREATED',
  updated: 'MASTER.STATION.UPDATED',
  deactivated: 'MASTER.STATION.DEACTIVATED',
  reactivated: 'MASTER.STATION.REACTIVATED',
} as const;

/**
 * StationsService (FS-29 T4; DATA-MODEL ENT-014; API-CONTRACT section 8.4). The shared master data service
 * with the station rules: name (trimmed, unique among active stations without regard to case),
 * certification_required, and validity_months (1 to 120; required when a certificate is required, empty
 * otherwise; plan S1), checked on the record as it will be saved. Brand scope is not built (plan S3).
 */
@Injectable()
export class StationsService extends MasterRecordService<
  StationRow,
  masterData.StationCreateInput,
  masterData.StationUpdateInput
> {
  constructor(
    uow: UnitOfWork,
    repo: StationsRepository,
    audit: AuditWriter,
    history: HistoryWriter,
    ids: IdService,
  ) {
    super(uow, repo, audit, history, ids, {
      entity: 'stations',
      prefix: 'STN',
      label: 'station',
      events: STATION_EVENTS,
      idPattern: masterData.STATION_ID_PATTERN,
      checkCreate: masterData.checkStationCreate,
      checkUpdate: masterData.checkStationUpdate,
      historyFields: ['name', 'certification_required', 'validity_months'],
    });
  }

  /** Plan S1: the validity rule on the record as it will be saved (an update may change either field). */
  protected override checkMerged(merged: StationRow): void {
    const problem = masterData.stationValidityProblem(
      merged.certification_required,
      merged.validity_months,
    );
    if (problem) throw errors.validation([problem]);
  }
}
