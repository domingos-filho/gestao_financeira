import { shiftMonthKey } from "@gf/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatMonth } from "@/lib/date";

export function MonthPicker({ month, onChange, max }: { month: string; onChange: (month: string) => void; max?: string }) {
  const move = (offset: number) => onChange(shiftMonthKey(month, offset) ?? month);
  const button = "grid h-11 w-11 place-items-center rounded hover:bg-well disabled:opacity-40";
  return (
    <div className="flex items-center rounded bg-sheet">
      <button type="button" onClick={() => move(-1)} aria-label="Mês anterior" className={button}>
        <ChevronLeft className="h-5 w-5" aria-hidden />
      </button>
      <span aria-live="polite" className="min-w-[9rem] text-center font-bold">
        {formatMonth(month)}
      </span>
      <button type="button" onClick={() => move(1)} disabled={max !== undefined && month >= max} aria-label="Próximo mês" className={button}>
        <ChevronRight className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}
