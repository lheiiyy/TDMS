import { Injectable } from '@nestjs/common';
import type { masterData } from '@tdms/shared';
import { MasterRecordRepository, type MasterRecordRow } from '../master-record.repository.js';

/** The position as the API returns it (DATA-MODEL ENT-013; plan S1). */
export interface PositionRow extends MasterRecordRow {
  level: masterData.PositionLevel;
  requires_ho_techval: boolean;
}

/** The only place with SQL on `positions` (layers), through the shared master data repository. */
@Injectable()
export class PositionsRepository extends MasterRecordRepository<PositionRow> {
  constructor() {
    super({ table: 'positions', fields: ['name', 'level', 'requires_ho_techval'] });
  }
}
