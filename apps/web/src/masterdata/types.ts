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

/** One choice of a select field. */
export interface Option {
  readonly value: string;
  readonly label: string;
}

/** Where the choices of a select field come from: a fixed list, a lookup category or a master data list. */
export type OptionSource =
  | { readonly kind: 'fixed'; readonly options: readonly Option[] }
  | { readonly kind: 'lookup'; readonly category: string }
  | { readonly kind: 'master'; readonly path: string };

/** A field of the create and edit form. */
export interface FieldDef {
  /** The JSON field name of the API body. */
  readonly name: string;
  readonly label: string;
  readonly kind: 'text' | 'colour' | 'select' | 'bool' | 'int' | 'date';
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
  /** True when the API accepts none (null): an empty entry is sent as null on edit and left out on create. */
  readonly nullable?: boolean;
  /** The choices of a `select` field. */
  readonly source?: OptionSource;
  /** The allowed range of an `int` field (the shared rule). */
  readonly min?: number;
  readonly maxValue?: number;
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
  /** True where the API requires a reason to deactivate (locations, WF-011): the confirm step asks for it. */
  readonly deactivateReason?: boolean;
  /** Rules that span fields (station validity, location dates); pure, on the entries as typed. */
  readonly crossCheck?: (values: FormValues) => FormErrors;
}

/** The choices of each select field by field name; a field with no entry has none loaded yet. */
export type OptionsByField = Readonly<Record<string, readonly Option[]>>;

/** A value of a request body: text, a number, a yes/no or none (null clears an optional field). */
export type BodyValue = string | number | boolean | null;

/** Form values by field name; every value is the text as typed. */
export type FormValues = Readonly<Record<string, string>>;
/** Messages by field name. A field with no entry is valid. */
export type FormErrors = Readonly<Record<string, string>>;
