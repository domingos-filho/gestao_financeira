import { CategoryType, GoalLevel, goalLevel, shiftMonthKey, TransactionType, type CategoryDto } from "@gf/shared";
import type { TransactionLocal } from "./db";
import { toDateInput } from "./date";

export type CategoryMonth = { category: CategoryDto; spentCents: number; plannedCents: number };
export type Goal = CategoryMonth & { limitCents: number; level: GoalLevel };

/** Gasto do mes por categoria: o que ja saiu e o que ainda tem data para sair. */
export function spendingByCategory(rows: TransactionLocal[], categories: CategoryDto[], today = toDateInput()): CategoryMonth[] {
  const month = today.slice(0, 7);
  const totals = new Map<string, { spentCents: number; plannedCents: number }>();
  for (const row of rows) {
    if (row.type !== TransactionType.EXPENSE || !row.categoryId || !row.occurredAt.startsWith(month)) continue;
    const total = totals.get(row.categoryId) ?? { spentCents: 0, plannedCents: 0 };
    if (toDateInput(row.occurredAt) <= today) total.spentCents += row.amountCents;
    else total.plannedCents += row.amountCents;
    totals.set(row.categoryId, total);
  }
  return categories
    .filter((category) => category.type === CategoryType.EXPENSE && !category.archivedAt)
    .map((category) => ({ category, ...(totals.get(category.id) ?? { spentCents: 0, plannedCents: 0 }) }));
}

const used = (goal: Goal) => (goal.spentCents + goal.plannedCents) / goal.limitCents;

/** As que pedem atencao primeiro. */
export function buildGoals(rows: TransactionLocal[], categories: CategoryDto[], today?: string): Goal[] {
  return spendingByCategory(rows, categories, today)
    .flatMap((entry) => {
      const limitCents = entry.category.monthlyLimitCents;
      return limitCents ? [{ ...entry, limitCents, level: goalLevel({ ...entry, limitCents }) }] : [];
    })
    .sort((a, b) => b.level - a.level || used(b) - used(a));
}

/** Media dos ultimos meses completos com gasto: um ponto de partida realista para a meta. */
export function averageSpending(rows: TransactionLocal[], categoryId: string, month: string, months = 3) {
  const totals = Array.from({ length: months }, (_, index) => shiftMonthKey(month, -index - 1))
    .map((key) => rows.reduce((sum, row) => (key && row.type === TransactionType.EXPENSE && row.categoryId === categoryId && row.occurredAt.startsWith(key) ? sum + row.amountCents : sum), 0))
    .filter((total) => total > 0);
  return totals.length ? Math.round(totals.reduce((sum, total) => sum + total, 0) / totals.length) : 0;
}
