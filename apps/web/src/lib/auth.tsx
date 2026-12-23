import type { SessionUser } from "@gf/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, ApiError, setSessionLostHandler } from "./api";
import { clearLocalData } from "./db";
import { renewNotifications } from "./notifications";

/** Guarda so nome e papel, para abrir offline. Nunca senha nem token. */
const USER_KEY = "uniconta.user";
const OWNER_KEY = "uniconta.owner";

type AuthContextValue = {
  user: SessionUser | null;
  loading: boolean;
  /** Variaveis que faltam no painel da Cloudflare, quando o app ainda nao foi configurado. */
  missingSetup: string[] | null;
  login: (email: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readCachedUser(): SessionUser | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(USER_KEY) ?? "null") as SessionUser | null;
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(readCachedUser);
  const [loading, setLoading] = useState(() => readCachedUser() === null);
  const [missingSetup, setMissingSetup] = useState<string[] | null>(null);

  const keepUser = useCallback(async (next: SessionUser) => {
    // Outra pessoa entrou neste aparelho: apaga os dados de quem usava antes.
    if (window.localStorage.getItem(OWNER_KEY) !== next.id) await clearLocalData();
    window.localStorage.setItem(OWNER_KEY, next.id);
    window.localStorage.setItem(USER_KEY, JSON.stringify(next));
    setUser(next);
    void renewNotifications().catch(() => undefined);
  }, []);

  useEffect(() => {
    // Sessao vencida nao apaga a fila local: o que foi lancado offline sobe depois do novo login.
    setSessionLostHandler(() => {
      window.localStorage.removeItem(USER_KEY);
      setUser(null);
    });
    api<{ user: SessionUser }>("/auth/session")
      .then(({ user: current }) => keepUser(current))
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "SETUP_REQUIRED") setMissingSetup(error.missing);
      })
      .finally(() => setLoading(false));
    return () => setSessionLostHandler(null);
  }, [keepUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const { user: next } = await api<{ user: SessionUser }>("/auth/login", { method: "POST", body: { email, password } });
      await keepUser(next);
      return next;
    },
    [keepUser]
  );

  const logout = useCallback(async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch (error) {
      // Ja estava sem sessao: segue limpando. Sem internet: avisa, porque o servidor ainda a aceitaria.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(OWNER_KEY);
    await clearLocalData();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, missingSetup, login, logout }),
    [user, loading, missingSetup, login, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
