import { X } from "lucide-react";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { Button } from "./button";

type SheetProps = {
  title: string;
  onClose: () => void;
  onSubmit?: () => void;
  footer?: ReactNode;
  children: ReactNode;
};

/** <dialog> nativo: foco preso, Esc e fundo inerte vem do navegador, sem script nem estilo embutido. */
export function Sheet({ title, onClose, onSubmit, footer, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit?.();
  };

  return (
    <dialog
      ref={ref}
      className="sheet-dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <form onSubmit={submit} noValidate className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-line pb-2 pl-5 pr-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h2 className="text-lg font-bold">{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5">
          <div className="grid gap-5">{children}</div>
        </div>
        {footer && (
          <footer className="flex items-center gap-3 border-t border-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>
        )}
      </form>
    </dialog>
  );
}
