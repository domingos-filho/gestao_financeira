import { TransactionType, type CategoryDto } from "@gf/shared";
import { Repeat } from "lucide-react";
import { formatDayHeading, formatShortDay, toDateInput } from "@/lib/date";
import type { TransactionLocal } from "@/lib/db";
import { groupByDay, signedAmount } from "@/lib/finance";
import { paymentStatus } from "@/lib/forecast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
import { PayButton } from "./pay-button";
import { useWallet } from "./wallet-layout";

/** Receita em verde com "+". Despesa em tinta normal: gastar nao e erro, entao nao grita em vermelho. */
export function Amount({ row, className }: { row: Pick<TransactionLocal, "type" | "amountCents">; className?: string }) {
  const signed = signedAmount(row);
  return (
    <span className={cn("whitespace-nowrap font-bold", signed > 0 && "text-income", className)}>
      {signed > 0 && "+"}
      {formatMoney(row.type === TransactionType.TRANSFER ? row.amountCents : signed)}
    </span>
  );
}

/** Compra paga no proprio dia nao precisa dizer nada. */
function Payment({ row }: { row: TransactionLocal }) {
  const status = paymentStatus(row);
  if (status === "overdue") return <span className="shrink-0 font-bold text-danger">atrasado</span>;
  if (status === "today") return <span className="shrink-0 font-bold text-warn">vence hoje</span>;
  if (status === "due") return <span className="shrink-0">a pagar</span>;
  const isBill = row.recurringExpenseId || row.installmentId;
  if (!row.paidAt || (!isBill && toDateInput(row.paidAt) === toDateInput(row.occurredAt))) return null;
  return <span className="shrink-0">pago em {formatShortDay(row.paidAt)}</span>;
}

function Row({ row, category }: { row: TransactionLocal; category?: CategoryDto }) {
  const { canEdit, openTransaction } = useWallet();
  const pays = canEdit && row.type === TransactionType.EXPENSE && !row.paidAt;
  const content = (
    <>
      <CategoryIcon icon={category?.icon} color={category?.color} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base leading-snug">{row.description}</span>
        <span className="flex items-center gap-2 overflow-hidden whitespace-nowrap text-xs text-muted">
          {pays && <Amount row={row} className="shrink-0 text-sm text-ink sm:hidden" />}
          {/* O que importa vem primeiro: se faltar espaco, quem encolhe e a categoria, que ja tem o icone. */}
          <Payment row={row} />
          {row.recurringExpenseId && (
            <span className="flex shrink-0 items-center gap-1">
              <Repeat className="h-3 w-3" aria-hidden />
              fixa
            </span>
          )}
          {row.installmentId && <span className="min-w-6 truncate">{row.installmentNumber}/{row.installmentCount}</span>}
          {row.serverSeq === null && <span className="shrink-0">a enviar</span>}
          <span className="min-w-0 truncate">{category?.name ?? "Sem categoria"}</span>
        </span>
      </span>
      <Amount row={row} className={pays ? "hidden sm:inline" : undefined} />
    </>
  );
  const className = cn("flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left sm:pl-5", pays ? "pr-3" : "pr-4 sm:pr-5");
  if (!canEdit) return <div className={className}>{content}</div>;
  return (
    <div className={cn("flex items-center", pays && "pr-4 sm:pr-5")}>
      <button type="button" onClick={() => openTransaction(row)} className={cn(className, "transition-colors duration-150 hover:bg-well focus-visible:-outline-offset-2")}>
        {content}
      </button>
      {pays && <PayButton row={row} />}
    </div>
  );
}

export function TransactionList({ rows, categories, showTotals = true }: { rows: TransactionLocal[]; categories: CategoryDto[]; showTotals?: boolean }) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return (
    <div>
      {groupByDay(rows).map(({ day, items, total }) => (
        <section key={day} aria-label={formatDayHeading(day)} className="border-t border-line first:border-t-0">
          <h3 className="flex justify-between gap-4 px-4 pb-1 pt-3 text-xs text-muted sm:px-5">
            <span className="font-bold">{formatDayHeading(day)}</span>
            {showTotals && items.length > 1 && <span>{formatMoney(total)}</span>}
          </h3>
          <ul>
            {items.map((row) => (
              <li key={row.id}>
                <Row row={row} category={row.categoryId ? byId.get(row.categoryId) : undefined} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
