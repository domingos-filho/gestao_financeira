import { descriptionKey, TransactionType, type CategoryDto, type HiddenDescriptionDto } from "@gf/shared";
import type { RecurringExpenseLocal, TransactionLocal } from "./db";

export type DescriptionOption = { key: string; text: string; categoryId: string | null; uses: number; lastAt: string };

/**
 * A lista se forma sozinha com o que a familia ja escreveu, as mais usadas primeiro.
 * Uma descricao excluida so volta se alguem usar de novo. A repeticao automatica de uma
 * conta fixa nao conta como uso, senao ela voltaria todo mes.
 */
export function descriptionOptions(
  data: { transactions: TransactionLocal[]; recurring: RecurringExpenseLocal[]; categories: CategoryDto[]; hidden: HiddenDescriptionDto[] },
  type: TransactionType
): DescriptionOption[] {
  // Sem descricao, o lancamento recebe o nome da categoria: isso nao foi escrito por ninguem.
  const automatic = new Set(data.categories.map((category) => descriptionKey(category.name)));
  const hiddenAt = new Map(data.hidden.map((entry) => [entry.key, entry.hiddenAt]));
  const typed = [
    ...data.transactions.filter((row) => row.type === type && !row.recurringExpenseId && (row.installmentNumber ?? 1) === 1),
    ...(type === TransactionType.EXPENSE ? data.recurring : [])
  ];
  const options = new Map<string, DescriptionOption>();
  for (const { description, categoryId, createdAt } of typed) {
    const key = descriptionKey(description);
    if (automatic.has(key)) continue;
    const known = options.get(key);
    const newest = !known || createdAt > known.lastAt;
    options.set(key, {
      key,
      text: newest ? description : known.text,
      categoryId: newest ? categoryId : known.categoryId,
      uses: (known?.uses ?? 0) + 1,
      lastAt: newest ? createdAt : known.lastAt
    });
  }
  return [...options.values()]
    .filter((option) => option.lastAt > (hiddenAt.get(option.key) ?? ""))
    .sort((a, b) => b.uses - a.uses || b.lastAt.localeCompare(a.lastAt));
}
