import { useId } from "react";
import { cn } from "@/lib/utils";

type Props<T extends string> = {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  className?: string;
};

export function Segmented<T extends string>({ label, value, onChange, options, className }: Props<T>) {
  const name = useId();
  return (
    <fieldset className={cn("flex rounded bg-well p-1", className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-sm px-1 sm:px-3 text-muted transition-colors duration-150 hover:text-ink has-[:checked]:bg-raised has-[:checked]:font-bold has-[:checked]:text-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-action"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
