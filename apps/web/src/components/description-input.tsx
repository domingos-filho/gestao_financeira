import { descriptionKey, MAX_DESCRIPTION_LENGTH } from "@gf/shared";
import { ChevronDown, X } from "lucide-react";
import { useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import type { DescriptionOption } from "@/lib/descriptions";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  options: DescriptionOption[];
  onValueChange: (text: string) => void;
  onPick: (option: DescriptionOption) => void;
  onRemove: (option: DescriptionOption) => void;
};

/** Campo livre com a lista do que ja foi escrito. Cada item pode ser escolhido ou excluido ali mesmo. */
export function DescriptionInput({ value, options, onValueChange, onPick, onRemove, ...props }: Props) {
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const query = descriptionKey(filter);
  const found = options.filter((option) => option.key.includes(query) && option.key !== query);
  const visible = open && found.length > 0;

  const show = (text: string) => {
    setFilter(text);
    setOpen(true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && visible) {
      // Fecha so a lista, nao o formulario.
      event.preventDefault();
      event.stopPropagation();
      input.current?.focus();
      setOpen(false);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (!visible) return show("");
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("[data-option]") ?? [])];
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (event.key === "ArrowDown" ? 1 : -1);
    (items[next] ?? (next < 0 ? input.current : items[items.length - 1]))?.focus();
  };

  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <input
        {...props}
        ref={input}
        className="field pr-12"
        value={value}
        maxLength={MAX_DESCRIPTION_LENGTH}
        autoComplete="off"
        onChange={(event) => {
          onValueChange(event.target.value);
          show(event.target.value);
        }}
      />
      {options.length > 0 && (
        <button
          type="button"
          aria-label="Descrições já usadas"
          aria-expanded={visible}
          aria-controls={listId}
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded text-muted hover:text-ink"
          // Mantem o foco no campo: no iPhone, perder o foco fecharia a lista antes do toque valer.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (visible) return setOpen(false);
            input.current?.focus();
            show("");
          }}
        >
          <ChevronDown className="h-5 w-5" aria-hidden />
        </button>
      )}
      {visible && (
        <ul
          id={listId}
          aria-label="Descrições já usadas"
          className="absolute inset-x-0 top-12 z-10 max-h-60 overflow-y-auto overscroll-contain rounded border border-control bg-sheet py-1 shadow-lg"
          onMouseDown={(event) => event.preventDefault()}
        >
          {found.map((option) => (
            <li key={option.key} className="flex items-center">
              <button
                type="button"
                data-option
                className="min-h-11 min-w-0 flex-1 truncate px-3 text-left text-base hover:bg-well focus-visible:-outline-offset-2"
                onClick={() => {
                  onPick(option);
                  setOpen(false);
                }}
              >
                {option.text}
              </button>
              <button
                type="button"
                aria-label={`Excluir ${option.text} da lista`}
                className="flex h-11 w-11 shrink-0 items-center justify-center text-muted hover:bg-danger-soft hover:text-danger focus-visible:-outline-offset-2"
                onClick={() => {
                  onRemove(option);
                  input.current?.focus();
                }}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
