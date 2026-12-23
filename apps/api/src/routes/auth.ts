import { ChangePasswordSchema, LoginSchema } from "@gf/shared";
import { Hono } from "hono";
import { hashPassword, verifyPassword } from "../crypto";
import type { AppEnv } from "../env";
import { ApiError, badRequest, logSecurity, parseBody } from "../http";
import { limitInMemory, limitLogin } from "../rate-limit";
import {
  clearSessionCookie,
  readTrustedDevice,
  requireUser,
  startSession,
  toSessionUser,
  type UserRow
} from "../session";

export const auth = new Hono<AppEnv>();

auth.post("/login", async (c) => {
  limitInMemory(`login:${c.get("clientIp")}`, 20);
  const { email, password } = await parseBody(c, LoginSchema);
  const limiter = await limitLogin(c, email, await readTrustedDevice(c, email));

  const row = await c.env.DB.prepare(
    "SELECT id, email, name, role, default_wallet_id, password_hash FROM users WHERE email = ?1"
  )
    .bind(email)
    .first<UserRow & { password_hash: string }>();
  // Confere uma senha mesmo sem usuario: o tempo de resposta nao revela quais e-mails existem.
  if (!(await verifyPassword(password, row?.password_hash ?? null, c.env.AUTH_SECRET)) || !row) {
    logSecurity("login_failed");
    throw new ApiError(401, "INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
  }

  await startSession(c, row, [limiter.clear()]);
  return c.json({ user: toSessionUser(row) });
});

auth.get("/session", requireUser, (c) => c.json({ user: c.get("user") }));

auth.post("/logout", requireUser, async (c) => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?1").bind(c.get("sessionId")).run();
  clearSessionCookie(c);
  return c.body(null, 204);
});

auth.post("/password", requireUser, async (c) => {
  const user = c.get("user");
  limitInMemory(`password:${user.id}`, 5, 15 * 60);
  const { currentPassword, newPassword } = await parseBody(c, ChangePasswordSchema);
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?1")
    .bind(user.id)
    .first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(currentPassword, row.password_hash, c.env.AUTH_SECRET))) {
    throw badRequest("A senha atual não confere.");
  }
  const passwordHash = await hashPassword(newPassword, c.env.AUTH_SECRET);
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ?2, updated_at = ?3 WHERE id = ?1").bind(
      user.id,
      passwordHash,
      new Date().toISOString()
    ),
    // Trocar a senha derruba os outros aparelhos: e o que se espera depois de um roubo de credencial.
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1 AND id <> ?2").bind(user.id, c.get("sessionId"))
  ]);
  logSecurity("password_changed", { userId: user.id });
  return c.body(null, 204);
});
