import { Injectable } from '@nestjs/common';
import type { importRules, masterImportRules } from '@tdms/shared';
import type { Transaction } from '../../database/transaction.js';
import { BrandsService } from '../../master-data/brands/brands.service.js';
import type { CreatedRecord, ImportActor, NaturalKey } from '../importer.port.js';
import { MasterImportRepository } from '../master-import.repository.js';
import { MasterImporter, lower } from './master-importer.base.js';

/** FS-32: brands (`legacy_ref, code, name, colour`). The code is permanent and unique; the name is unique among active brands. */
@Injectable()
export class BrandImporter extends MasterImporter {
  readonly kind = 'brand' as const;
  protected readonly table = 'brands' as const;

  constructor(
    repo: MasterImportRepository,
    private readonly brands: BrandsService,
  ) {
    super(repo);
  }

  naturalKeys(raw: Readonly<Record<string, string>>): NaturalKey[] {
    return [
      { field: 'code', key: `code:${lower(raw.code ?? '')}` },
      { field: 'name', key: `name:${lower(raw.name ?? '')}` },
    ];
  }

  protected async lookups(
    row: masterImportRules.MasterRowCheck,
    tx: Transaction,
  ): Promise<importRules.RowError[]> {
    const body = row.body as { code: string; name: string };
    const found: importRules.RowError[] = [];
    if (await this.repo.brandCodeTaken(tx, body.code)) found.push({ field: 'code', code: 'VALUE' });
    if (await this.repo.activeNameTaken(tx, 'brands', body.name))
      found.push({ field: 'name', code: 'VALUE' });
    return found;
  }

  protected async write(
    row: masterImportRules.MasterRowCheck,
    actor: ImportActor,
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const saved = await this.brands.createIn(tx, row.body, actor);
    return { type: this.table, id: saved.id };
  }
}
