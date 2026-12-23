import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { BrandMark } from "@/components/brand-logo";
import { PasswordInput } from "@/components/password-input";
import { LoadingScreen } from "@/components/require-auth";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const SETUP_HELP: Record<string, string> = {
  DB: "Banco D1 vinculado com o nome DB",
  AUTH_SECRET: "Texto aleatório com 32 caracteres ou mais",
  ADMIN_EMAIL: "Seu e-mail de acesso",
  ADMIN_PASSWORD: "Sua senha, com 12 caracteres ou mais"
};

function SetupNotice({ missing }: { missing: string[] }) {
  return (
    <div>
      <h1 className="text-xl font-bold">Falta configurar o app</h1>
      <p className="mt-2 text-muted">O site está no ar, mas ainda não tem estes itens no painel da Cloudflare:</p>
      <dl className="mt-5 divide-y divide-line border-y border-line">
        {missing.map((name) => (
          <div key={name} className="py-3">
            <dt className="font-bold">{name}</dt>
            <dd className="text-muted">{SETUP_HELP[name]}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-5 text-muted">Depois de preencher, envie o arquivo zip de novo. A Cloudflare só aplica os valores em uma nova publicação.</p>
      <Button className="mt-6 w-full" onClick={() => window.location.reload()}>
        Verificar de novo
      </Button>
    </div>
  );
}

export function LoginPage() {
  const { user, loading, missingSetup, login } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={from} replace />;
  if (loading) return <LoadingScreen />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) return setError("Preencha e-mail e senha.");
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
    } catch (reason) {
      setError(errorMessage(reason));
      setPassword("");
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-start justify-center px-6 pb-10 pt-[max(18vh,env(safe-area-inset-top))]">
        <div className="w-full max-w-sm">
          <BrandMark className="mb-10" />
          {missingSetup ? (
            <SetupNotice missing={missingSetup} />
          ) : (
            <form onSubmit={(event) => void submit(event)} noValidate className="grid gap-5">
              <h1 className="text-xl font-bold">Entrar</h1>
              <Field label="E-mail">
                <input type="email" className="field" autoComplete="username" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
              </Field>
              <Field label="Senha">
                <PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
              </Field>
              <FormError>{error}</FormError>
              <Button type="submit" busy={busy}>
                {busy ? "Entrando…" : "Entrar"}
              </Button>
              <p className="text-muted">Esqueceu a senha ou não tem acesso? Peça a quem administra a conta da família.</p>
            </form>
          )}
        </div>
    </main>
  );
}
