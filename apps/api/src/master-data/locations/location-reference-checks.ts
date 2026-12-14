import { Injectable } from '@nestjs/common';
import type { Transaction } from '../../database/transaction.js';
import { BrandReferenceCheck } from '../brands/brand-reference-check.port.js';
import { RegionReferenceCheck } from '../regions/region-reference-check.port.js';
import { LocationsRepository } from './locations.repository.js';

/**
 * FS-29 T9: locations are the first table that stores a brand id, so they replace the temporary
 * NotReferencedCheck of brands (FS-28 plan L4). The delete that uses it is FS-24.
 */
@Injectable()
export class BrandReferencedByLocations extends BrandReferenceCheck {
  constructor(private readonly locations: LocationsRepository) {
    super();
  }
  isReferenced(tx: Transaction, brandId: string): Promise<boolean> {
    return this.locations.brandReferenced(tx, brandId);
  }
}

/** Locations also store a region id, so they replace the temporary check of regions. */
@Injectable()
export class RegionReferencedByLocations extends RegionReferenceCheck {
  constructor(private readonly locations: LocationsRepository) {
    super();
  }
  isReferenced(tx: Transaction, regionId: string): Promise<boolean> {
    return this.locations.regionReferenced(tx, regionId);
  }
}
