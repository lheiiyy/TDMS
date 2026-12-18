/**
 * The closed-month guard of AMB-16 and RULE-145 (FS-23). The month-close slice (PH-15) provides the real
 * answer; FS-23 builds only the port and a default. A correction to a record inside a closed month is allowed
 * only with a reason, is recorded in the next open month, and leaves the closed month's stored results as they
 * were (`adminEditRules.decideClosedMonth`).
 */
export abstract class ClosedMonthPort {
  /** Is the month of this business date (yyyy-mm-dd) closed? */
  abstract isClosed(date: string): Promise<boolean>;
  /** The first open month (yyyy-mm) after the month of this date. Asked only when `isClosed` is true. */
  abstract nextOpenMonth(date: string): Promise<string | null>;
}

/** The default until month close exists: no month is closed, so every Admin edit is a normal edit. */
export class NoMonthClosed extends ClosedMonthPort {
  isClosed(): Promise<boolean> {
    return Promise.resolve(false);
  }
  nextOpenMonth(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
