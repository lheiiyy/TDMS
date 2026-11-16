import { Injectable } from '@nestjs/common';
import { dates, errors, settingsRules } from '@tdms/shared';
import { UnitOfWork } from '../database/unit-of-work.js';
import { HolidaysRepository } from '../holidays/holidays.repository.js';
import { SettingsService } from '../settings/settings.service.js';

const WORKING_WEEKDAYS_KEY = 'CFG-108';
const SCOPE = /^[^\u0000-\u001f]{1,200}$/;

export interface WorkingDayQuery {
  /**
   * The holiday scope asked for. Nationwide holidays (no scope) always apply; a scoped holiday
   * applies only when its scope equals this one (FS-11 decision 2). No scope value is defined here.
   */
  scope?: string | null;
  /** The date whose CFG-108 version is used (yyyy-mm-dd). Default: today from the Clock port. */
  asOf?: string;
}

interface FieldProblem {
  path: string;
  code: string;
  message: string;
}

/**
 * WorkingDayService (FS-11 PR 3; CFG-108, CFG-020, RULE-065). The one way to count working days.
 * It reads the working weekdays in force through `SettingsService.getEffective('CFG-108')` (today
 * from the Clock port unless `asOf` is given) and the active holidays through the holiday
 * repository, then passes both to the pure date kernel (`dates` in `packages/shared`), which never
 * reads either. Counting rule (FS-11 decision 1, same as the FS-06 kernel): day 0 is the start
 * date, whether or not it is a working day; the nth working day after it is the result. A day is
 * working when its ISO weekday is in CFG-108 and it is not an active holiday. No CFG-108 row gives
 * CONFIG_MISSING, never a guessed default. Stage targets are plain parameters: this service holds
 * no target value (Failed to Scheduled is 7, RULE-065; the others are set by Admin, CFG-060).
 */
@Injectable()
export class WorkingDayService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly settings: SettingsService,
    private readonly holidays: HolidaysRepository,
  ) {}

  /** True when `date` is a working day. */
  async isWorkingDay(date: string, query: WorkingDayQuery = {}): Promise<boolean> {
    check([...dateProblems('date', date), ...queryProblems(query)]);
    return dates.isWorkingDay(date, await this.calendar(date, date, query));
  }

  /** The nth working day after `start` (n is 0 or more; 0 gives `start` itself). */
  async addWorkingDays(start: string, n: number, query: WorkingDayQuery = {}): Promise<string> {
    check([...dateProblems('start', start), ...countProblems('n', n), ...queryProblems(query)]);
    return dates.addWorkingDays(start, n, await this.calendar(start, undefined, query));
  }

  /**
   * The number of working days after `start` up to and including `end` (the inverse of
   * `addWorkingDays`: the start day is day 0 and is not counted). `end` before `start` is refused.
   */
  async countWorkingDays(start: string, end: string, query: WorkingDayQuery = {}): Promise<number> {
    const problems = [
      ...dateProblems('start', start),
      ...dateProblems('end', end),
      ...queryProblems(query),
    ];
    if (problems.length === 0 && end < start)
      problems.push({
        path: 'end',
        code: 'BEFORE_START',
        message: 'Must not be before the start.',
      });
    check(problems);
    const calendar = await this.calendar(start, end, query);
    let count = 0;
    for (let day = start; day < end;) {
      day = dates.addDays(day, 1);
      if (dates.isWorkingDay(day, calendar)) count += 1;
    }
    return count;
  }

  /**
   * The due date of a stage: `targetDays` working days after `start`. The target is a plain
   * parameter given by the caller (for example 7 for Failed to Scheduled, RULE-065).
   */
  async dueDate(start: string, targetDays: number, scope?: string | null): Promise<string> {
    check([
      ...dateProblems('start', start),
      ...countProblems('targetDays', targetDays),
      ...queryProblems({ scope }),
    ]);
    return dates.addWorkingDays(
      start,
      targetDays,
      await this.calendar(start, undefined, { scope }),
    );
  }

  /** Reads CFG-108 and the active holidays from `from` (to `to` when given) for the kernel. */
  private async calendar(
    from: string,
    to: string | undefined,
    query: WorkingDayQuery,
  ): Promise<dates.WorkingDayOptions> {
    const setting = await this.settings.getEffective(WORKING_WEEKDAYS_KEY, query.asOf);
    const workingWeekdays = settingsRules.parseWorkingWeekdays(setting.value);
    if (!workingWeekdays)
      throw errors.configMissing(
        `The stored value of setting ${WORKING_WEEKDAYS_KEY} is not a valid weekday list.`,
      );
    const rows = await this.uow.run((tx) =>
      this.holidays.listHolidays(tx, { from, to, activeOnly: true }),
    );
    const scope = query.scope ?? null;
    const holidayDates = new Set(
      rows.filter((h) => h.scope === null || h.scope === scope).map((h) => h.date),
    );
    return { workingWeekdays, isHoliday: (date) => holidayDates.has(date) };
  }
}

function dateProblems(path: string, value: unknown): FieldProblem[] {
  return dates.isValidDate(value)
    ? []
    : [{ path, code: 'FORMAT', message: 'Must be a valid date, yyyy-mm-dd.' }];
}

function countProblems(path: string, value: unknown): FieldProblem[] {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? []
    : [{ path, code: 'FORMAT', message: 'Must be a whole number of working days, 0 or more.' }];
}

function queryProblems(query: WorkingDayQuery): FieldProblem[] {
  const problems: FieldProblem[] = [];
  if (query.scope !== undefined && query.scope !== null)
    if (typeof query.scope !== 'string' || !SCOPE.test(query.scope) || !/\S/.test(query.scope))
      problems.push({
        path: 'scope',
        code: 'FORMAT',
        message: 'Must be text of 1 to 200 characters.',
      });
  if (query.asOf !== undefined) problems.push(...dateProblems('asOf', query.asOf));
  return problems;
}

function check(problems: FieldProblem[]): void {
  if (problems.length > 0) throw errors.validation(problems);
}
