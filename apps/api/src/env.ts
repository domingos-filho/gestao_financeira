import type { SessionUser } from "@gf/shared";

export type Bindings = {
  DB: D1Database;
  ASSETS?: Fetcher;
  AUTH_SECRET: string;
  ADMIN_EMAIL: string;
  ADMIN_PASSWORD: string;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    user: SessionUser;
    sessionId: string;
    clientIp: string;
  };
};

/** Lista o que falta configurar no painel. Devolve so nomes, nunca valores. */
export function findConfigProblems(env: Partial<Bindings>) {
  const problems: string[] = [];
  if (!env.DB) problems.push("DB");
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32) problems.push("AUTH_SECRET");
  if (!env.ADMIN_EMAIL || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.ADMIN_EMAIL.trim())) problems.push("ADMIN_EMAIL");
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) problems.push("ADMIN_PASSWORD");
  return problems;
}
