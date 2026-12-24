import { useEffect, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api";
import { disableNotifications, enableNotifications, notificationState, type NotificationState } from "@/lib/notifications";
import { Button } from "./ui/button";
import { FormError } from "./ui/field";

const TEXT: Record<NotificationState, string> = {
  off: "Receba um aviso neste aparelho quando uma conta estiver para vencer ou atrasada, e quando alguém chegar perto de uma meta ou passar dela.",
  on: "Este aparelho recebe os avisos de contas e de metas.",
  denied: "As notificações estão bloqueadas para o UniConta. Libere nos ajustes do aparelho e volte aqui.",
  install: "No iPhone, primeiro adicione o app: toque em Compartilhar e em Adicionar à Tela de Início. Depois abra por lá e ative aqui.",
  unsupported: "Este navegador não recebe notificações. Os avisos continuam aparecendo dentro do app."
};

export function NotificationToggle() {
  const [state, setState] = useState<NotificationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void notificationState().then(setState, () => setState("unsupported"));
  }, []);
  if (!state) return null;

  const run = async (work: () => Promise<NotificationState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await work());
    } catch (reason) {
      setError(reason instanceof ApiError ? errorMessage(reason) : "Este aparelho não conseguiu ativar as notificações. Tente de novo em instantes.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-muted">{TEXT[state]}</p>
      {state === "off" && <Button busy={busy} onClick={() => void run(enableNotifications)}>Ativar avisos</Button>}
      {state === "on" && <Button variant="outline" busy={busy} onClick={() => void run(disableNotifications)}>Desativar avisos</Button>}
      <FormError>{error}</FormError>
    </div>
  );
}
