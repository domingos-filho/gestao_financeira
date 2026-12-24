import { useLiveQuery } from "dexie-react-hooks";
import { GoalLevel, goalAlertText } from "@gf/shared";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Outlet, useParams } from "react-router-dom";
import { currentMonth } from "@/lib/date";
import { db, getMetadata, setMetadata, type TransactionLocal, type WalletLocal } from "@/lib/db";
import { SyncProvider, useSync } from "@/lib/sync-engine";
import { occurrenceKey } from "@/lib/forecast";
import { buildGoals } from "@/lib/goals";
import { rememberWallet } from "@/lib/navigation";
import { useToast } from "@/lib/toast";
import { canEditWallet } from "@/lib/wallets";
import { AppShell } from "./app-shell";
import { SyncIndicator, SyncNotice } from "./sync-indicator";
import { TransactionForm } from "./transaction-form";
import { WalletAccessGate } from "./wallet-access-gate";

type WalletContextValue = {
  wallet: WalletLocal;
  canEdit: boolean;
  openTransaction: (row?: TransactionLocal) => void;
};
const WalletContext = createContext<WalletContextValue | null>(null);

export function useWallet() {
  const context = useContext(WalletContext);
  if (!context) throw new Error("useWallet must be used within WalletLayout");
  return context;
}

/** Dados vivos da carteira. `undefined` enquanto o aparelho ainda le o banco local. */
export function useWalletData() {
  const { wallet } = useWallet();
  const { status, lastSyncAt } = useSync();
  const data = useLiveQuery(async () => {
    const [all, categories, recurring, hidden] = await Promise.all([
      db.transactions.where("walletId").equals(wallet.id).toArray(),
      db.categories.where("walletId").equals(wallet.id).toArray(),
      db.recurring.where("walletId").equals(wallet.id).toArray(),
      db.hiddenDescriptions.where("walletId").equals(wallet.id).toArray()
    ]);
    const removed = new Set(all.flatMap((row) => (row.deletedAt && row.recurringExpenseId && row.recurringMonth ? [occurrenceKey(row.recurringExpenseId, row.recurringMonth)] : [])));
    return { transactions: all.filter((row) => !row.deletedAt), categories, recurring, hidden, removed };
  }, [wallet.id]);
  const firstLoad = data !== undefined && data.transactions.length === 0 && !lastSyncAt && status === "syncing";
  return firstLoad ? undefined : data;
}

/**
 * Avisa na tela quando uma meta sobe de nivel, venha o gasto deste aparelho ou do outro.
 * O nivel ja avisado fica guardado, para o mesmo aviso nao voltar a cada abertura.
 */
function useGoalAlerts(walletId: string) {
  const data = useWalletData();
  const toast = useToast();
  const goals = useMemo(() => (data ? buildGoals(data.transactions, data.categories) : []), [data]);
  const state = goals.map((goal) => `${goal.category.id}=${goal.level}`).sort().join("&");
  useEffect(() => {
    if (!state) return;
    const key = `goals:${walletId}`;
    void (async () => {
      const month = currentMonth();
      const saved = new URLSearchParams((await getMetadata(key)) ?? "");
      const known = saved.get("month") === month ? saved : new URLSearchParams();
      const raised = goals.filter((goal) => goal.level > Number(known.get(goal.category.id) ?? GoalLevel.OK));
      await setMetadata(key, `month=${month}&${state}`);
      const [first] = raised;
      if (first) toast(raised.length > 1 ? `${raised.length} metas precisam de atenção.` : `${goalAlertText(first.category.name, first.level)}.`);
    })();
    // `state` resume as metas; refazer a cada gravacao do banco repetiria o trabalho.
  }, [walletId, state]);
  return goals.some((goal) => goal.level > GoalLevel.OK);
}

function Shell({ wallet, children, onCreate }: { wallet: WalletLocal; children: ReactNode; onCreate?: () => void }) {
  const { status, lastSyncAt, lastSyncResult, pendingCount, runSync } = useSync();
  const goalsNeedAttention = useGoalAlerts(wallet.id);
  return (
    <AppShell
      wallet={wallet}
      goalsNeedAttention={goalsNeedAttention}
      onCreate={onCreate}
      syncNotice={<SyncNotice failed={lastSyncResult === "error" && status !== "syncing"} pendingCount={pendingCount} runSync={() => void runSync(true)} />}
      syncStatus={
        <SyncIndicator status={status} lastSyncAt={lastSyncAt} lastSyncResult={lastSyncResult} pendingCount={pendingCount} runSync={() => void runSync(true)} />
      }
    >
      {children}
    </AppShell>
  );
}

function WalletArea({ wallet }: { wallet: WalletLocal }) {
  const canEdit = canEditWallet(wallet.role);
  useEffect(() => rememberWallet(wallet.id), [wallet.id]);
  const [form, setForm] = useState<{ row?: TransactionLocal } | null>(null);
  const value = useMemo(
    () => ({ wallet, canEdit, openTransaction: (row?: TransactionLocal) => canEdit && setForm({ row }) }),
    [wallet, canEdit]
  );
  return (
    <SyncProvider key={wallet.id} walletId={wallet.id} canEdit={canEdit}>
      <WalletContext.Provider value={value}>
        <Shell wallet={wallet} onCreate={canEdit ? () => setForm({}) : undefined}>
          <Outlet />
        </Shell>
        {form && <TransactionForm row={form.row} onClose={() => setForm(null)} />}
      </WalletContext.Provider>
    </SyncProvider>
  );
}

export function WalletLayout() {
  const { walletId = "" } = useParams();
  return <WalletAccessGate walletId={walletId}>{(wallet) => <WalletArea wallet={wallet} />}</WalletAccessGate>;
}
