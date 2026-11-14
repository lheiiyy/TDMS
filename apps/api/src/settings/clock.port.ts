/**
 * Clock port (FS-10, ARCHITECTURE adapters). The only source of "today" for the settings service;
 * pure rules never read the clock, they receive the date as an argument.
 */
export abstract class Clock {
  /** Today's calendar date as yyyy-mm-dd in the organisational time zone (Asia/Manila, SY-011). */
  abstract today(): string;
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
}

/** A fixed clock for tests. */
export class FixedClock extends Clock {
  constructor(private date: string) {
    super();
  }
  today(): string {
    return this.date;
  }
  set(date: string): void {
    this.date = date;
  }
}
