import {
  CategoryType,
  CreateCategorySchema,
  DEFAULT_CATEGORIES,
  DeleteCategorySchema,
  UpdateCategorySchema,
  UserRole,
  WalletInputSchema,
  WalletRole,
  type CategoryDto,
  type WalletEntryDto
} from "@gf/shared";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { badRequest, conflict, logSecurity, notFound, parseBody, uuidParam } from "../http";
import { checkGoalsLater } from "../goals";
import { requireAdmin, requireUser, requireWallet } from "../session";

export const wallets = new Hono<AppEnv>();
wallets.use(requireUser);

/** "Alimentação" e "alimentacao" contam como o mesmo nome. */
const nameKey = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const isUniqueViolation = (error: unknown) => error instanceof Error && error.message.includes("UNIQUE constraint");

async function rejectDuplicate<T>(work: Promise<T>, message: string) {
  try {
    return await work;
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict(message);
    throw error;
  }
}

wallets.get("/", async (c) => {
  const user = c.get("user");
  const db = c.env.DB;
  const isAdmin = user.role === UserRole.ADMIN;
  const scope = isAdmin ? "?1 IS NOT NULL" : "w.id IN (SELECT wallet_id FROM wallet_members WHERE user_id = ?1)";
  const [walletRows, accountRows] = await db.batch([
    db
      .prepare(
        `SELECT w.id, w.name, (SELECT role FROM wallet_members WHERE wallet_id = w.id AND user_id = ?1) AS role,
         (SELECT COUNT(*) FROM wallet_members WHERE wallet_id = w.id) AS members
         FROM wallets w WHERE ${scope} ORDER BY w.name COLLATE NOCASE`
      )
      .bind(user.id),
    db
      .prepare(`SELECT a.id, a.wallet_id, a.name FROM accounts a JOIN wallets w ON w.id = a.wallet_id WHERE ${scope} ORDER BY a.created_at`)
      .bind(user.id)
  ]);
  const accounts = (accountRows?.results ?? []) as { id: string; wallet_id: string; name: string }[];
  const entries = ((walletRows?.results ?? []) as { id: string; name: string; role: WalletRole | null; members: number }[]).map(
    (wallet): WalletEntryDto => ({
      role: isAdmin ? WalletRole.ADMIN : wallet.role ?? WalletRole.VIEWER,
      wallet: {
        id: wallet.id,
        name: wallet.name,
        membersCount: wallet.members,
        accounts: accounts.filter((account) => account.wallet_id === wallet.id).map(({ id, name }) => ({ id, name }))
      }
    })
  );
  return c.json(entries);
});

wallets.post("/", requireAdmin, async (c) => {
  const { name } = await parseBody(c, WalletInputSchema);
  const id = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const now = new Date().toISOString();
  const db = c.env.DB;
  const categories = DEFAULT_CATEGORIES.map((category) => ({
    ...category,
    id: crypto.randomUUID(),
    key: nameKey(category.name)
  }));
  await db.batch([
    db
      .prepare("INSERT INTO wallets (id, name, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)")
      .bind(id, name, c.get("user").id, now),
    db
      .prepare("INSERT INTO accounts (id, wallet_id, name, created_at) VALUES (?1, ?2, 'Conta principal', ?3)")
      .bind(accountId, id, now),
    db
      .prepare(
        `INSERT INTO categories (id, wallet_id, name, name_key, type, color, icon, sort_order, updated_at)
         SELECT value->>'id', ?1, value->>'name', value->>'key', value->>'type', value->>'color', value->>'icon',
           value->>'sortOrder', ?2 FROM json_each(?3)`
      )
      .bind(id, now, JSON.stringify(categories))
  ]);
  const entry: WalletEntryDto = {
    role: WalletRole.ADMIN,
    wallet: { id, name, membersCount: 0, accounts: [{ id: accountId, name: "Conta principal" }] }
  };
  return c.json(entry, 201);
});

wallets.patch("/:id", requireAdmin, async (c) => {
  const id = uuidParam(c, "id");
  const { name } = await parseBody(c, WalletInputSchema);
  const result = await c.env.DB.prepare("UPDATE wallets SET name = ?2, updated_at = ?3 WHERE id = ?1")
    .bind(id, name, new Date().toISOString())
    .run();
  if (!result.meta.changes) throw notFound("Carteira não encontrada.");
  return c.json({ id, name });
});

wallets.delete("/:id", requireAdmin, async (c) => {
  const id = uuidParam(c, "id");
  await requireWallet(c, id, "edit");
  const db = c.env.DB;
  const members = await db.prepare("SELECT COUNT(*) AS total FROM wallet_members WHERE wallet_id = ?1").bind(id).first<{ total: number }>();
  if (members?.total) {
    throw conflict("Esta carteira ainda tem pessoas. Mova ou remova os usuários antes de excluir.");
  }
  // Os dados da carteira saem junto, pelas chaves estrangeiras ON DELETE CASCADE.
  await db.batch([
    db.prepare("UPDATE users SET default_wallet_id = NULL WHERE default_wallet_id = ?1").bind(id),
    db.prepare("DELETE FROM wallets WHERE id = ?1").bind(id)
  ]);
  logSecurity("wallet_deleted", { walletId: id, userId: c.get("user").id });
  return c.body(null, 204);
});

type CategoryRow = {
  id: string;
  wallet_id: string;
  name: string;
  type: CategoryType;
  color: string;
  icon: string;
  sort_order: number;
  archived_at: string | null;
  monthly_limit_cents: number | null;
  updated_at: string;
};

const CATEGORY_COLUMNS = "id, wallet_id, name, type, color, icon, sort_order, archived_at, monthly_limit_cents, updated_at";

const toCategory = (row: CategoryRow): CategoryDto => ({
  id: row.id,
  walletId: row.wallet_id,
  name: row.name,
  type: row.type,
  color: row.color,
  icon: row.icon,
  sortOrder: row.sort_order,
  archivedAt: row.archived_at,
  monthlyLimitCents: row.monthly_limit_cents,
  updatedAt: row.updated_at
});

const findCategory = async (db: D1Database, walletId: string, id: string) => {
  const row = await db
    .prepare(`SELECT ${CATEGORY_COLUMNS} FROM categories WHERE id = ?1 AND wallet_id = ?2`)
    .bind(id, walletId)
    .first<CategoryRow>();
  if (!row) throw notFound("Categoria não encontrada.");
  return row;
};

wallets.get("/:id/categories", async (c) => {
  const wallet = await requireWallet(c, uuidParam(c, "id"), "read");
  const rows = await c.env.DB.prepare(
    `SELECT ${CATEGORY_COLUMNS} FROM categories WHERE wallet_id = ?1 ORDER BY type DESC, sort_order, name COLLATE NOCASE LIMIT 500`
  )
    .bind(wallet.id)
    .all<CategoryRow>();
  return c.json(rows.results.map(toCategory));
});

wallets.post("/:id/categories", async (c) => {
  const wallet = await requireWallet(c, uuidParam(c, "id"), "edit");
  const input = await parseBody(c, CreateCategorySchema);
  const row = await rejectDuplicate(
    c.env.DB.prepare(
      `INSERT INTO categories (id, wallet_id, name, name_key, type, color, icon, sort_order, updated_at, monthly_limit_cents)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, COALESCE(MAX(sort_order), 0) + 1, ?8, ?9 FROM categories
       WHERE wallet_id = ?2 AND type = ?5 HAVING COUNT(*) < 200 RETURNING ${CATEGORY_COLUMNS}`
    )
      .bind(
        crypto.randomUUID(),
        wallet.id,
        input.name,
        nameKey(input.name),
        input.type,
        input.color ?? "#5D6677",
        input.icon ?? "tag",
        new Date().toISOString(),
        input.type === CategoryType.EXPENSE ? input.monthlyLimitCents ?? null : null
      )
      .first<CategoryRow>(),
    "Já existe uma categoria com esse nome."
  );
  if (!row) throw conflict("Limite de 200 categorias por tipo atingido.");
  if (input.monthlyLimitCents) checkGoalsLater(c, wallet.id);
  return c.json(toCategory(row), 201);
});

wallets.patch("/:id/categories/:categoryId", async (c) => {
  const wallet = await requireWallet(c, uuidParam(c, "id"), "edit");
  const current = await findCategory(c.env.DB, wallet.id, uuidParam(c, "categoryId"));
  const input = await parseBody(c, UpdateCategorySchema);
  const now = new Date().toISOString();
  const name = input.name ?? current.name;
  const archivedAt = input.archived === undefined ? current.archived_at : input.archived ? current.archived_at ?? now : null;
  const monthlyLimitCents = input.monthlyLimitCents === undefined ? current.monthly_limit_cents : input.monthlyLimitCents;
  if (monthlyLimitCents !== null && current.type !== CategoryType.EXPENSE) throw badRequest("Metas valem só para despesas.");
  const row = await rejectDuplicate(
    c.env.DB.prepare(
      `UPDATE categories SET name = ?3, name_key = ?4, color = ?5, icon = ?6, sort_order = ?7, archived_at = ?8, updated_at = ?9, monthly_limit_cents = ?10
       WHERE id = ?1 AND wallet_id = ?2 RETURNING ${CATEGORY_COLUMNS}`
    )
      .bind(
        current.id,
        wallet.id,
        name,
        nameKey(name),
        input.color ?? current.color,
        input.icon ?? current.icon,
        input.sortOrder ?? current.sort_order,
        archivedAt,
        now,
        monthlyLimitCents
      )
      .first<CategoryRow>(),
    "Já existe uma categoria com esse nome."
  );
  if (!row) throw notFound("Categoria não encontrada.");
  if (input.monthlyLimitCents) checkGoalsLater(c, wallet.id);
  return c.json(toCategory(row));
});

wallets.delete("/:id/categories/:categoryId", async (c) => {
  const wallet = await requireWallet(c, uuidParam(c, "id"), "edit");
  const db = c.env.DB;
  const category = await findCategory(db, wallet.id, uuidParam(c, "categoryId"));
  const { reassignTo } = await parseBody(c, DeleteCategorySchema);
  if (reassignTo) {
    const target = await findCategory(db, wallet.id, reassignTo);
    if (target.id === category.id || target.type !== category.type) {
      throw badRequest("Escolha outra categoria do mesmo tipo.");
    }
  }
  const now = new Date().toISOString();
  // Cada linha afetada ganha um numero de sequencia novo, para os outros aparelhos receberem a troca.
  const move = (table: "transactions" | "recurring_expenses") => [
    db
      .prepare(
        `UPDATE ${table} SET category_id = ?3, updated_at = ?4,
           server_seq = (SELECT server_seq FROM wallets WHERE id = ?1) + ranked.position
         FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY server_seq) AS position FROM ${table}
               WHERE wallet_id = ?1 AND category_id = ?2) AS ranked
         WHERE ${table}.id = ranked.id`
      )
      .bind(wallet.id, category.id, reassignTo ?? null, now),
    db
      .prepare(
        `UPDATE wallets SET server_seq = MAX(server_seq, COALESCE((SELECT MAX(server_seq) FROM ${table} WHERE wallet_id = ?1), 0)) WHERE id = ?1`
      )
      .bind(wallet.id)
  ];
  await db.batch([
    ...move("transactions"),
    ...move("recurring_expenses"),
    db.prepare("DELETE FROM categories WHERE id = ?1 AND wallet_id = ?2").bind(category.id, wallet.id)
  ]);
  return c.body(null, 204);
});
