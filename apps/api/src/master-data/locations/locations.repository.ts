import { Injectable } from '@nestjs/common';
import { assertTransaction, type Transaction } from '../../database/transaction.js';
import { MasterRecordRepository, type MasterRecordRow } from '../master-record.repository.js';

/** The location as the API returns it (DATA-MODEL ENT-012; plan S1). Dates are yyyy-mm-dd. */
export interface LocationRow extends MasterRecordRow {
  location_type: string;
  brand_id: string;
  region_id: string | null;
  date_opened: string | null;
  date_closed: string | null;
  visit_frequency: string | null;
  ownership_type: string | null;
  address: string | null;
}

/**
 * The only place with SQL on `locations` (layers), through the shared master data repository. The active
 * name is unique inside one brand without regard to case (plan S1), so `brand_id` is the name group.
 */
@Injectable()
export class LocationsRepository extends MasterRecordRepository<LocationRow> {
  constructor() {
    super({
      table: 'locations',
      fields: [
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
      dateFields: ['date_opened', 'date_closed'],
      nameGroup: 'brand_id',
    });
  }

  /** Does any location (of any status) point to this brand? Used by the brand reference check (delete is FS-24). */
  async brandReferenced(tx: Transaction, brandId: string): Promise<boolean> {
    assertTransaction(tx, 'locations.brandReferenced');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from locations where brand_id = $1 limit 1`,
      brandId,
    );
    return rows.length > 0;
  }

  /** Does any location (of any status) point to this region? Used by the region reference check. */
  async regionReferenced(tx: Transaction, regionId: string): Promise<boolean> {
    assertTransaction(tx, 'locations.regionReferenced');
    const rows = await tx.$queryRawUnsafe<unknown[]>(
      `select 1 from locations where region_id = $1 limit 1`,
      regionId,
    );
    return rows.length > 0;
  }
}
