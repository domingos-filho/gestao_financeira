import { TransactionType } from "@gf/shared";
import { describe, expect, it } from "vitest";
import { legacyPaidAt } from "../src/lib/db";
import { descriptionOptions } from "../src/lib/descriptions";
import { category, row, WALLET } from "./helpers";

const at = (day: string) => `${day}T12:00:00.000Z`;
const market = category({ name: "Mercado" });
const list = (transactions: ReturnType<typeof row>[], hidden: { key: string; hiddenAt: string }[] = [], type = TransactionType.EXPENSE) =>
  descriptionOptions({ transactions, recurring: [], categories: [market], hidden: hidden.map((entry) => ({ walletId: WALLET, ...entry })) }, type).map((option) => option.text);

describe("lista de descricoes", () => {
  it("joins spellings, puts the most used first and skips automatic names", () => {
    const rows = [row({ description: "padaria" }), row({ description: "Feira" }), row({ description: "Padaria", createdAt: at("2026-07-11") }), row({ description: "Mercado" }), row({ description: "Salário", type: TransactionType.INCOME })];
    expect(list(rows)).toEqual(["Padaria", "Feira"]);
    expect(list(rows, [], TransactionType.INCOME)).toEqual(["Salário"]);
  });
  it("counts a purchase once, not once per installment, and ignores automatic repeats", () => {
    const parts = [1, 2, 3].map((number) => row({ description: "TV", installmentId: "tv", installmentNumber: number, installmentCount: 3 }));
    expect(list([...parts, row({ description: "Feira" }), row({ description: "Feira" }), row({ description: "Luz", recurringExpenseId: "r", recurringMonth: "2026-07" })])).toEqual(["Feira", "TV"]);
  });
  it("brings a removed description back only when it is used again", () => {
    const hidden = [{ key: "feira", hiddenAt: at("2026-07-15") }];
    expect(list([row()], hidden)).toEqual([]);
    expect(list([row(), row({ createdAt: at("2026-07-16") })], hidden)).toEqual(["Feira"]);
  });
});

describe("lancamentos anteriores ao controle de pagamento", () => {
  it("asks to confirm only this month's bills", () => {
    const paid = (changes: Parameters<typeof row>[0]) => Boolean(legacyPaidAt(row(changes), "2026-07-15"));
    expect(paid({})).toBe(true);
    expect(paid({ occurredAt: at("2026-07-20") })).toBe(false);
    expect(paid({ recurringExpenseId: "r" })).toBe(false);
    expect(paid({ recurringExpenseId: "r", occurredAt: at("2026-06-10") })).toBe(true);
    expect(paid({ type: TransactionType.INCOME })).toBe(false);
  });
});
