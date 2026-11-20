/**
 * Clock port (FS-10, ARCHITECTURE adapters). The only source of "today" for the settings service;
 * pure rules never read the clock, they receive the date as an argument.
 */
export abstract class Clock {
  /** Today's calendar date as yyyy-mm-dd in the organisational time zone (Asia/Manila, SY-011). */
  abstract today(): string;
  /** The current instant (FS-14: session idle, throttle pause). Rules receive it as an argument. */
  abstract now(): Date;
}

/** The organisational time zone (CONFIGURATION SY-011, CFG-104). */
export const ORG_TIME_ZONE = 'Asia/Manila';

export class SystemClock extends Clock {
  today(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: ORG_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }
  now(): Date {
    return new Date();
  }
}

/** A fixed clock for tests. */
export class FixedClock extends Clock {
  private instant: Date | null = null;
  constructor(private date: string) {
    super();
  }
  today(): string {
    return this.date;
  }
  set(date: string): void {
    this.date = date;
    this.instant = null;
  }
  /** Without `at`, the instant is the start of the fixed date in the organisational time zone (+08:00). */
  now(): Date {
    return this.instant ?? new Date(`${this.date}T00:00:00+08:00`);
  }
  /** Sets the exact instant for auth tests; today() follows its Manila calendar date. */
  at(instant: Date): void {
    this.instant = instant;
    this.date = new Intl.DateTimeFormat('en-CA', {
      timeZone: ORG_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(instant);
  }
}
