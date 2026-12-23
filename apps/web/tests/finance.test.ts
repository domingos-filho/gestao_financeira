import { TransactionType } from "@gf/shared";
import { describe, expect, it } from "vitest";
import { dateInputToIso, toDateInput } from "../src/lib/date";
import { groupByDay, sumSigned } from "../src/lib/finance";
import { formatMoney, parseMoneyInput } from "../src/lib/money";
import { row } from "./helpers";

describe("dinheiro", () => {
  it("reads digits as cents, so 1.234 is never R$ 1,23", () => {
    expect(parseMoneyInput("1.234,56")).toBe(123456);
    expect(parseMoneyInput("abc")).toBe(0);
    expect(parseMoneyInput("9".repeat(40))).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(formatMoney(-150)).toMatch(/^−R\$\s1,50$/);
  });
});

describe("datas", () => {
  it("keeps the chosen day after going to ISO and back", () => {
    for (const day of ["2026-01-01", "2024-02-29", "2026-12-31"]) expect(toDateInput(dateInputToIso(day)!)).toBe(day);
  });
});

describe("contas", () => {
  const income = row({ type: TransactionType.INCOME, amountCents: 5000 });
  it("groups by day, newest first", () => {
    const days = groupByDay([row(), row({ occurredAt: "2026-07-12T12:00:00.000Z" }), income]);
    expect(days.map((entry) => [entry.day, entry.total])).toEqual([["2026-07-12", -1000], ["2026-07-10", 4000]]);
    expect(sumSigned([income, row()])).toBe(4000);
  });
});
