import { useLiveQuery } from "dexie-react-hooks";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { db } from "./db";
import { getLastSyncAt, getLastSyncResult, syncWallet, type SyncOutcome } from "./sync";
import { useToast } from "./toast";

export type SyncStatus = "idle" | "syncing" | "error";

const POLL_MS = 60_000;

type SyncContextValue = {
  status: SyncStatus;
  lastSyncAt: string | null;
  lastSyncResult: SyncOutcome | null;
  pendingCount: number;
  runSync: (full?: boolean) => Promise<void>;
};

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ walletId, canEdit, children }: { walletId: string; canEdit: boolean; children: ReactNode }) {
  const toast = useToast();
  const [status, setStatus] = useState<SyncStatus>("idle");
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);

  const lastSyncAt = useLiveQuery(() => getLastSyncAt(walletId), [walletId]) ?? null;
  const lastSyncResult = useLiveQuery(() => getLastSyncResult(walletId), [walletId]) ?? null;
  const pendingCount = useLiveQuery(() => db.outbox.where("walletId").equals(walletId).count(), [walletId]) ?? 0;

  const runSync = useCallback(
    async (full = false) => {
      if (!navigator.onLine) return;
      // Um pedido durante o envio atual garante mais uma volta, para levar o que acabou de entrar.
      if (running.current) {
        again.current = true;
        return running.current;
      }
      running.current = (async () => {
        setStatus("syncing");
        try {
          let wantsFull = full;
          do {
            again.current = false;
            const { rejected } = await syncWallet(walletId, { canEdit, full: wantsFull });
            wantsFull = false;
            if (rejected) toast(`${rejected === 1 ? "1 alteração não foi aceita" : `${rejected} alterações não foram aceitas`} pelo servidor e voltou ao valor anterior.`);
          } while (again.current);
          setStatus("idle");
        } catch {
          setStatus("error");
        } finally {
          running.current = null;
        }
      })();
      return running.current;
    },
    [walletId, canEdit, toast]
  );

  useEffect(() => {
    void runSync(true);
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void runSync();
    }, POLL_MS);
    const refresh = () => {
      if (document.visibilityState === "visible") void runSync(true);
    };
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [runSync]);

  const value = useMemo(
    () => ({ status, lastSyncAt, lastSyncResult, pendingCount, runSync }),
    [status, lastSyncAt, lastSyncResult, pendingCount, runSync]
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync() {
  const context = useContext(SyncContext);
  if (!context) throw new Error("useSync must be used within SyncProvider");
  return context;
}
