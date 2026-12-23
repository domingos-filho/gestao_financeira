import { UserRole, WalletRole } from "@gf/shared";
import { ChevronRight, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { AppShell } from "@/components/app-shell";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { WalletLocal } from "@/lib/db";
import { lastWallet } from "@/lib/navigation";
import { useToast } from "@/lib/toast";
import { refreshWallets, useWallets } from "@/lib/wallets";

const roleLabel = { [WalletRole.ADMIN]: "Você administra", [WalletRole.EDITOR]: "Você pode lançar", [WalletRole.VIEWER]: "Você só consulta" };

function WalletForm({ wallet, onClose }: { wallet?: WalletLocal; onClose: () => void }) {
  const [name, setName] = useState(wallet?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const submit = async () => {
    if (name.trim().length < 2) return setError("Dê um nome com pelo menos 2 letras.");
    setBusy(true);
    try {
      await api(wallet ? `/wallets/${wallet.id}` : "/wallets", { method: wallet ? "PATCH" : "POST", body: { name: name.trim() } });
      await refreshWallets();
      toast(wallet ? "Nome alterado." : "Carteira criada.");
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  };
  return (
    <Sheet title={wallet ? "Renomear carteira" : "Nova carteira"} onClose={onClose} onSubmit={() => void submit()} footer={<Button type="submit" busy={busy}>{wallet ? "Salvar nome" : "Criar carteira"}</Button>}>
      <Field label="Nome" hint={wallet ? undefined : "Já vem com uma conta e as categorias mais comuns."}>
        <input className="field" autoFocus maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Casa" />
      </Field>
      <FormError>{error}</FormError>
    </Sheet>
  );
}

/** Entrada do app: quem tem uma carteira so vai direto para ela. */
export function HomePage() {
  const { wallets, loading } = useWallets({ refresh: true });
  const { user } = useAuth();
  if (loading) return <AppShell><RowsSkeleton rows={3} /></AppShell>;
  const preferred = wallets.find((wallet) => wallet.id === lastWallet()) ?? wallets.find((wallet) => wallet.id === user?.defaultWalletId) ?? (wallets.length === 1 ? wallets[0] : undefined);
  return <Navigate to={preferred ? `/wallets/${preferred.id}` : "/wallets"} replace />;
}

export function WalletsPage() {
  const { user } = useAuth();
  const { wallets, loading, error } = useWallets({ refresh: true });
  const [form, setForm] = useState<{ wallet?: WalletLocal } | null>(null);
  const [removing, setRemoving] = useState<WalletLocal | null>(null);
  const toast = useToast();
  const isAdmin = user?.role === UserRole.ADMIN;

  return (
    <AppShell>
      <PageHeader title="Carteiras">{isAdmin && <Button onClick={() => setForm({})}>Nova carteira</Button>}</PageHeader>
      {error && <div className="mt-4"><FormError>{error}</FormError></div>}
      <div className="panel mt-5">
        {loading ? (
          <RowsSkeleton rows={3} />
        ) : wallets.length === 0 ? (
          <EmptyState title="Nenhuma carteira por aqui" action={isAdmin && <Button onClick={() => setForm({})}>Criar a primeira carteira</Button>}>
            {isAdmin ? "Uma carteira reúne os lançamentos de um grupo, como a casa ou uma viagem." : "Peça a quem administra a conta para liberar uma carteira para você."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {wallets.map((wallet) => (
              <li key={wallet.id} className="flex items-center pr-2">
                <Link to={`/wallets/${wallet.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-4 hover:bg-well sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-bold">{wallet.name}</span>
                    <span className="text-muted">
                      {wallet.membersCount === 0 ? "Ninguém adicionado" : wallet.membersCount === 1 ? "1 pessoa" : `${wallet.membersCount} pessoas`} · {roleLabel[wallet.role]}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-muted" aria-hidden />
                </Link>
                {isAdmin && (
                  <>
                    <Button variant="ghost" size="icon" aria-label={`Renomear ${wallet.name}`} onClick={() => setForm({ wallet })}><Pencil className="h-4 w-4" aria-hidden /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Excluir ${wallet.name}`} onClick={() => setRemoving(wallet)}><Trash2 className="h-4 w-4" aria-hidden /></Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {form && <WalletForm wallet={form.wallet} onClose={() => setForm(null)} />}
      {removing && (
        <ConfirmSheet
          title="Excluir carteira"
          action="Excluir para sempre"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/wallets/${removing.id}`, { method: "DELETE" });
            await refreshWallets();
            toast("Carteira excluída.");
          }}
        >
          <p className="text-base">
            Todos os lançamentos, metas e contas fixas de <strong>{removing.name}</strong> serão apagados. Não dá para desfazer.
          </p>
        </ConfirmSheet>
      )}
    </AppShell>
  );
}
