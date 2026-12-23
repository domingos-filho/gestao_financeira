import { useId, type ReactElement, type ReactNode, cloneElement } from "react";
import { AlertCircle } from "lucide-react";

type ControlProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean };

/** Rotulo, ajuda e erro ligados ao controle para leitores de tela. */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactElement<ControlProps> }) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      {cloneElement(children, { id, "aria-describedby": hint || error ? noteId : undefined, "aria-invalid": Boolean(error) })}
      {(error || hint) && (
        <p id={noteId} className={error ? "text-xs text-danger" : "text-xs text-muted"}>
          {error || hint}
        </p>
      )}
    </div>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded bg-danger-soft px-3 py-2.5 text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
