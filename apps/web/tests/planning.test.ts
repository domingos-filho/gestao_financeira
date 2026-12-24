import { GoalLevel, TransactionType } from "@gf/shared";
import { describe, expect, it } from "vitest";
import type { RecurringExpenseLocal } from "../src/lib/db";
import { forecast, monthSummary, occurrenceKey, openInstallments, paymentStatus, unpaidFromBefore } from "../src/lib/forecast";
import { averageSpending, buildGoals } from "../src/lib/goals";
import { ACCOUNT, category, row, WALLET } from "./helpers";

const TODAY = "2026-07-15";
const at = (day: string) => `${day}T12:00:00.000Z`;
const rule = (changes: Partial<RecurringExpenseLocal> = {}) =>
  ({ id: "regra", walletId: WALLET, accountId: ACCOUNT, description: "Aluguel", amountCents: 150000, categoryId: null, dayOfMonth: 31, startMonth: "2026-01", archivedAt: null, ...changes }) as RecurringExpenseLocal;
const none = new Set<string>();

describe("previsao", () => {
  it("projects a fixed bill into every month, respecting short months", () => {
    const months = forecast([], [rule()], none, 3, TODAY);
    expect(months.map((entry) => [entry.month, entry.items[0]?.occurredAt.slice(0, 10), entry.totalCents])).toEqual([
      ["2026-07", "2026-07-31", 150000],
      ["2026-08", "2026-08-31", 150000],
      ["2026-09", "2026-09-30", 150000]
    ]);
  });
  it("does not count a bill twice, nor bring back one deleted on purpose", () => {
    const launched = row({ occurredAt: at("2026-07-31"), amountCents: 160000, recurringExpenseId: "regra", recurringMonth: "2026-07" });
    const [july, august] = forecast([launched], [rule()], new Set([occurrenceKey("regra", "2026-08")]), 2, TODAY);
    expect(july).toMatchObject({ totalCents: 160000, items: [{ row: launched, rule: { id: "regra" } }] });
    expect(august?.items).toHaveLength(0);
  });
  it("shows only what is unpaid, late included: not income, not stopped bills", () => {
    const rows = [row({ occurredAt: at(TODAY), paidAt: at(TODAY) }), row({ occurredAt: at("2026-07-25"), paidAt: at("2026-07-14") }), row({ occurredAt: at("2026-07-02"), amountCents: 50 }), row({ type: TransactionType.INCOME, occurredAt: at("2026-07-20") }), row({ occurredAt: at("2026-07-16"), amountCents: 700 })];
    const [july] = forecast(rows, [rule({ archivedAt: at("2026-07-01") }), rule({ id: "paga", dayOfMonth: 5 }), rule({ id: "futura", startMonth: "2026-09" })], none, 1, TODAY);
    expect(july?.totalCents).toBe(750);
  });
  it("crosses the year", () => {
    expect(forecast([], [], none, 3, "2026-12-22").map((entry) => entry.month)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });
  it("summarizes purchases with installments left", () => {
    const parts = [1, 2, 3, 4].map((number) => row({ installmentId: "tv", installmentNumber: number, installmentCount: 4, amountCents: 500, occurredAt: at(`2026-0${number + 5}-20`), paidAt: number === 1 ? at("2026-06-20") : null }));
    expect(openInstallments(parts)).toMatchObject([{ id: "tv", left: 3, count: 4, remainingCents: 1500, lastAt: at("2026-09-20"), next: { installmentNumber: 2 } }]);
    expect(openInstallments(parts.map((part) => ({ ...part, paidAt: at(TODAY) })))).toEqual([]);
  });
  it("tells late, today and future bills apart, and keeps older ones in sight", () => {
    const status = (day: string, paidAt: string | null = null) => paymentStatus(row({ occurredAt: at(day), paidAt }), TODAY);
    expect([status("2026-07-14"), status(TODAY), status("2026-07-16"), status("2026-07-14", at(TODAY))]).toEqual(["overdue", "today", "due", "paid"]);
    expect(paymentStatus(row({ type: TransactionType.INCOME }), TODAY)).toBeNull();
    const old = row({ occurredAt: at("2026-05-10") });
    expect(unpaidFromBefore([row(), old, row({ occurredAt: at("2026-06-10"), paidAt: at("2026-06-12") })], TODAY).map((item) => item.key)).toEqual([old.id]);
  });
  it("discounts what is still unpaid from what is free", () => {
    const rows = [row({ type: TransactionType.INCOME, amountCents: 9000 }), row({ paidAt: at("2026-07-11") }), row({ occurredAt: at("2026-07-20"), amountCents: 3000 }), row({ occurredAt: at("2026-08-20") })];
    expect(monthSummary(rows, TODAY)).toEqual({ income: 9000, spent: 1000, planned: 3000, free: 5000 });
  });
});

describe("metas", () => {
  const home = category({ name: "Contas da casa", monthlyLimitCents: 10000 });
  const card = category({ name: "Cartão", monthlyLimitCents: 10000 });
  it("puts the ones that need attention first and ignores other months", () => {
    const rows = [row({ categoryId: home.id, amountCents: 5000 }), row({ categoryId: card.id, amountCents: 11000 }), row({ categoryId: home.id, amountCents: 99999, occurredAt: at("2026-06-30") })];
    expect(buildGoals(rows, [home, card, category(), category({ monthlyLimitCents: 1, archivedAt: at("2026-07-01") })], TODAY).map((goal) => [goal.category.name, goal.level])).toEqual([
      ["Cartão", GoalLevel.OVER],
      ["Contas da casa", GoalLevel.OK]
    ]);
  });
  it("warns early when bills already scheduled will pass the limit", () => {
    const rows = [row({ categoryId: home.id, amountCents: 5000 }), row({ categoryId: home.id, amountCents: 6000, occurredAt: at("2026-07-28") })];
    expect(buildGoals(rows, [home], TODAY)[0]).toMatchObject({ spentCents: 5000, plannedCents: 6000, level: GoalLevel.WILL_PASS });
  });
  it("suggests from complete months that had spending", () => {
    const rows = [row({ categoryId: "c", amountCents: 1000, occurredAt: at("2026-06-10") }), row({ categoryId: "c", amountCents: 3000, occurredAt: at("2026-05-10") }), row({ categoryId: "c", amountCents: 9000 })];
    expect(averageSpending(rows, "c", "2026-07")).toBe(2000);
    expect(averageSpending([], "c", "2026-07")).toBe(0);
  });
});
