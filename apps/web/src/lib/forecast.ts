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

export const occurrenceKey = (ruleId: string, month: string) => `${ruleId}:${month}`;

/**
 * Tudo que ja se sabe que vai sair. No mes atual, so o que falta.
 * `removed` traz as ocorrencias que alguem apagou de proposito: elas nao voltam na previsao.
 */
export function forecast(rows: TransactionLocal[], rules: RecurringExpenseLocal[], removed: ReadonlySet<string>, months = 6, today = toDateInput()): ForecastMonth[] {
  const first = today.slice(0, 7);
  const launched = new Set(rows.flatMap((row) => (row.recurringExpenseId && row.recurringMonth ? [occurrenceKey(row.recurringExpenseId, row.recurringMonth)] : [])));
  const byRule = new Map(rules.map((rule) => [rule.id, rule]));
  return Array.from({ length: months }, (_, index) => {
    const month = shiftMonthKey(first, index) ?? first;
    const items: UpcomingItem[] = rows
      .filter((row) => row.type === TransactionType.EXPENSE && row.occurredAt.startsWith(month) && toDateInput(row.occurredAt) > today)
      .map((row) => ({ key: row.id, occurredAt: row.occurredAt, description: row.description, amountCents: row.amountCents, categoryId: row.categoryId, row, rule: byRule.get(row.recurringExpenseId ?? "") }));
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

/** Compras parceladas com alguma parcela por vir. */
export function openInstallments(rows: TransactionLocal[], today = toDateInput()): InstallmentPlan[] {
  const plans = new Map<string, TransactionLocal[]>();
  for (const row of rows) {
    if (row.installmentId && toDateInput(row.occurredAt) > today) plans.set(row.installmentId, [...(plans.get(row.installmentId) ?? []), row]);
  }
  return [...plans].flatMap(([id, future]) => {
    const sorted = future.sort((a, b) => (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0));
    const next = sorted[0];
    const last = sorted[sorted.length - 1];
    if (!next || !last) return [];
    return [{ id, next, left: sorted.length, count: next.installmentCount ?? sorted.length, remainingCents: sorted.reduce((sum, row) => sum + row.amountCents, 0), lastAt: last.occurredAt }];
  }).sort((a, b) => a.lastAt.localeCompare(b.lastAt));
}

/** Resumo do mes atual. "Livre" ja desconta o que ainda vai sair. */
export function monthSummary(rows: TransactionLocal[], today = toDateInput()) {
  const month = today.slice(0, 7);
  let income = 0;
  let spent = 0;
  let planned = 0;
  for (const row of rows) {
    if (!row.occurredAt.startsWith(month)) continue;
    if (row.type === TransactionType.INCOME) income += row.amountCents;
    else if (row.type === TransactionType.EXPENSE && toDateInput(row.occurredAt) <= today) spent += row.amountCents;
    else if (row.type === TransactionType.EXPENSE) planned += row.amountCents;
  }
  return { income, spent, planned, free: income - spent - planned };
}
