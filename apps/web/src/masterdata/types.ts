// FS-30: the types of the master data list and form pattern. Pure: no I/O.

/** One master data record as the API returns it (the fields every entity shares, plus its own). */
export interface MasterRow {
  readonly id: string;
  readonly status: string;
  readonly row_version: number;
  readonly updated_at: string;
  readonly updated_by_name: string | null;
  readonly [field: string]: unknown;
}

export type StatusFilter = 'active' | 'inactive' | 'all';

/** A field of the create and edit form. PR 2 adds more kinds (select, number, date) with their entities. */
export interface FieldDef {
  /** The JSON field name of the API body. */
  readonly name: string;
  readonly label: string;
  readonly kind: 'text' | 'colour';
  readonly required: boolean;
  readonly max: number;
  /** A pattern the value must match (checked after trimming); the message says what is expected. */
  readonly pattern?: RegExp;
  readonly patternMessage?: string;
  /** Shown in capitals as typed (a code). */
  readonly upper?: boolean;
  /** Set on create and permanent afterwards (a code): shown read-only on edit and never sent. */
  readonly createOnly?: boolean;
  readonly help?: string;
}

/** Everything the pattern needs to know about one entity. */
export interface EntityConfig {
  /** The nav item id and the hash path part: `brands` for `#/brands`. */
  readonly id: string;
  /** The API path under `/api/v1`, for example `/brands`. */
  readonly path: string;
  /** The screen title: "Brands". */
  readonly title: string;
  /** One record, lower case: "brand". */
  readonly singular: string;
  readonly fields: readonly FieldDef[];
  /** The list columns: the field name and its heading. Status and the last change are always added. */
  readonly columns: readonly { readonly name: string; readonly label: string }[];
  /** The field that names a record in headings and buttons (for example `name`). */
  readonly nameField: string;
  /** False where the entity has no write route: the screen is read only. */
  readonly writable: boolean;
}

/** Form values by field name; every value is the text as typed. */
export type FormValues = Readonly<Record<string, string>>;
/** Messages by field name. A field with no entry is valid. */
export type FormErrors = Readonly<Record<string, string>>;
