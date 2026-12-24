import { buildRecurringOccurrenceIso, isRecurringExpenseActiveForMonth, shiftMonthKey, TransactionType } from "@gf/shared";
import type { RecurringExpenseLocal, TransactionLocal } from "./db";
import { toDateInput } from "./date";

export type UpcomingItem = {
  key: string;
  occurredAt: string;
  description: string;
  amountCents: number;
  categoryId: string | null;
  /** Ausente quando a conta fixa ainda nao foi lancada naquele mes. */
  row?: TransactionLocal;
  rule?: RecurringExpenseLocal;
};
export type ForecastMonth = { month: string; items: UpcomingItem[]; totalCents: number };

const toItem = (row: TransactionLocal): UpcomingItem => ({ key: row.id, occurredAt: row.occurredAt, description: row.description, amountCents: row.amountCents, categoryId: row.categoryId, row });

export type PaymentStatus = "paid" | "overdue" | "today" | "due";

/** So gasto tem pagamento; receita e transferencia devolvem nulo. */
export function paymentStatus(row: Pick<TransactionLocal, "type" | "occurredAt" | "paidAt">, today = toDateInput()): PaymentStatus | null {
  if (row.type !== TransactionType.EXPENSE) return null;
  if (row.paidAt) return "paid";
  const day = toDateInput(row.occurredAt);
  return day < today ? "overdue" : day === today ? "today" : "due";
}

/** Ficou sem pagar em meses anteriores. */
export const unpaidFromBefore = (rows: TransactionLocal[], today = toDateInput()): UpcomingItem[] =>
  rows
    .filter((row) => paymentStatus(row, today) === "overdue" && row.occurredAt.slice(0, 7) < today.slice(0, 7))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
    .map(toItem);

export const occurrenceKey = (ruleId: string, month: string) => `${ruleId}:${month}`;

/**
 * Tudo que ja se sabe que vai sair e ainda nao foi pago. No mes atual, inclui o que venceu.
 * `removed` traz as ocorrencias que alguem apagou de proposito: elas nao voltam na previsao.
 */
export function forecast(rows: TransactionLocal[], rules: RecurringExpenseLocal[], removed: ReadonlySet<string>, months = 6, today = toDateInput()): ForecastMonth[] {
  const first = today.slice(0, 7);
  const launched = new Set(rows.flatMap((row) => (row.recurringExpenseId && row.recurringMonth ? [occurrenceKey(row.recurringExpenseId, row.recurringMonth)] : [])));
  const byRule = new Map(rules.map((rule) => [rule.id, rule]));
  return Array.from({ length: months }, (_, index) => {
    const month = shiftMonthKey(first, index) ?? first;
    const items: UpcomingItem[] = rows
      .filter((row) => row.type === TransactionType.EXPENSE && row.occurredAt.startsWith(month) && !row.paidAt)
      .map((row) => ({ ...toItem(row), rule: byRule.get(row.recurringExpenseId ?? "") }));
    for (const rule of rules) {
      const key = occurrenceKey(rule.id, month);
      if (launched.has(key) || removed.has(key) || !isRecurringExpenseActiveForMonth({ startMonth: rule.startMonth, archivedAt: rule.archivedAt, monthKey: month })) continue;
      const occurredAt = buildRecurringOccurrenceIso(month, rule.dayOfMonth);
      if (toDateInput(occurredAt) <= today) continue;
      items.push({ key, occurredAt, description: rule.description, amountCents: rule.amountCents, categoryId: rule.categoryId, rule });
    }
    items.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.description.localeCompare(b.description));
    return { month, items, totalCents: items.reduce((sum, item) => sum + item.amountCents, 0) };
  });
}

export type InstallmentPlan = { id: string; next: TransactionLocal; left: number; count: number; remainingCents: number; lastAt: string };

/** Compras parceladas com alguma parcela a pagar. */
export function openInstallments(rows: TransactionLocal[]): InstallmentPlan[] {
  const plans = new Map<string, TransactionLocal[]>();
  for (const row of rows) {
    if (row.installmentId && !row.paidAt) plans.set(row.installmentId, [...(plans.get(row.installmentId) ?? []), row]);
  }
  return [...plans].flatMap(([id, unpaid]) => {
    const sorted = unpaid.sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
    const next = sorted[0];
    const last = sorted[sorted.length - 1];
    if (!next || !last) return [];
    return [{ id, next, left: sorted.length, count: next.installmentCount ?? sorted.length, remainingCents: sorted.reduce((sum, row) => sum + row.amountCents, 0), lastAt: last.occurredAt }];
  }).sort((a, b) => a.lastAt.localeCompare(b.lastAt));
}

/** Resumo do mes atual. "Saiu" e o que foi pago; "Livre" ja desconta o que falta pagar. */
export function monthSummary(rows: TransactionLocal[], today = toDateInput()) {
  const month = today.slice(0, 7);
  let income = 0;
  let spent = 0;
  let planned = 0;
  for (const row of rows) {
    if (!row.occurredAt.startsWith(month)) continue;
    if (row.type === TransactionType.INCOME) income += row.amountCents;
    else if (row.type === TransactionType.EXPENSE && row.paidAt) spent += row.amountCents;
    else if (row.type === TransactionType.EXPENSE) planned += row.amountCents;
  }
  return { income, spent, planned, free: income - spent - planned };
}
