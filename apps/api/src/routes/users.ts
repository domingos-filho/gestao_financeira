import { CreateUserSchema, UpdateUserSchema, UserRole, type ManagedUserDto, type WalletRole } from "@gf/shared";
import { Hono } from "hono";
import { hashPassword } from "../crypto";
import type { AppEnv } from "../env";
import { conflict, forbidden, logSecurity, notFound, parseBody, uuidParam } from "../http";
import { requireAdmin, requireUser, requireWallet } from "../session";

export const users = new Hono<AppEnv>();
users.use(requireUser, requireAdmin);

type ManagedRow = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  wallet_id: string | null;
  wallet_name: string | null;
  wallet_role: WalletRole | null;
};

const SELECT_USERS = `SELECT u.id, u.name, u.email, u.role, w.id AS wallet_id, w.name AS wallet_name, m.role AS wallet_role
  FROM users u LEFT JOIN wallet_members m ON m.user_id = u.id AND m.wallet_id = u.default_wallet_id
  LEFT JOIN wallets w ON w.id = m.wallet_id`;

const toManagedUser = (row: ManagedRow): ManagedUserDto => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  walletRole: row.wallet_role,
  defaultWallet: row.wallet_id && row.wallet_name ? { id: row.wallet_id, name: row.wallet_name } : null
});

const findUser = (db: D1Database, id: string) =>
  db.prepare(`${SELECT_USERS} WHERE u.id = ?1`).bind(id).first<ManagedRow>();

/** O admin e definido por ADMIN_EMAIL no painel da Cloudflare; por aqui ninguem o altera ou remove. */
async function findMember(db: D1Database, id: string) {
  const row = await findUser(db, id);
  if (!row) throw notFound("Usuário não encontrado.");
  if (row.role === UserRole.ADMIN) throw forbidden();
  return row;
}

users.get("/", async (c) => {
  const rows = await c.env.DB.prepare(`${SELECT_USERS} ORDER BY u.role, u.name COLLATE NOCASE LIMIT 500`).all<ManagedRow>();
  return c.json(rows.results.map(toManagedUser));
});

users.post("/", async (c) => {
  const input = await parseBody(c, CreateUserSchema);
  const wallet = await requireWallet(c, input.walletId, "edit");
  const db = c.env.DB;
  if (await db.prepare("SELECT 1 FROM users WHERE email = ?1").bind(input.email).first()) {
    throw conflict("Já existe um usuário com este e-mail.");
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.password, c.env.AUTH_SECRET);
  await db.batch([
    db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash, role, default_wallet_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'MEMBER', ?5, ?6, ?6)`
      )
      .bind(id, input.email, input.name, passwordHash, wallet.id, now),
    db
      .prepare("INSERT INTO wallet_members (wallet_id, user_id, role, created_at) VALUES (?1, ?2, ?3, ?4)")
      .bind(wallet.id, id, input.walletRole, now)
  ]);
  logSecurity("user_created", { userId: id });
  const created = await findUser(db, id);
  if (!created) throw new Error("created user not found");
  return c.json(toManagedUser(created), 201);
});

users.patch("/:id", async (c) => {
  const db = c.env.DB;
  const current = await findMember(db, uuidParam(c, "id"));
  const input = await parseBody(c, UpdateUserSchema);
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  if (input.name) {
    statements.push(db.prepare("UPDATE users SET name = ?2, updated_at = ?3 WHERE id = ?1").bind(current.id, input.name, now));
  }
  if (input.password) {
    statements.push(
      db
        .prepare("UPDATE users SET password_hash = ?2, updated_at = ?3 WHERE id = ?1")
        .bind(current.id, await hashPassword(input.password, c.env.AUTH_SECRET), now),
      db.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(current.id)
    );
  }
  const walletId = input.walletId ?? current.wallet_id;
  if ((input.walletId || input.walletRole) && walletId) {
    await requireWallet(c, walletId, "edit");
    statements.push(
      db.prepare("DELETE FROM wallet_members WHERE user_id = ?1").bind(current.id),
      db
        .prepare("INSERT INTO wallet_members (wallet_id, user_id, role, created_at) VALUES (?1, ?2, ?3, ?4)")
        .bind(walletId, current.id, input.walletRole ?? current.wallet_role ?? "EDITOR", now),
      db.prepare("UPDATE users SET default_wallet_id = ?2, updated_at = ?3 WHERE id = ?1").bind(current.id, walletId, now)
    );
  }
  if (statements.length) await db.batch(statements);
  logSecurity("user_updated", { userId: current.id, fields: Object.keys(input) });
  const updated = await findUser(db, current.id);
  if (!updated) throw notFound("Usuário não encontrado.");
  return c.json(toManagedUser(updated));
});

users.delete("/:id", async (c) => {
  const current = await findMember(c.env.DB, uuidParam(c, "id"));
  // Sessoes e acesso caem junto (cascade). Os lancamentos feitos pela pessoa ficam na carteira.
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?1").bind(current.id).run();
  logSecurity("user_deleted", { userId: current.id });
  return c.body(null, 204);
});
