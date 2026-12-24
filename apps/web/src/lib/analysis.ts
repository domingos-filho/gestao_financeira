import { descriptionKey, shiftMonthKey, TransactionType, type CategoryDto } from "@gf/shared";
import { formatMonth, toDateInput } from "./date";
import type { TransactionLocal } from "./db";
import { formatMoney } from "./money";

/** Endereco do filtro para gastos sem categoria. */
export const NO_CATEGORY = "none";

export type CategoryShare = { id: string; name: string; category?: CategoryDto; totalCents: number; previousCents: number; share: number };
export type Insight = { tone: "warn" | "good" | "info"; title: string; detail: string };

// Diferenca pequena nao vira aviso: seria ruido.
const MIN_CHANGE_CENTS = 5000;
const MIN_CHANGE_RATIO = 0.2;

const sum = (rows: Pick<TransactionLocal, "amountCents">[]) => rows.reduce((total, row) => total + row.amountCents, 0);
const percent = (part: number, whole: number) => Math.round((part / whole) * 100);
const isCommitted = (row: TransactionLocal) => Boolean(row.recurringExpenseId || row.installmentId);

/**
 * Vale a data do gasto, pago ou nao. No mes atual conta ate hoje e compara com o mesmo
 * pedaco do mes anterior: comparar meio mes com um mes inteiro sempre pareceria economia.
 */
export function analyzeMonth(rows: TransactionLocal[], categories: CategoryDto[], month: string, today = toDateInput()) {
  const isCurrent = month === today.slice(0, 7);
  const lastDay = isCurrent ? today.slice(8) : "31";
  const within = (type: TransactionType, key: string) =>
    rows.filter((row) => {
      const day = toDateInput(row.occurredAt);
      return row.type === type && day.startsWith(key) && day.slice(8) <= lastDay;
    });
  const previousMonth = shiftMonthKey(month, -1) ?? month;
  const expenses = within(TransactionType.EXPENSE, month);
  const before = within(TransactionType.EXPENSE, previousMonth);
  const totalCents = sum(expenses);

  const byId = new Map(categories.map((category) => [category.id, category]));
  const idOf = (row: TransactionLocal) => (row.categoryId && byId.has(row.categoryId) ? row.categoryId : NO_CATEGORY);
  const shares: CategoryShare[] = [...new Set([...expenses, ...before].map(idOf))]
    .map((id) => {
      const total = sum(expenses.filter((row) => idOf(row) === id));
      return {
        id,
        name: byId.get(id)?.name ?? "Sem categoria",
        category: byId.get(id),
        totalCents: total,
        previousCents: sum(before.filter((row) => idOf(row) === id)),
        share: totalCents ? percent(total, totalCents) : 0
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name));

  return {
    month,
    isCurrent,
    totalCents,
    previousCents: sum(before),
    /** "novembro" ou "o mesmo periodo de novembro". */
    previousLabel: `${isCurrent ? "o mesmo período de " : ""}${formatMonth(previousMonth, "name")}`,
    incomeCents: sum(within(TransactionType.INCOME, month)),
    laterCents: isCurrent ? sum(rows.filter((row) => row.type === TransactionType.EXPENSE && toDateInput(row.occurredAt).startsWith(month) && toDateInput(row.occurredAt) > today)) : 0,
    committedCents: sum(expenses.filter(isCommitted)),
    categories: shares,
    expenses,
    top: [...expenses].sort((a, b) => b.amountCents - a.amountCents || b.occurredAt.localeCompare(a.occurredAt)).slice(0, 5)
  };
}
export type MonthAnalysis = ReturnType<typeof analyzeMonth>;

/** No maximo quatro frases, da mais urgente para a mais informativa. Cada uma sai so de conta feita com os lancamentos. */
export function buildInsights(analysis: MonthAnalysis): Insight[] {
  const { totalCents, incomeCents, previousCents, previousLabel, committedCents, categories, expenses, isCurrent } = analysis;
  if (!totalCents) return [];
  const insights: Insight[] = [];

  if (incomeCents && totalCents > incomeCents) {
    insights.push({ tone: "warn", title: `Os gastos passaram do que entrou em ${formatMoney(totalCents - incomeCents)}`, detail: `Entraram ${formatMoney(incomeCents)} e os gastos somam ${formatMoney(totalCents)}${isCurrent ? " até hoje" : ""}.` });
  }
  if (previousCents) {
    const changed = categories
      .map((entry) => ({ ...entry, change: entry.totalCents - entry.previousCents }))
      .filter((entry) => Math.abs(entry.change) >= MIN_CHANGE_CENTS && Math.abs(entry.change) >= entry.previousCents * MIN_CHANGE_RATIO)
      .sort((a, b) => b.change - a.change);
    const up = changed[0];
    const down = changed[changed.length - 1];
    const detail = (entry: CategoryShare) => `De ${formatMoney(entry.previousCents)} para ${formatMoney(entry.totalCents)}, comparando com ${previousLabel}.`;
    if (up && up.change > 0) insights.push({ tone: "warn", title: `${up.name}: ${formatMoney(up.change)} a mais`, detail: detail(up) });
    if (down && down.change < 0) insights.push({ tone: "good", title: `${down.name}: ${formatMoney(-down.change)} a menos`, detail: detail(down) });
  }
  if (committedCents) {
    const rest = totalCents - committedCents;
    insights.push({
      tone: "info",
      title: `Contas fixas e parcelas: ${percent(committedCents, totalCents)}% dos gastos`,
      detail: rest ? `São ${formatMoney(committedCents)}. Os outros ${formatMoney(rest)} são mais fáceis de ajustar.` : `São ${formatMoney(committedCents)}, tudo já comprometido.`
    });
  }
  const repeated = new Map<string, TransactionLocal[]>();
  // Sem descricao, o lancamento leva o nome da categoria: repetir nao diz nada.
  const names = new Set(categories.map((entry) => descriptionKey(entry.name)));
  for (const row of expenses) {
    const key = descriptionKey(row.description);
    if (!isCommitted(row) && !names.has(key)) repeated.set(key, [...(repeated.get(key) ?? []), row]);
  }
  const habit = [...repeated.values()].filter((group) => group.length >= 3).sort((a, b) => sum(b) - sum(a))[0];
  if (habit) insights.push({ tone: "info", title: `${habit[0]?.description}: ${habit.length} vezes, ${formatMoney(sum(habit))}`, detail: `Média de ${formatMoney(Math.round(sum(habit) / habit.length))} por vez.` });
  const biggest = categories[0];
  if (biggest && biggest.share >= 40 && biggest.share < 100) insights.push({ tone: "info", title: `${biggest.name}: ${biggest.share}% dos gastos`, detail: `São ${formatMoney(biggest.totalCents)} de ${formatMoney(totalCents)}. É onde uma redução pesa mais.` });
  if (incomeCents > totalCents) insights.push({ tone: "good", title: `De cada R$ 100 que entraram, R$ ${percent(totalCents, incomeCents)} viraram gasto`, detail: `${isCurrent ? "Até hoje, a diferença é de" : "Sobraram"} ${formatMoney(incomeCents - totalCents)}.` });
  return insights.slice(0, 4);
}

/** Seis meses. A janela termina no mes atual, ou no escolhido quando ele e mais antigo que isso. */
export function monthlyTotals(rows: TransactionLocal[], selected: string, today = toDateInput()) {
  const current = today.slice(0, 7);
  const end = selected < (shiftMonthKey(current, -5) ?? current) ? selected : current;
  const months = Array.from({ length: 6 }, (_, index) => shiftMonthKey(end, index - 5) ?? end).map((month) => ({
    month,
    totalCents: sum(rows.filter((row) => row.type === TransactionType.EXPENSE && toDateInput(row.occurredAt).startsWith(month) && toDateInput(row.occurredAt) <= today))
  }));
  const closed = months.filter((entry) => entry.month < current && entry.totalCents);
  return { months, averageCents: closed.length ? Math.round(sum(closed.map((entry) => ({ amountCents: entry.totalCents }))) / closed.length) : 0 };
}
