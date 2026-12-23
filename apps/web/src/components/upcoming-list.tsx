import type { CategoryDto } from "@gf/shared";
import { formatShortDay } from "@/lib/date";
import type { UpcomingItem } from "@/lib/forecast";
import { formatMoney } from "@/lib/money";
import { CategoryIcon } from "./category-icon";

export function UpcomingList({ items, categories, onOpen }: { items: UpcomingItem[]; categories: CategoryDto[]; onOpen?: (item: UpcomingItem) => void }) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  return (
    <ul>
      {items.map((item) => {
        const category = byId.get(item.categoryId ?? "");
        const kind = item.rule ? "Conta fixa" : item.row?.installmentId ? `Parcela ${item.row.installmentNumber} de ${item.row.installmentCount}` : category?.name ?? "Sem categoria";
        const content = (
          <>
            <CategoryIcon icon={category?.icon} color={category?.color} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base leading-snug">{item.description}</span>
              <span className="text-xs text-muted">
                {formatShortDay(item.occurredAt)} · {kind}
              </span>
            </span>
            <span className="whitespace-nowrap font-bold">{formatMoney(item.amountCents)}</span>
          </>
        );
        const className = "flex w-full items-center gap-3 px-4 py-2.5 text-left sm:px-5";
        return (
          <li key={item.key}>
            {onOpen ? (
              <button type="button" onClick={() => onOpen(item)} className={`${className} hover:bg-well focus-visible:-outline-offset-2`}>
                {content}
              </button>
            ) : (
              <div className={className}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
