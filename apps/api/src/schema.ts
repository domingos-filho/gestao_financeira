import { hashPassword, hmac } from "./crypto";
import type { Bindings } from "./env";
import { logSecurity } from "./http";

/** Cada item e uma versao do banco. Nunca edite uma versao publicada: acrescente outra. */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN','MEMBER')), default_wallet_id TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL) WITHOUT ROWID`,
    `CREATE INDEX sessions_user ON sessions(user_id, last_seen_at)`,
    `CREATE TABLE rate_limits (
      key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL) WITHOUT ROWID`,
    `CREATE TABLE wallets (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT NOT NULL, server_seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE wallet_members (
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('ADMIN','EDITOR','VIEWER')), created_at TEXT NOT NULL,
      PRIMARY KEY (wallet_id, user_id)) WITHOUT ROWID`,
    `CREATE INDEX wallet_members_user ON wallet_members(user_id)`,
    `CREATE TABLE accounts (
      id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      name TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE INDEX accounts_wallet ON accounts(wallet_id)`,
    `CREATE TABLE categories (
      id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      name TEXT NOT NULL, name_key TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('INCOME','EXPENSE')),
      color TEXT NOT NULL, icon TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, archived_at TEXT,
      updated_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX categories_unique_name ON categories(wallet_id, type, name_key)`,
    `CREATE TABLE recurring_expenses (
      id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL, description TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      category_id TEXT, day_of_month INTEGER NOT NULL, start_month TEXT NOT NULL, archived_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, server_seq INTEGER NOT NULL)`,
    `CREATE INDEX recurring_expenses_seq ON recurring_expenses(wallet_id, server_seq)`,
    `CREATE TABLE transactions (
      id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('INCOME','EXPENSE','TRANSFER')),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0), occurred_at TEXT NOT NULL, description TEXT NOT NULL,
      category_id TEXT, counterparty_account_id TEXT, recurring_expense_id TEXT, recurring_month TEXT, deleted_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, server_seq INTEGER NOT NULL)`,
    `CREATE INDEX transactions_seq ON transactions(wallet_id, server_seq)`,
    `CREATE TABLE debts (
      id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      name TEXT NOT NULL, principal_cents INTEGER NOT NULL CHECK (principal_cents > 0), interest_rate REAL,
      monthly_payment_cents INTEGER, installment_count INTEGER, started_at TEXT NOT NULL, due_at TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAID','CANCELED')), updated_at TEXT NOT NULL)`,
    `CREATE INDEX debts_wallet ON debts(wallet_id)`,
    `CREATE TABLE sync_events (
      event_id TEXT PRIMARY KEY, wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, device_id TEXT NOT NULL, event_type TEXT NOT NULL, entity_id TEXT NOT NULL,
      server_seq INTEGER NOT NULL, received_at TEXT NOT NULL) WITHOUT ROWID`,
    `CREATE INDEX sync_events_wallet ON sync_events(wallet_id)`
  ],
  // Metas por categoria, parcelas no proprio lancamento e notificacoes. A tabela debts saiu de uso e fica como esta.
  [
    "ALTER TABLE categories ADD COLUMN monthly_limit_cents INTEGER",
    "ALTER TABLE transactions ADD COLUMN installment_id TEXT",
    "ALTER TABLE transactions ADD COLUMN installment_number INTEGER",
    "ALTER TABLE transactions ADD COLUMN installment_count INTEGER",
    "CREATE INDEX transactions_category_day ON transactions(category_id, occurred_at)",
    `CREATE TABLE goal_alerts (
      category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE, month TEXT NOT NULL,
      level INTEGER NOT NULL, alerted_at INTEGER NOT NULL, PRIMARY KEY (category_id, month)) WITHOUT ROWID`,
    // Presa a sessao: sair, trocar a senha ou perder o acesso tambem encerra as notificacoes.
    `CREATE TABLE push_subscriptions (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL,
      created_at INTEGER NOT NULL) WITHOUT ROWID`,
    "CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id)",
    "CREATE INDEX push_subscriptions_session ON push_subscriptions(session_id)"
  ],
  // Pagamento dos gastos e lista de descricoes. Ate aqui o app tratava como pago tudo o que ja tinha vencido;
  // so as contas fixas e parcelas deste mes ficam para a pessoa confirmar.
  [
    "ALTER TABLE transactions ADD COLUMN paid_at TEXT",
    `UPDATE transactions SET paid_at = occurred_at
     WHERE type = 'EXPENSE' AND substr(occurred_at, 1, 10) <= date('now', '-3 hours')
       AND ((recurring_expense_id IS NULL AND installment_id IS NULL) OR substr(occurred_at, 1, 7) < strftime('%Y-%m', 'now', '-3 hours'))`,
    "CREATE INDEX transactions_unpaid ON transactions(occurred_at) WHERE type = 'EXPENSE' AND deleted_at IS NULL AND paid_at IS NULL",
    "CREATE INDEX transactions_recurring ON transactions(recurring_expense_id, recurring_month) WHERE recurring_expense_id IS NOT NULL",
    `CREATE TABLE hidden_descriptions (
      wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE CASCADE, key TEXT NOT NULL,
      hidden_at TEXT NOT NULL, server_seq INTEGER NOT NULL, PRIMARY KEY (wallet_id, key)) WITHOUT ROWID`,
    "CREATE INDEX hidden_descriptions_seq ON hidden_descriptions(wallet_id, server_seq)"
  ]
];

async function migrate(db: D1Database) {
  await db.prepare("CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)").run();
  const row = await db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").first<{ value: string }>();
  for (let version = Number(row?.value ?? 0); version < MIGRATIONS.length; version += 1) {
    // batch() e uma transacao: ou a versao inteira entra, ou nada entra.
    await db.batch([
      ...(MIGRATIONS[version] ?? []).map((sql) => db.prepare(sql)),
      db
        .prepare(
          "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
        )
        .bind(String(version + 1))
    ]);
  }
}

/** Cria o admin, ou redefine a senha dele quando ADMIN_EMAIL/ADMIN_PASSWORD mudam no painel. */
async function syncAdmin(env: Bindings, storedFingerprint: string | null) {
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const fingerprint = await hmac(env.AUTH_SECRET, `admin:${email}:${env.ADMIN_PASSWORD}`);
  if (fingerprint === storedFingerprint) return;

  const now = new Date().toISOString();
  const passwordHash = await hashPassword(env.ADMIN_PASSWORD, env.AUTH_SECRET);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role = 'ADMIN' OR email = ?1)").bind(
      email
    ),
    env.DB.prepare("UPDATE users SET role = 'MEMBER', updated_at = ?2 WHERE role = 'ADMIN' AND email <> ?1").bind(email, now),
    env.DB.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at, updated_at)
       VALUES (?1, ?2, 'Administrador', ?3, 'ADMIN', ?4, ?4)
       ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, role = 'ADMIN', updated_at = excluded.updated_at`
    ).bind(crypto.randomUUID(), email, passwordHash, now),
    env.DB.prepare(
      "INSERT INTO app_meta (key, value) VALUES ('admin_fingerprint', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).bind(fingerprint)
  ]);
  logSecurity("admin_credentials_applied");
}

async function prepare(env: Bindings) {
  const read = () =>
    env.DB.prepare("SELECT key, value FROM app_meta WHERE key IN ('schema_version','admin_fingerprint')").all<{
      key: string;
      value: string;
    }>();
  let meta = await read().catch(() => null);
  const versionOf = (rows: typeof meta) => Number(rows?.results.find((row) => row.key === "schema_version")?.value ?? 0);
  if (versionOf(meta) < MIGRATIONS.length) {
    try {
      await migrate(env.DB);
    } catch (error) {
      // Duas instancias podem migrar juntas; a perdedora segue se a outra terminou.
      if (versionOf(await read().catch(() => null)) < MIGRATIONS.length) throw error;
    }
    meta = await read();
  }
  await syncAdmin(env, meta?.results.find((row) => row.key === "admin_fingerprint")?.value ?? null);
}

let ready: Promise<void> | null = null;

export function ensureReady(env: Bindings) {
  ready ??= prepare(env).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}
