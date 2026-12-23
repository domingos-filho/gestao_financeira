import { WalletRole, type WalletEntryDto } from "@gf/shared";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage } from "./api";
import { db } from "./db";

export async function refreshWallets() {
  const entries = await api<WalletEntryDto[]>("/wallets");
  await db.transaction("rw", db.wallets, async () => {
    await db.wallets.clear();
    await db.wallets.bulkPut(entries.map((entry) => ({ ...entry.wallet, role: entry.role })));
  });
  return entries.map((entry) => entry.wallet.id);
}

/** Le do aparelho e atualiza pela rede ao abrir. `loading` so e verdade sem nenhum dado local. */
export function useWallets({ refresh = false } = {}) {
  const rows = useLiveQuery(() => db.wallets.toArray(), []);
  const [checking, setChecking] = useState(refresh);
  const [fetched, setFetched] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!refresh) return;
    let active = true;
    refreshWallets()
      .then((ids) => {
        if (!active) return;
        setError(null);
        setFetched(ids);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(errorMessage(reason));
        setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [refresh]);

  // A leitura do banco local chega um instante depois da rede. So conclui quando as duas concordam,
  // senao uma carteira recem-baixada pareceria sem acesso.
  useEffect(() => {
    if (fetched && rows && fetched.every((id) => rows.some((row) => row.id === id))) setChecking(false);
  }, [fetched, rows]);

  const wallets = useMemo(() => [...(rows ?? [])].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")), [rows]);
  return { wallets, loading: rows === undefined || (checking && rows.length === 0), checking, error };
}

export const canEditWallet = (role: WalletRole) => role !== WalletRole.VIEWER;
