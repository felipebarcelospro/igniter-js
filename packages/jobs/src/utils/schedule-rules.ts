/**
 * Calendar rules evaluated right before a scheduled job runs. BullMQ has no
 * native equivalent, so they travel with the job and are checked by the worker.
 */
export interface IgniterJobsScheduleRules {
  skipWeekends?: boolean;
  onlyBusinessHours?: boolean;
  businessHours?: { start: number; end: number; timezone?: string };
  onlyWeekdays?: number[];
  /** Calendar days to skip, as `YYYY-MM-DD`. */
  skipDates?: string[];
  /** Timezone used to evaluate every rule (defaults to the server timezone). */
  timezone?: string;
}

type ScheduleRulesSource = Omit<
  IgniterJobsScheduleRules,
  "skipDates" | "timezone"
> & {
  skipDates?: Array<string | Date>;
  tz?: string;
};

const DEFAULT_BUSINESS_HOURS = { start: 9, end: 17 };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Helpers for the calendar rules shared by `schedule()` and crons.
 */
export class IgniterJobsScheduleRulesUtils {
  /**
   * Extracts serializable rules, or `undefined` when none is set.
   */
  public static fromOptions(
    source: ScheduleRulesSource,
  ): IgniterJobsScheduleRules | undefined {
    const hasRules =
      source.skipWeekends ||
      source.onlyBusinessHours ||
      source.onlyWeekdays?.length ||
      source.skipDates?.length;
    if (!hasRules) return undefined;

    const timezone = source.businessHours?.timezone ?? source.tz;
    return {
      skipWeekends: source.skipWeekends,
      onlyBusinessHours: source.onlyBusinessHours,
      businessHours: source.businessHours,
      onlyWeekdays: source.onlyWeekdays,
      skipDates: source.skipDates?.map((value) =>
        typeof value === "string"
          ? value.slice(0, 10)
          : this.toCalendar(value, timezone).date,
      ),
      timezone,
    };
  }

  /**
   * Checks whether a job is allowed to run at the given moment.
   */
  public static shouldRun(
    rules: IgniterJobsScheduleRules | undefined,
    now: Date = new Date(),
  ): boolean {
    if (!rules) return true;
    const { date, weekday, hour } = this.toCalendar(now, rules.timezone);

    if (rules.skipWeekends && (weekday === 0 || weekday === 6)) return false;
    if (rules.onlyWeekdays?.length && !rules.onlyWeekdays.includes(weekday))
      return false;
    if (rules.skipDates?.some((value) => value.slice(0, 10) === date))
      return false;

    if (rules.onlyBusinessHours) {
      const { start, end } = rules.businessHours ?? DEFAULT_BUSINESS_HOURS;
      return hour >= start && hour < end;
    }
    return true;
  }

  private static toCalendar(
    value: Date,
    timeZone?: string,
  ): { date: string; weekday: number; hour: number } {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(value)
        .map((part) => [part.type, part.value]),
    );
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      weekday: WEEKDAYS.indexOf(parts.weekday ?? ""),
      hour: Number(parts.hour),
    };
  }
}
