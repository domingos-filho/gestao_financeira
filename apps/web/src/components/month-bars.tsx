import { formatMonth } from "@/lib/date";
import { formatMoney, formatMoneyCompact } from "@/lib/money";

/** Seis meses lado a lado. Tocar em uma barra escolhe o mes. */
export function MonthBars({ label, months, selected, onSelect }: { label: string; months: { month: string; totalCents: number }[]; selected?: string; onSelect: (month: string) => void }) {
  const highest = Math.max(1, ...months.map((entry) => entry.totalCents));
  return (
    <div role="group" aria-label={label} className="grid grid-cols-6 gap-1 px-3 pt-4 sm:gap-3 sm:px-5">
      {months.map((entry) => {
        const active = entry.month === selected;
        return (
          <button key={entry.month} type="button" aria-pressed={active} aria-label={`${formatMonth(entry.month)}: ${formatMoney(entry.totalCents)}`} onClick={() => onSelect(entry.month)} className="group rounded pb-1 text-center">
            <span className={`block text-xs ${active ? "font-bold" : "text-muted"}`}>{formatMoneyCompact(entry.totalCents)}</span>
            <span className="mt-1 flex h-24 items-end justify-center">
              <span className={`w-full max-w-10 rounded-t-sm transition-colors duration-150 ${active ? "bg-action" : "bg-well group-hover:bg-control"}`} style={{ height: `${Math.max(3, (entry.totalCents / highest) * 100)}%` }} />
            </span>
            <span className={`mt-1.5 block text-xs ${active ? "font-bold text-action" : "text-muted"}`}>{formatMonth(entry.month, "short")}</span>
          </button>
        );
      })}
    </div>
  );
}
