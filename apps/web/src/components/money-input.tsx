import type { InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { formatMoneyInput, parseMoneyInput } from "@/lib/money";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  cents: number;
  onCentsChange: (cents: number) => void;
};

export function MoneyInput({ cents, onCentsChange, className, ...props }: Props) {
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
        R$
      </span>
      <input
        {...props}
        inputMode="numeric"
        autoComplete="off"
        placeholder="0,00"
        value={formatMoneyInput(cents)}
        onChange={(event) => onCentsChange(parseMoneyInput(event.target.value))}
        className={cn("field pl-10 font-bold", className)}
      />
    </div>
  );
}
