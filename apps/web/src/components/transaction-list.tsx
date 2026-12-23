import { TransactionType, type CategoryDto } from "@gf/shared";
import { Repeat } from "lucide-react";
import { formatDayHeading } from "@/lib/date";
import type { TransactionLocal } from "@/lib/db";
import { groupByDay, signedAmount } from "@/lib/finance";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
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

function Row({ row, category }: { row: TransactionLocal; category?: CategoryDto }) {
  const { canEdit, openTransaction } = useWallet();
  const content = (
    <>
      <CategoryIcon icon={category?.icon} color={category?.color} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base leading-snug">{row.description}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <span className="truncate">{category?.name ?? "Sem categoria"}</span>
          {row.recurringExpenseId && (
            <>
              <Repeat className="h-3 w-3 shrink-0" aria-hidden />
              <span className="shrink-0">fixa</span>
            </>
          )}
          {row.installmentId && <span className="shrink-0">· {row.installmentNumber} de {row.installmentCount}</span>}
          {row.serverSeq === null && <span className="shrink-0">· a enviar</span>}
        </span>
      </span>
      <Amount row={row} />
    </>
  );
  const className = "flex w-full items-center gap-3 px-4 py-2.5 text-left sm:px-5";
  return canEdit ? (
    <button type="button" onClick={() => openTransaction(row)} className={cn(className, "transition-colors duration-150 hover:bg-well focus-visible:-outline-offset-2")}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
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
