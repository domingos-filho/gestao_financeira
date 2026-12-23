import type { Context } from "hono";
import { hmac } from "./crypto";
import type { AppEnv } from "./env";
import { ApiError, logSecurity } from "./http";

const tooMany = (retryAfter: number) =>
  new ApiError(
    429,
    "RATE_LIMITED",
    `Muitas tentativas. Tente de novo em ${retryAfter > 90 ? `${Math.ceil(retryAfter / 60)} minutos` : `${retryAfter} segundos`}.`,
    retryAfter
  );

/** Agrupa IPv6 por /64: um unico assinante recebe bilhoes de enderecos no mesmo bloco. */
export function normalizeIp(ip: string) {
  if (!ip.includes(":")) return ip || "unknown";
  const [head = "", tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

type Window = { count: number; resetAt: number };
const windows = new Map<string, Window>();

/** Barreira barata em memoria: segura rajadas sem gastar banco. Vale por instancia do Worker. */
export function limitInMemory(key: string, limit: number, windowSeconds = 60) {
  const now = Date.now();
  if (windows.size > 5000) {
    for (const [entryKey, entry] of windows) if (entry.resetAt <= now) windows.delete(entryKey);
    if (windows.size > 5000) windows.clear();
  }
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return;
  }
  current.count += 1;
  if (current.count > limit) {
    if (current.count === limit + 1) logSecurity("rate_limited", { scope: key.split(":")[0] });
    throw tooMany(Math.ceil((current.resetAt - now) / 1000));
  }
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/**
 * Limite de login guardado no banco, igual para todas as instancias.
 * - `pair`: mesma conta a partir do mesmo IP (forca bruta simples)
 * - `ip`: varias contas a partir do mesmo IP (senhas vazadas em massa)
 * - `account` e `global`: ataque distribuido por muitos IPs
 * Um aparelho que ja entrou antes usa so a cota dele, entao um ataque distribuido nao tranca o dono para fora.
 */
export async function limitLogin(c: Context<AppEnv>, email: string, trustedDevice: string | null) {
  const secret = c.env.AUTH_SECRET;
  const ip = c.get("clientIp");
  const rules: [string, number][] = trustedDevice
    ? [[`device:${trustedDevice}:${email}`, 10]]
    : [
        [`pair:${email}:${ip}`, 5],
        [`ip:${ip}`, 30],
        [`account:${email}`, 50],
        ["global", 200]
      ];
  // Chaves viram HMAC: o banco nao guarda e-mails nem IPs de quem tentou entrar.
  const keys = await Promise.all(rules.map(([key]) => hmac(secret, `limit:${key}`)));
  const now = Date.now();
  const marks = keys.map(() => "?").join(",");

  const deny = (index: number, resetAt: number) => {
    logSecurity("login_blocked", { scope: rules[index]?.[0].split(":")[0] });
    return tooMany(Math.max(1, Math.ceil((resetAt - now) / 1000)));
  };
  const check = (rows: { key: string; count: number; reset_at: number }[], reached: (count: number, limit: number) => boolean) => {
    for (const row of rows) {
      const index = keys.indexOf(row.key);
      if (reached(row.count, rules[index]?.[1] ?? 0)) throw deny(index, row.reset_at);
    }
  };

  // Le antes de escrever: quem ja esta bloqueado nao consome a cota diaria de escrita do D1.
  const current = await c.env.DB.prepare(
    `SELECT key, count, reset_at FROM rate_limits WHERE key IN (${marks}) AND reset_at > ?`
  )
    .bind(...keys, now)
    .all<{ key: string; count: number; reset_at: number }>();
  check(current.results, (count, limit) => count >= limit);

  // Conta antes de conferir a senha: tentativas em paralelo nao furam o limite.
  const updated = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES ${keys.map(() => "(?, 1, ?)").join(",")}
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
     RETURNING key, count, reset_at`
  )
    .bind(...keys.flatMap((key) => [key, now + LOGIN_WINDOW_MS]), now, now)
    .all<{ key: string; count: number; reset_at: number }>();
  check(updated.results, (count, limit) => count > limit);

  return {
    /** Login certo: zera a cota desta pessoa neste IP e limpa contadores vencidos. */
    clear: () =>
      c.env.DB.prepare("DELETE FROM rate_limits WHERE key = ?1 OR reset_at <= ?2").bind(keys[0], now)
  };
}
