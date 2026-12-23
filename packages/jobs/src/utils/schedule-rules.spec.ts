import { describe, expect, it } from "vitest";
import { IgniterJobsScheduleRulesUtils as Rules } from "./schedule-rules";

// Friday 2025-12-26 01:30 UTC === Thursday 2025-12-25 22:30 in São Paulo
const now = new Date("2025-12-26T01:30:00Z");
const tz = "America/Sao_Paulo";

describe("IgniterJobsScheduleRulesUtils", () => {
  it("returns undefined when there are no rules", () => {
    expect(Rules.fromOptions({ tz })).toBeUndefined();
    expect(Rules.shouldRun(undefined, now)).toBe(true);
  });

  it("evaluates weekdays and dates in the configured timezone", () => {
    const thursday = Rules.fromOptions({ onlyWeekdays: [4], tz });
    expect(Rules.shouldRun(thursday, now)).toBe(true);
    const friday = Rules.fromOptions({ onlyWeekdays: [5], tz });
    expect(Rules.shouldRun(friday, now)).toBe(false);

    for (const skipped of ["2025-12-25", now]) {
      const rules = Rules.fromOptions({ skipDates: [skipped], tz });
      expect(rules?.skipDates).toEqual(["2025-12-25"]);
      expect(Rules.shouldRun(rules, now)).toBe(false);
    }
  });

  it("skips weekends", () => {
    const rules = Rules.fromOptions({ skipWeekends: true, tz: "UTC" });
    expect(Rules.shouldRun(rules, new Date("2025-12-27T12:00:00Z"))).toBe(
      false,
    );
    expect(Rules.shouldRun(rules, now)).toBe(true);
  });

  it("honours business hours, defaulting to 9-17", () => {
    const night = Rules.fromOptions({
      onlyBusinessHours: true,
      businessHours: { start: 22, end: 23, timezone: tz },
    });
    expect(Rules.shouldRun(night, now)).toBe(true);

    const standard = Rules.fromOptions({ onlyBusinessHours: true, tz: "UTC" });
    expect(Rules.shouldRun(standard, new Date("2025-12-26T09:00:00Z"))).toBe(
      true,
    );
    expect(Rules.shouldRun(standard, new Date("2025-12-26T17:00:00Z"))).toBe(
      false,
    );
  });
});
