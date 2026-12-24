import { Injectable } from '@nestjs/common';
import type { importRules, masterImportRules } from '@tdms/shared';
import type { Transaction } from '../../database/transaction.js';
import { RegionsService } from '../../master-data/regions/regions.service.js';
import type { CreatedRecord, ImportActor, NaturalKey } from '../importer.port.js';
import { MasterImportRepository } from '../master-import.repository.js';
import { MasterImporter, lower } from './master-importer.base.js';

/** FS-32: regions (`legacy_ref, name`). The name is unique among active records without regard to case. */
@Injectable()
export class RegionImporter extends MasterImporter {
  readonly kind = 'region' as const;
  protected readonly table = 'regions' as const;

  constructor(
    repo: MasterImportRepository,
    private readonly service: RegionsService,
  ) {
    super(repo);
  }

  naturalKeys(raw: Readonly<Record<string, string>>): NaturalKey[] {
    return [{ field: 'name', key: `name:${lower(raw.name ?? '')}` }];
  }

  protected async lookups(
    row: masterImportRules.MasterRowCheck,
    tx: Transaction,
  ): Promise<importRules.RowError[]> {
    const body = row.body as { name: string };
    return (await this.repo.activeNameTaken(tx, 'regions', body.name))
      ? [{ field: 'name', code: 'VALUE' }]
      : [];
  }

  protected async write(
    row: masterImportRules.MasterRowCheck,
    actor: ImportActor,
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const saved = await this.service.createIn(tx, row.body, actor);
    return { type: this.table, id: saved.id };
  }
}
