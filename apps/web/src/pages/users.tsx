import { PASSWORD_MIN_LENGTH, UserRole, WalletRole, type ManagedUserDto } from "@gf/shared";
import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { AppShell } from "@/components/app-shell";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { WalletLocal } from "@/lib/db";
import { useToast } from "@/lib/toast";
import { refreshWallets, useWallets } from "@/lib/wallets";

type FormProps = { user?: ManagedUserDto; wallets: WalletLocal[]; onSaved: () => void; onRemove: () => void; onClose: () => void };

function UserForm({ user, wallets, onSaved, onRemove, onClose }: FormProps) {
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [walletId, setWalletId] = useState(user?.defaultWallet?.id ?? wallets[0]?.id ?? "");
  const [role, setRole] = useState<WalletRole>(user?.walletRole ?? WalletRole.EDITOR);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (name.trim().length < 2) return setError("Informe o nome.");
    if (!user && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Informe um e-mail válido.");
    if ((!user || password) && password.length < PASSWORD_MIN_LENGTH) return setError(`A senha precisa de pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
    setBusy(true);
    setError(null);
    try {
      const shared = { name: name.trim(), walletId, walletRole: role };
      await api(user ? `/users/${user.id}` : "/users", {
        method: user ? "PATCH" : "POST",
        body: user ? { ...shared, ...(password ? { password } : {}) } : { ...shared, email: email.trim(), password }
      });
      onSaved();
      toast(user ? "Dados salvos." : "Pessoa adicionada. Passe a senha para ela em particular.");
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={user ? "Editar pessoa" : "Adicionar pessoa"}
      onClose={onClose}
      onSubmit={() => void submit()}
      footer={<><Button type="submit" busy={busy} className="flex-1">{user ? "Salvar" : "Adicionar"}</Button>{user && <Button variant="danger" onClick={onRemove}>Remover</Button>}</>}
    >
      <Field label="Nome"><input className="field" autoFocus={!user} maxLength={80} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} /></Field>
      {!user && <Field label="E-mail"><input type="email" className="field" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>}
      <Field label="Carteira">
        <select className="field" value={walletId} onChange={(event) => setWalletId(event.target.value)}>
          {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
        </select>
      </Field>
      <Segmented label="Permissão" value={role} onChange={setRole} options={[{ value: WalletRole.EDITOR, label: "Pode lançar" }, { value: WalletRole.VIEWER, label: "Só consulta" }]} />
      <Field label={user ? "Nova senha" : "Senha inicial"} hint={user ? "Deixe em branco para manter. Trocar a senha encerra as sessões abertas da pessoa." : `Pelo menos ${PASSWORD_MIN_LENGTH} caracteres. A pessoa pode trocar em Ajustes.`}>
        <PasswordInput autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <FormError>{error}</FormError>
    </Sheet>
  );
}

export function UsersPage() {
  const { user } = useAuth();
  const { wallets } = useWallets({ refresh: true });
  const toast = useToast();
  const [people, setPeople] = useState<ManagedUserDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ person?: ManagedUserDto } | null>(null);
  const [removing, setRemoving] = useState<ManagedUserDto | null>(null);
  const isAdmin = user?.role === UserRole.ADMIN;

  const load = useCallback(() => {
    api<ManagedUserDto[]>("/users").then(
      (rows) => { setPeople(rows); setError(null); },
      (reason: unknown) => setError(errorMessage(reason))
    );
    void refreshWallets().catch(() => undefined);
  }, []);
  useEffect(() => { if (isAdmin) load(); }, [isAdmin, load]);
  if (!isAdmin) return <Navigate to="/" replace />;

  return (
    <AppShell>
      <PageHeader title="Pessoas"><Button disabled={!wallets.length} onClick={() => setForm({})}>Adicionar pessoa</Button></PageHeader>
      <p className="mt-1 text-muted">Cada pessoa entra com o próprio e-mail e vê só a carteira dela.</p>
      {error && <div className="mt-4"><FormError>{error}</FormError></div>}
      <div className="panel mt-5 overflow-hidden">
        {!people ? (!error && <RowsSkeleton rows={3} />) : (
          <ul className="divide-y divide-line">
            {people.map((person) => {
              const owner = person.role === UserRole.ADMIN;
              const content = (
                <>
                  <span className="min-w-0"><span className="block truncate text-base font-bold">{person.name}</span><span className="block truncate text-muted">{person.email}</span></span>
                  <span className="text-muted sm:text-right">{owner ? "Administra todas as carteiras" : person.defaultWallet ? `${person.defaultWallet.name} · ${person.walletRole === WalletRole.VIEWER ? "só consulta" : "pode lançar"}` : "Sem carteira"}</span>
                </>
              );
              const className = "grid w-full gap-1 px-4 py-3.5 text-left sm:grid-cols-2 sm:items-center sm:px-5";
              return (
                <li key={person.id}>
                  {owner ? <div className={className}>{content}</div> : <button type="button" className={`${className} hover:bg-well focus-visible:-outline-offset-2`} onClick={() => setForm({ person })}>{content}</button>}
                </li>
              );
            })}
          </ul>
        )}
        {people?.length === 1 && (
          <div className="border-t border-line">
            <EmptyState title={wallets.length ? "Só você por enquanto" : "Crie uma carteira primeiro"}>{wallets.length ? "Adicione quem divide as contas com você." : "Depois dela pronta, você escolhe quem participa."}</EmptyState>
          </div>
        )}
      </div>
      {form && <UserForm user={form.person} wallets={wallets} onSaved={load} onClose={() => setForm(null)} onRemove={() => { setRemoving(form.person ?? null); setForm(null); }} />}
      {removing && (
        <ConfirmSheet title="Remover pessoa" action="Remover acesso" onClose={() => setRemoving(null)} onConfirm={async () => { await api(`/users/${removing.id}`, { method: "DELETE" }); load(); toast("Acesso removido."); }}>
          <p className="text-base"><strong>{removing.name}</strong> perde o acesso agora, em todos os aparelhos. Os lançamentos que fez continuam na carteira.</p>
        </ConfirmSheet>
      )}
    </AppShell>
  );
}
