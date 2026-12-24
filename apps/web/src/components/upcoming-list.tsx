import type { CategoryDto } from "@gf/shared";
import { formatShortDay } from "@/lib/date";
import { paymentStatus, type UpcomingItem } from "@/lib/forecast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { CategoryIcon } from "./category-icon";
import { PayButton } from "./pay-button";

function When({ item }: { item: UpcomingItem }) {
  const status = item.row && paymentStatus(item.row);
  if (status === "overdue") return <span className="font-bold text-danger">Venceu {formatShortDay(item.occurredAt)}</span>;
  if (status === "today") return <span className="font-bold text-warn">Vence hoje</span>;
  return <>{formatShortDay(item.occurredAt)}</>;
}

export function UpcomingList({ items, categories, onOpen, canPay = false }: { items: UpcomingItem[]; categories: CategoryDto[]; onOpen?: (item: UpcomingItem) => void; canPay?: boolean }) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return (
    <ul>
      {items.map((item) => {
        const category = byId.get(item.categoryId ?? "");
        const kind = item.rule || item.row?.recurringExpenseId ? "Conta fixa" : item.row?.installmentId ? `Parcela ${item.row.installmentNumber} de ${item.row.installmentCount}` : category?.name ?? "Sem categoria";
        const pays = canPay && item.row;
        const content = (
          <>
            <CategoryIcon icon={category?.icon} color={category?.color} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base leading-snug">{item.description}</span>
              <span className="block truncate text-xs text-muted">
                {pays && <strong className="mr-2 text-sm text-ink sm:hidden">{formatMoney(item.amountCents)}</strong>}
                <When item={item} /> · {kind}
              </span>
            </span>
            <span className={cn("whitespace-nowrap font-bold", pays && "hidden sm:inline")}>{formatMoney(item.amountCents)}</span>
          </>
        );
        const className = cn("flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left sm:pl-5", pays ? "pr-3" : "pr-4 sm:pr-5");
        return (
          <li key={item.key} className={cn("flex items-center", pays && "pr-4 sm:pr-5")}>
            {onOpen ? (
              <button type="button" onClick={() => onOpen(item)} className={cn(className, "hover:bg-well focus-visible:-outline-offset-2")}>
                {content}
              </button>
            ) : (
              <div className={className}>{content}</div>
            )}
            {pays && <PayButton row={pays} />}
          </li>
        );
      })}
    </ul>
  );
}
