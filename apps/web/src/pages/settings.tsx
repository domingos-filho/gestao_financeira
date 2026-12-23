import { PASSWORD_MIN_LENGTH } from "@gf/shared";
import { UserRole } from "@gf/shared";
import { ChevronRight } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "@/components/app-shell";
import { ConfirmSheet } from "@/components/confirm-sheet";
import { PasswordInput } from "@/components/password-input";
import { NotificationToggle } from "@/components/notification-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { useToast } from "@/lib/toast";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-4 px-4 py-6 sm:px-6 md:grid-cols-[14rem_minmax(0,24rem)]">
      <h2 className="text-base font-bold">{title}</h2>
      <div>{children}</div>
    </section>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentPassword) return setError("Digite a senha atual.");
    if (newPassword.length < PASSWORD_MIN_LENGTH) return setError(`A nova senha precisa de pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
    setBusy(true);
    setError(null);
    try {
      await api("/auth/password", { method: "POST", body: { currentPassword, newPassword } });
      setCurrent("");
      setNext("");
      toast("Senha trocada. Os outros aparelhos foram desconectados.");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-4">
      <Field label="Senha atual"><PasswordInput autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrent(event.target.value)} /></Field>
      <Field label="Nova senha" hint={`Pelo menos ${PASSWORD_MIN_LENGTH} caracteres. Uma frase curta funciona bem.`}><PasswordInput autoComplete="new-password" value={newPassword} onChange={(event) => setNext(event.target.value)} /></Field>
      <FormError>{error}</FormError>
      <Button type="submit" variant="outline" busy={busy} className="justify-self-start">Trocar senha</Button>
    </form>
  );
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const pending = useLiveQuery(() => db.outbox.count(), []) ?? 0;
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const leave = () => {
    setError(null);
    if (pending) return setConfirming(true);
    logout().catch((reason: unknown) => setError(errorMessage(reason)));
  };
  return (
    <AppShell>
      <PageHeader title="Ajustes" />
      <div className="panel mt-5 divide-y divide-line">
        <Section title="Aparência"><ThemeToggle /></Section>
        <Section title="Avisos de meta"><NotificationToggle /></Section>
        {user?.role === UserRole.ADMIN && (
          <Section title="Quem usa">
            <ul className="-my-2 divide-y divide-line">
              {[
                { to: "/users", label: "Pessoas", detail: "Quem entra e o que cada um pode fazer" },
                { to: "/wallets", label: "Carteiras", detail: "Criar, renomear ou excluir" }
              ].map(({ to, label, detail }) => (
                <li key={to}>
                  <Link to={to} className="flex items-center gap-3 rounded-sm py-3 hover:text-action">
                    <span className="flex-1">
                      <span className="block font-bold">{label}</span>
                      <span className="text-muted">{detail}</span>
                    </span>
                    <ChevronRight className="h-5 w-5 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Senha"><PasswordForm /></Section>
        <Section title="Sua conta">
          <p className="font-bold">{user?.name}</p>
          <p className="break-words text-muted">{user?.email}</p>
          <p className="mt-3 text-muted">Ao sair, os dados da família são apagados deste aparelho. Eles continuam guardados no servidor.</p>
          <div className="mt-4 grid justify-items-start gap-3"><Button variant="outline" onClick={leave}>Sair</Button><FormError>{error}</FormError></div>
        </Section>
      </div>
      {confirming && (
        <ConfirmSheet title="Sair sem enviar?" action="Sair e perder alterações" onConfirm={logout} onClose={() => setConfirming(false)}>
          <p className="text-base">{pending === 1 ? "1 alteração ainda não chegou" : `${pending} alterações ainda não chegaram`} ao servidor. Conecte-se à internet e abra a carteira para enviar antes de sair.</p>
        </ConfirmSheet>
      )}
    </AppShell>
  );
}
