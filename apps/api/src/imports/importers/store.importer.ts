import { Injectable } from '@nestjs/common';
import { masterData, type importRules, type masterImportRules } from '@tdms/shared';
import type { Transaction } from '../../database/transaction.js';
import { LocationsService } from '../../master-data/locations/locations.service.js';
import type { CreatedRecord, ImportActor, NaturalKey } from '../importer.port.js';
import { MasterImportRepository } from '../master-import.repository.js';
import { MasterImporter, lower } from './master-importer.base.js';

/**
 * FS-32: stores, written as locations (`legacy_ref, name, brand_code, location_type`, optional `region_name`,
 * `date_opened`, `date_closed`, `visit_frequency`, `ownership_type`, `address`). Load the brands first: a
 * `brand_code` that is not an active brand is a `VALUE` problem on that column (also the answer to a store file
 * loaded before its brands). The name is unique among the active stores of one brand.
 */
@Injectable()
export class StoreImporter extends MasterImporter {
  readonly kind = 'store' as const;
  protected readonly table = 'locations' as const;

  constructor(
    repo: MasterImportRepository,
    private readonly locations: LocationsService,
  ) {
    super(repo);
  }

  naturalKeys(raw: Readonly<Record<string, string>>): NaturalKey[] {
    return [
      { field: 'name', key: `store:${lower(raw.brand_code ?? '')}:${lower(raw.name ?? '')}` },
    ];
  }

  /** The row's references and lookup values; returns the ids to write when there is no problem. */
  private async resolve(
    row: masterImportRules.MasterRowCheck,
    tx: Transaction,
  ): Promise<{ errors: importRules.RowError[]; brandId: string | null; regionId: string | null }> {
    const body = row.body as {
      name: string;
      location_type: string;
      visit_frequency: string | null;
    };
    const found: importRules.RowError[] = [];
    const brand = await this.repo.brandByCode(tx, row.brandCode!);
    if (!brand || brand.status !== 'active') found.push({ field: 'brand_code', code: 'VALUE' });
    let regionId: string | null = null;
    if (row.regionName !== null) {
      const region = await this.repo.activeRegionByName(tx, row.regionName);
      if (!region) found.push({ field: 'region_name', code: 'VALUE' });
      else regionId = region.id;
    }
    if (!(await this.repo.activeLookup(tx, masterData.LOCATION_TYPE_CATEGORY, body.location_type)))
      found.push({ field: 'location_type', code: 'VALUE' });
    if (
      body.visit_frequency !== null &&
      !(await this.repo.activeLookup(tx, masterData.VISIT_FREQUENCY_CATEGORY, body.visit_frequency))
    )
      found.push({ field: 'visit_frequency', code: 'VALUE' });
    if (
      brand &&
      brand.status === 'active' &&
      (await this.repo.activeNameTaken(tx, 'locations', body.name, brand.id))
    )
      found.push({ field: 'name', code: 'VALUE' });
    return { errors: found, brandId: brand?.id ?? null, regionId };
  }

  protected async lookups(
    row: masterImportRules.MasterRowCheck,
    tx: Transaction,
  ): Promise<importRules.RowError[]> {
    return (await this.resolve(row, tx)).errors;
  }

  protected async write(
    row: masterImportRules.MasterRowCheck,
    actor: ImportActor,
    tx: Transaction,
  ): Promise<CreatedRecord> {
    const r = await this.resolve(row, tx);
    const saved = await this.locations.createIn(
      tx,
      { ...row.body, brand_id: r.brandId, region_id: r.regionId },
      actor,
    );
    return { type: this.table, id: saved.id };
  }
}
