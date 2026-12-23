import { AlertCircle, CheckCircle2, CloudOff, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { parseDate } from "@/lib/date";
import type { SyncOutcome } from "@/lib/sync";
import type { SyncStatus } from "@/lib/sync-engine";
import { cn } from "@/lib/utils";

/** No celular a sincronizacao so aparece quando ha algo a dizer. */
export function SyncNotice({ failed, pendingCount, runSync }: { failed: boolean; pendingCount: number; runSync: () => void }) {
  const online = useOnline();
  if (online && !failed) return null;
  const waiting = pendingCount === 0 ? "" : pendingCount === 1 ? " 1 alteração está salva aqui." : ` ${pendingCount} alterações estão salvas aqui.`;
  const Icon = online ? AlertCircle : CloudOff;
  return (
    <p role="status" className="flex min-h-11 items-center gap-2 bg-warn-soft px-4 text-warn">
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1 py-2">{online ? "Não deu para sincronizar." : "Você está sem internet."}{waiting}</span>
      {online && <button type="button" onClick={runSync} className="h-11 rounded px-2 font-bold underline underline-offset-4">Tentar de novo</button>}
    </p>
  );
}

type SyncIndicatorProps = {
  status: SyncStatus;
  lastSyncAt: string | null;
  lastSyncResult?: SyncOutcome | null;
  pendingCount?: number;
  runSync: () => void;
  compact?: boolean;
};

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function SyncIndicator({ status, lastSyncAt, lastSyncResult, pendingCount = 0, runSync, compact = false }: SyncIndicatorProps) {
  const online = useOnline();
  const result = lastSyncResult ?? (lastSyncAt ? "success" : null);
  const when = parseDate(lastSyncAt ?? undefined)?.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const waiting = pendingCount === 1 ? "1 alteração para enviar" : `${pendingCount} alterações para enviar`;

  const text = !online
    ? "Sem internet"
    : status === "syncing"
      ? "Sincronizando"
      : result === "error"
        ? "Não sincronizou"
        : pendingCount
          ? waiting
          : result === "success"
            ? "Tudo sincronizado"
            : "Ainda não sincronizado";
  const StateIcon = !online ? CloudOff : result === "error" ? AlertCircle : CheckCircle2;

  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <div className="min-w-0" data-sync-result={result ?? "none"}>
        <p className="flex items-center gap-1.5 font-bold">
          <StateIcon className="h-4 w-4 shrink-0" aria-hidden />
          {text}
        </p>
        {!compact && !online && pendingCount > 0 && <p className="mt-0.5">{waiting}</p>}
        {when && <p className="mt-0.5 opacity-80">{when}</p>}
      </div>
      <button
        type="button"
        onClick={runSync}
        disabled={status === "syncing" || !online}
        aria-label="Sincronizar agora"
        className="grid h-9 w-9 shrink-0 place-items-center rounded transition-colors hover:bg-well disabled:opacity-60"
      >
        <RefreshCw className={cn("h-4 w-4", status === "syncing" && "animate-spin")} aria-hidden />
      </button>
    </div>
  );
}
