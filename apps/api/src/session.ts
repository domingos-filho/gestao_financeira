import type { SessionUser } from "@gf/shared";
import { UserRole, WalletRole } from "@gf/shared";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { hmac, randomToken, sha256 } from "./crypto";
import type { AppEnv } from "./env";
import { ApiError, forbidden, notFound } from "./http";
import { limitInMemory } from "./rate-limit";

const SESSION_COOKIE = "__Host-gf_session";
const DEVICE_COOKIE = "__Host-gf_device";
const DAY = 24 * 60 * 60 * 1000;
const IDLE_LIMIT = 30 * DAY;
const ABSOLUTE_LIMIT = 180 * DAY;
const MAX_SESSIONS_PER_USER = 10;

const cookieOptions = { path: "/", httpOnly: true, secure: true, sameSite: "Strict" } as const;

export type UserRow = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  default_wallet_id: string | null;
};

export const toSessionUser = (row: UserRow): SessionUser => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role,
  defaultWalletId: row.default_wallet_id
});

/** O navegador recebe um token aleatorio; o banco guarda so o hash. Vazar o banco nao entrega sessoes. */
export async function startSession(c: Context<AppEnv>, user: UserRow, extra: D1PreparedStatement[] = []) {
  const token = randomToken();
  const now = Date.now();
  const db = c.env.DB;
  await db.batch([
    ...extra,
    db.prepare("DELETE FROM sessions WHERE last_seen_at < ?1 OR created_at < ?2").bind(now - IDLE_LIMIT, now - ABSOLUTE_LIMIT),
    db
      .prepare("INSERT INTO sessions (id, user_id, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?3)")
      .bind(await sha256(token), user.id, now),
    db
      .prepare(
        `DELETE FROM sessions WHERE user_id = ?1 AND id NOT IN
         (SELECT id FROM sessions WHERE user_id = ?1 ORDER BY last_seen_at DESC, created_at DESC LIMIT ${MAX_SESSIONS_PER_USER})`
      )
      .bind(user.id)
  ]);
  setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: IDLE_LIMIT / 1000 });

  const nonce = randomToken();
  const signature = await hmac(c.env.AUTH_SECRET, `device:${nonce}:${user.email}`);
  setCookie(c, DEVICE_COOKIE, `${nonce}.${signature}`, { ...cookieOptions, maxAge: ABSOLUTE_LIMIT / 1000 });
}

/** Aparelho que ja completou um login nesta conta. Serve so para o limite de tentativas, nunca autentica. */
export async function readTrustedDevice(c: Context<AppEnv>, email: string) {
  const [nonce, signature] = (getCookie(c, DEVICE_COOKIE) ?? "").split(".");
  if (!nonce || !signature) return null;
  return (await hmac(c.env.AUTH_SECRET, `device:${nonce}:${email}`)) === signature ? nonce : null;
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, cookieOptions);
}

const unauthenticated = () => new ApiError(401, "UNAUTHENTICATED", "Sua sessão terminou. Entre de novo.");

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  // Formato errado nem chega ao banco.
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw unauthenticated();

  const sessionId = await sha256(token);
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.default_wallet_id, s.last_seen_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ?1 AND s.last_seen_at > ?2 AND s.created_at > ?3`
  )
    .bind(sessionId, now - IDLE_LIMIT, now - ABSOLUTE_LIMIT)
    .first<UserRow & { last_seen_at: number }>();
  if (!row) {
    clearSessionCookie(c);
    throw unauthenticated();
  }

  limitInMemory(`user:${row.id}`, 240);
  // Renova no maximo uma vez por dia para poupar escritas.
  if (now - row.last_seen_at > DAY) {
    await c.env.DB.prepare("UPDATE sessions SET last_seen_at = ?2 WHERE id = ?1").bind(sessionId, now).run();
    setCookie(c, SESSION_COOKIE, token, { ...cookieOptions, maxAge: IDLE_LIMIT / 1000 });
  }
  c.set("user", toSessionUser(row));
  c.set("sessionId", sessionId);
  await next();
};

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("user").role !== UserRole.ADMIN) throw forbidden();
  await next();
};

/** Unica porta de entrada para dados de uma carteira. Carteira alheia responde igual a inexistente. */
export async function requireWallet(c: Context<AppEnv>, walletId: string, access: "read" | "edit") {
  const user = c.get("user");
  const row = await c.env.DB.prepare(
    `SELECT w.id, w.name, m.role FROM wallets w
     LEFT JOIN wallet_members m ON m.wallet_id = w.id AND m.user_id = ?2 WHERE w.id = ?1`
  )
    .bind(walletId, user.id)
    .first<{ id: string; name: string; role: WalletRole | null }>();
  const role = user.role === UserRole.ADMIN ? WalletRole.ADMIN : row?.role;
  if (!row || !role) throw notFound("Carteira não encontrada.");
  if (access === "edit" && role === WalletRole.VIEWER) throw forbidden();
  return { id: row.id, name: row.name, role };
}
