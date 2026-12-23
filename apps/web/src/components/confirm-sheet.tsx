import { useState, type ReactNode } from "react";
import { errorMessage } from "@/lib/api";
import { Button } from "./ui/button";
import { FormError } from "./ui/field";
import { Sheet } from "./ui/sheet";

type Props = { title: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void; children: ReactNode };

/** So para o que nao tem volta. O que da para desfazer usa o aviso com "Desfazer". */
export function ConfirmSheet({ title, action, onConfirm, onClose, children }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={title}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button type="submit" variant="danger" busy={busy}>
            {action}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </>
      }
    >
      {children}
      <FormError>{error}</FormError>
    </Sheet>
  );
}
