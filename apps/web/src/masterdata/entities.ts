// FS-30: one config per entity on the master data pattern: brands (FS-28) and regions, locations,
// positions, stations and programs (FS-29). The rules mirror packages/shared master-data (the API is
// the authority).
import type { EntityConfig, FieldDef, FormErrors, FormValues } from './types';

const NAME: FieldDef = { name: 'name', label: 'Name', kind: 'text', required: true, max: 80 };
const YES_NO = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
] as const;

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

export const REGIONS: EntityConfig = {
  id: 'regions',
  path: '/regions',
  title: 'Regions',
  singular: 'region',
  nameField: 'name',
  writable: true,
  fields: [NAME],
  columns: [{ name: 'name', label: 'Name' }],
};

export const POSITIONS: EntityConfig = {
  id: 'positions',
  path: '/positions',
  title: 'Positions',
  singular: 'position',
  nameField: 'name',
  writable: true,
  fields: [
    NAME,
    {
      name: 'level',
      label: 'Level',
      kind: 'select',
      required: true,
      max: 20,
      source: {
        kind: 'fixed',
        options: [
          { value: 'staff', label: 'Staff' },
          { value: 'manager', label: 'Manager' },
        ],
      },
    },
    {
      name: 'requires_ho_techval',
      label: 'Needs head office technical validation',
      kind: 'bool',
      required: true,
      max: 5,
      source: { kind: 'fixed', options: YES_NO },
    },
  ],
  columns: [
    { name: 'name', label: 'Name' },
    { name: 'level', label: 'Level' },
    { name: 'requires_ho_techval', label: 'Head office validation' },
  ],
};

/** Plan S1: validity is required when a certificate is required, and empty otherwise. */
function stationCross(values: FormValues): FormErrors {
  const certified = values.certification_required === 'true';
  const validity = (values.validity_months ?? '').trim();
  if (certified && validity === '')
    return { validity_months: 'Enter the validity in months when a certificate is required.' };
  if (!certified && validity !== '')
    return { validity_months: 'Leave the validity empty when no certificate is required.' };
  return {};
}

export const STATIONS: EntityConfig = {
  id: 'stations',
  path: '/stations',
  title: 'Stations',
  singular: 'station',
  nameField: 'name',
  writable: true,
  fields: [
    NAME,
    {
      name: 'certification_required',
      label: 'Certificate required',
      kind: 'bool',
      required: true,
      max: 5,
      source: { kind: 'fixed', options: YES_NO },
    },
    {
      name: 'validity_months',
      label: 'Validity in months',
      kind: 'int',
      required: false,
      nullable: true,
      max: 3,
      min: 1,
      maxValue: 120,
      help: 'Required when a certificate is required; leave empty otherwise.',
    },
  ],
  columns: [
    { name: 'name', label: 'Name' },
    { name: 'certification_required', label: 'Certificate' },
    { name: 'validity_months', label: 'Validity (months)' },
  ],
  crossCheck: stationCross,
};

export const PROGRAMS: EntityConfig = {
  id: 'programs',
  path: '/programs',
  title: 'Programs',
  singular: 'program',
  nameField: 'name',
  writable: true,
  fields: [
    NAME,
    {
      name: 'training_type',
      label: 'Training type',
      kind: 'select',
      required: true,
      max: 200,
      source: { kind: 'lookup', category: 'training_type' },
    },
    {
      name: 'duration_days',
      label: 'Duration in days',
      kind: 'int',
      required: true,
      max: 4,
      min: 1,
      maxValue: 3650,
    },
    {
      name: 'has_post_test',
      label: 'Has a post-test',
      kind: 'bool',
      required: true,
      max: 5,
      source: { kind: 'fixed', options: YES_NO },
    },
  ],
  columns: [
    { name: 'name', label: 'Name' },
    { name: 'training_type', label: 'Training type' },
    { name: 'duration_days', label: 'Days' },
    { name: 'has_post_test', label: 'Post-test' },
  ],
};

/** Plan S1: the closing date is never before the opening date (yyyy-mm-dd compares as text). */
function locationCross(values: FormValues): FormErrors {
  const opened = (values.date_opened ?? '').trim();
  const closed = (values.date_closed ?? '').trim();
  if (opened !== '' && closed !== '' && closed < opened)
    return { date_closed: 'The closing date cannot be before the opening date.' };
  return {};
}

export const LOCATIONS: EntityConfig = {
  id: 'locations',
  path: '/locations',
  title: 'Locations',
  singular: 'location',
  nameField: 'name',
  writable: true,
  deactivateReason: true,
  fields: [
    NAME,
    {
      name: 'brand_id',
      label: 'Brand',
      kind: 'select',
      required: true,
      max: 8,
      source: { kind: 'master', path: '/brands' },
    },
    {
      name: 'location_type',
      label: 'Location type',
      kind: 'select',
      required: true,
      max: 200,
      source: { kind: 'lookup', category: 'location_type' },
    },
    {
      name: 'region_id',
      label: 'Region',
      kind: 'select',
      required: false,
      nullable: true,
      max: 8,
      source: { kind: 'master', path: '/regions' },
    },
    {
      name: 'date_opened',
      label: 'Date opened',
      kind: 'date',
      required: false,
      nullable: true,
      max: 10,
      help: 'Year-month-day, for example 2026-12-31.',
    },
    {
      name: 'date_closed',
      label: 'Date closed',
      kind: 'date',
      required: false,
      nullable: true,
      max: 10,
      help: 'Year-month-day. Not before the date opened.',
    },
    {
      name: 'visit_frequency',
      label: 'Visit frequency',
      kind: 'select',
      required: false,
      nullable: true,
      max: 200,
      source: { kind: 'lookup', category: 'visit_frequency' },
    },
    {
      name: 'ownership_type',
      label: 'Ownership type',
      kind: 'text',
      required: false,
      nullable: true,
      max: 40,
    },
    { name: 'address', label: 'Address', kind: 'text', required: false, nullable: true, max: 200 },
  ],
  columns: [
    { name: 'name', label: 'Name' },
    { name: 'brand_id', label: 'Brand' },
    { name: 'location_type', label: 'Type' },
    { name: 'region_id', label: 'Region' },
  ],
  crossCheck: locationCross,
};

export const ENTITIES: readonly EntityConfig[] = [
  BRANDS,
  REGIONS,
  LOCATIONS,
  POSITIONS,
  STATIONS,
  PROGRAMS,
];

export function entityFor(id: string): EntityConfig | undefined {
  return ENTITIES.find((entity) => entity.id === id);
}
