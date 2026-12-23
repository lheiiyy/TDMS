// FS-30: one config per entity on the master data pattern. PR 1 holds brands (FS-28); PR 2 adds the
// other five. The rules mirror packages/shared master-data (the API is the authority).
import type { EntityConfig } from './types';

export const BRANDS: EntityConfig = {
  id: 'brands',
  path: '/brands',
  title: 'Brands',
  singular: 'brand',
  nameField: 'name',
  writable: true,
  fields: [
    {
      name: 'code',
      label: 'Code',
      kind: 'text',
      required: true,
      max: 10,
      pattern: /^[A-Z0-9]{2,10}$/,
      patternMessage: 'Use 2 to 10 capital letters or digits.',
      upper: true,
      createOnly: true,
      help: 'The code cannot be changed after the brand is created.',
    },
    { name: 'name', label: 'Name', kind: 'text', required: true, max: 80 },
    {
      name: 'colour',
      label: 'Colour',
      kind: 'colour',
      required: false,
      max: 7,
      pattern: /^#[0-9A-Fa-f]{6}$/,
      patternMessage: 'Use a colour such as #C8DC2E, or leave it empty.',
      help: 'Optional. A hex colour such as #C8DC2E.',
    },
  ],
  columns: [
    { name: 'code', label: 'Code' },
    { name: 'name', label: 'Name' },
    { name: 'colour', label: 'Colour' },
  ],
};

export const ENTITIES: readonly EntityConfig[] = [BRANDS];

export function entityFor(id: string): EntityConfig | undefined {
  return ENTITIES.find((entity) => entity.id === id);
}
