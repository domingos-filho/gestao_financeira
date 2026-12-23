import { TransactionType } from "@gf/shared";
import type { TransactionLocal } from "./db";
import { toDateInput } from "./date";

type Amount = Pick<TransactionLocal, "type" | "amountCents">;

export const signedAmount = ({ type, amountCents }: Amount) =>
  type === TransactionType.INCOME ? amountCents : type === TransactionType.EXPENSE ? -amountCents : 0;

export const sumSigned = (rows: Amount[]) => rows.reduce((total, row) => total + signedAmount(row), 0);

export function groupByDay(rows: TransactionLocal[]) {
  const days = new Map<string, TransactionLocal[]>();
  for (const row of [...rows].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt))) {
    const day = toDateInput(row.occurredAt);
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  return [...days].map(([day, items]) => ({ day, items, total: sumSigned(items) }));
}
