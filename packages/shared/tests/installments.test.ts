import { describe, expect, it } from "vitest";
import { buildMonthlyInstallmentDates } from "../src/installments";

describe("installments", () => {
  it("builds monthly dates while keeping the day close to the start date", () => {
    const dates = buildMonthlyInstallmentDates("2026-01-31T12:00:00.000Z", 3).map((date) => date.slice(0, 10));
    expect(dates).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });
  it("refuses an invalid count or date", () => {
    expect(() => buildMonthlyInstallmentDates("2026-01-31T12:00:00.000Z", 0)).toThrow();
    expect(() => buildMonthlyInstallmentDates("ontem", 2)).toThrow();
  });
});
