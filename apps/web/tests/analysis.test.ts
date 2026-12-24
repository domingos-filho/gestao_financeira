import { TransactionType } from "@gf/shared";
import { describe, expect, it } from "vitest";
import { analyzeMonth, buildInsights, monthlyTotals, NO_CATEGORY } from "../src/lib/analysis";
import { category, row } from "./helpers";

const TODAY = "2026-07-15";
const at = (day: string) => `${day}T12:00:00.000Z`;
const market = category({ name: "Mercado" });
const home = category({ name: "Casa" });
const spend = (day: string, reais: number, changes: Parameters<typeof row>[0] = {}) => row({ occurredAt: at(day), amountCents: reais * 100, categoryId: market.id, ...changes });
const analyze = (rows: ReturnType<typeof row>[], month = "2026-07") => analyzeMonth(rows, [market, home], month, TODAY);
const titles = (rows: ReturnType<typeof row>[], month?: string) => buildInsights(analyze(rows, month)).map((insight) => insight.title.replace(/\s/g, " "));

describe("analise do mes", () => {
  it("compares the running month with the same days of the previous one", () => {
    const rows = [spend("2026-07-10", 300), spend("2026-07-20", 90), spend("2026-06-15", 100), spend("2026-06-16", 500)];
    expect(analyze(rows)).toMatchObject({ totalCents: 30000, previousCents: 10000, laterCents: 9000, previousLabel: "o mesmo período de junho" });
    expect(analyze(rows, "2026-06")).toMatchObject({ totalCents: 60000, previousCents: 0, laterCents: 0, previousLabel: "maio" });
  });
  it("splits by category, unpaid included, income and transfers out", () => {
    const { categories, top } = analyze([spend("2026-07-01", 300, { paidAt: at("2026-07-01") }), spend("2026-07-02", 100, { categoryId: null }), spend("2026-07-02", 900, { type: TransactionType.INCOME }), spend("2026-07-02", 900, { type: TransactionType.TRANSFER })]);
    expect(categories.map(({ id, share }) => [id, share])).toEqual([[market.id, 75], [NO_CATEGORY, 25]]);
    expect(top.map((entry) => entry.amountCents)).toEqual([30000, 10000]);
  });
  it("averages only closed months with spending and keeps older months reachable", () => {
    const rows = [spend("2026-07-10", 900), spend("2026-06-10", 100), spend("2026-04-10", 300), spend("2025-10-10", 70)];
    const recent = monthlyTotals(rows, "2026-07", TODAY);
    expect(recent.months.map((entry) => entry.totalCents / 100)).toEqual([0, 0, 300, 0, 100, 900]);
    expect(recent.averageCents).toBe(20000);
    expect(monthlyTotals(rows, "2025-10", TODAY).months.at(-1)).toEqual({ month: "2025-10", totalCents: 7000 });
  });
});

describe("frases da analise", () => {
  it("points out what rose and what fell, ignoring small changes", () => {
    expect(titles([spend("2026-07-01", 300), spend("2026-06-01", 200), spend("2026-07-01", 100, { categoryId: home.id }), spend("2026-06-01", 200, { categoryId: home.id })])).toEqual(expect.arrayContaining(["Mercado: R$ 100,00 a mais", "Casa: R$ 100,00 a menos"]));
    expect(titles([spend("2026-07-01", 1010), spend("2026-06-01", 1000)])).toEqual([]);
  });
  it("shows a category that stopped being used as a drop", () => {
    expect(titles([spend("2026-07-01", 100), spend("2026-06-01", 100), spend("2026-06-01", 80, { categoryId: home.id })])).toContain("Casa: R$ 80,00 a menos");
  });
  it("warns first when spending passes income", () => {
    expect(titles([spend("2026-07-01", 1000, { type: TransactionType.INCOME }), spend("2026-07-02", 1200)])).toEqual(["Os gastos passaram do que entrou em R$ 200,00"]);
    expect(titles([spend("2026-07-01", 1000, { type: TransactionType.INCOME }), spend("2026-07-02", 620)])).toEqual(["De cada R$ 100 que entraram, R$ 62 viraram gasto"]);
  });
  it("finds commitments and habits, not automatic names", () => {
    const rows = [spend("2026-07-01", 300, { recurringExpenseId: "r", description: "Luz" }), ...[1, 2, 3].map((day) => spend(`2026-07-0${day}`, 20, { description: "Padaria" })), ...[1, 2, 3].map((day) => spend(`2026-07-0${day}`, 80, { description: "Mercado" }))];
    expect(titles(rows)).toEqual(["Contas fixas e parcelas: 50% dos gastos", "Padaria: 3 vezes, R$ 60,00"]);
  });
  it("says nothing without spending, and never more than four things", () => {
    expect(titles([])).toEqual([]);
    const busy = [spend("2026-07-01", 100, { type: TransactionType.INCOME }), spend("2026-07-01", 900), spend("2026-06-01", 100), spend("2026-07-01", 100, { categoryId: home.id, installmentId: "x" }), spend("2026-06-01", 300, { categoryId: home.id }), ...[1, 2, 3].map((day) => spend(`2026-07-0${day}`, 20, { description: "Padaria" }))];
    expect(titles(busy)).toHaveLength(4);
  });
});
