import { Injectable } from '@nestjs/common';
import { errors, masterData, wf011 } from '@tdms/shared';
import { AuditWriter } from '../../database/audit.writer.js';
import { HistoryWriter } from '../../database/history.writer.js';
import { IdService } from '../../database/id.service.js';
import type { Transaction } from '../../database/transaction.js';
import { UnitOfWork } from '../../database/unit-of-work.js';
import { LookupService } from '../../lookups/lookup.service.js';
import { Clock } from '../../settings/clock.port.js';
import { BrandsService } from '../brands/brands.service.js';
import {
  MasterRecordService,
  check,
  type Actor,
  type TransitionBody,
} from '../master-record.service.js';
import { RegionsService } from '../regions/regions.service.js';
import { LocationsRepository, type LocationRow } from './locations.repository.js';

/** Audit event names (API-CONTRACT section 8.4: `LOCATION.*`; plan S5). No delete event. */
export const LOCATION_EVENTS = {
  created: 'LOCATION.CREATED',
  updated: 'LOCATION.UPDATED',
  deactivated: 'LOCATION.DEACTIVATED',
  reactivated: 'LOCATION.REACTIVATED',
} as const;

const value = (path: string) =>
  errors.validation([{ path, code: 'VALUE', message: 'Not an allowed value.' }]);

/**
 * LocationsService (FS-29 T9; DATA-MODEL ENT-012; WF-011 skeleton, plan S7). The shared master data service
 * with the location rules: name (trimmed, unique among the active locations of one brand without regard
 * to case), location_type and visit_frequency (values of active lookups, FS-11), brand_id (an active brand,
 * required), region_id (an active region or none; a filter only, D005), dates (closing never before
 * opening), ownership_type and address (free text). Deactivation is WF-011: a reason is required, and the
 * effective date is written to `status_history` in the same transaction as the change and its audit row.
 * Every signed-in role may read every location for now (plan S6).
 */
@Injectable()
export class LocationsService extends MasterRecordService<
  LocationRow,
  masterData.LocationCreateInput,
  masterData.LocationUpdateInput
> {
  constructor(
    uow: UnitOfWork,
    repo: LocationsRepository,
    audit: AuditWriter,
    history: HistoryWriter,
    ids: IdService,
    private readonly lookups: LookupService,
    private readonly brands: BrandsService,
    private readonly regions: RegionsService,
    private readonly clock: Clock,
  ) {
    super(uow, repo, audit, history, ids, {
      entity: 'locations',
      prefix: 'LOC',
      label: 'location',
      events: LOCATION_EVENTS,
      idPattern: masterData.LOCATION_ID_PATTERN,
      checkCreate: masterData.checkLocationCreate,
      checkUpdate: masterData.checkLocationUpdate,
      historyFields: [
        'name',
        'location_type',
        'brand_id',
        'region_id',
        'date_opened',
        'date_closed',
        'visit_frequency',
        'ownership_type',
        'address',
      ],
      nameGroup: 'brand_id',
    });
  }

  /** The values the lookups and the master data of brand and region must hold (before the transaction). */
  protected override async checkInput(
    input: Partial<masterData.LocationCreateInput>,
  ): Promise<void> {
    if (input.location_type !== undefined)
      await this.lookupValue(
        masterData.LOCATION_TYPE_CATEGORY,
        input.location_type,
        'location_type',
      );
    if (input.visit_frequency !== undefined && input.visit_frequency !== null)
      await this.lookupValue(
        masterData.VISIT_FREQUENCY_CATEGORY,
        input.visit_frequency,
        'visit_frequency',
      );
    if (input.brand_id !== undefined)
      await this.activeRecord(() => this.brands.get(input.brand_id!), 'brand_id');
    if (input.region_id !== undefined && input.region_id !== null)
      await this.activeRecord(() => this.regions.get(input.region_id!), 'region_id');
  }

  /** The closing date is never before the opening date, on the record as it will be saved. */
  protected override checkMerged(merged: LocationRow): void {
    const problem = masterData.locationDatesProblem(merged.date_opened, merged.date_closed);
    if (problem) throw errors.validation([problem]);
  }

  /** WF-011: the reason is required and the effective date defaults to today (the clock port). */
  protected override checkTransitionBody(
    action: masterData.MasterAction,
    body: unknown,
  ): TransitionBody {
    if (action === 'reactivate') return super.checkTransitionBody(action, body);
    return check(wf011.checkDeactivation(body, this.clock.today()));
  }

  /** One status_history row for every change of status, in the transaction of the change (WF-011). */
  protected override async afterStatusChange(
    tx: Transaction,
    old: LocationRow,
    saved: LocationRow,
    action: masterData.MasterAction,
    input: TransitionBody,
    actor: Actor,
  ): Promise<void> {
    const effective = input.effectiveDate ?? this.clock.today();
    const record =
      action === 'deactivate'
        ? wf011.deactivationRecord(saved.id, {
            rowVersion: input.rowVersion,
            reason: input.reason ?? '',
            effectiveDate: effective,
          })
        : wf011.statusRecord(saved.id, old.status, saved.status, effective, input.reason);
    await this.history.writeStatus(tx, {
      id: await this.ids.allocate('HIS', undefined, tx),
      entity: record.entity,
      recordId: record.recordId,
      fromStatus: record.fromStatus,
      toStatus: record.toStatus,
      effectiveDate: record.effectiveDate,
      remark: record.remark,
      userId: actor.userId,
    });
  }

  private async lookupValue(category: string, v: string, path: string): Promise<void> {
    const active = await this.lookups.list(category, true);
    if (!active.some((l) => l.value === v)) throw value(path);
  }

  /** The brand or region must exist and be active; anything else is VALIDATION on that field. */
  private async activeRecord(get: () => Promise<{ status: string }>, path: string): Promise<void> {
    let row: { status: string };
    try {
      row = await get();
    } catch (e) {
      if (e instanceof errors.AppError && e.code === 'NOT_FOUND') throw value(path);
      throw e;
    }
    if (row.status !== 'active') throw value(path);
  }
}
