import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildRecurringTransactionId, type CategoryDto, type ManagedUserDto } from "@gf/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS } from "../src/schema";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  createMember,
  createWallet,
  MEMBER_PASSWORD,
  pull,
  push,
  signIn,
  startApp,
  transactionEvent,
  uuid,
  type App,
  type Client
} from "./harness";

let app: App;
let admin: Client;
beforeAll(async () => {
  app = await startApp();
  admin = await signIn(app);
});
afterAll(() => app.stop());

const recurringEvent = (wallet: { id: string; accountId: string }, payload: Record<string, unknown> = {}, eventType = "RECURRING_EXPENSE_CREATED") => ({
  eventId: uuid(),
  eventType,
  payload: { id: uuid(), walletId: wallet.id, accountId: wallet.accountId, description: "Aluguel", amountCents: 150000, dayOfMonth: 5, startMonth: "2026-12", ...payload }
});

describe("administrador", () => {
  it("mudar ADMIN_PASSWORD no painel redefine a senha e derruba sessoes, sem apagar dados", async () => {
    const folder = await mkdtemp(join(tmpdir(), "gf-d1-"));
    try {
      const first = await startApp({}, folder);
      const session = await signIn(first);
      await createWallet(session, "Casa");
      await first.stop();

      const nextPassword = uuid();
      const second = await startApp({ ADMIN_PASSWORD: nextPassword }, folder);
      const old = second.client();
      old.cookies = session.cookies;
      expect((await old.request("/auth/session")).status).toBe(401);
      expect((await second.client().login(ADMIN_EMAIL, ADMIN_PASSWORD)).status).toBe(401);
      const renewed = await signIn(second, ADMIN_EMAIL, nextPassword);
      expect((await renewed.json<unknown[]>("/wallets")).body).toHaveLength(1);
      await second.stop();
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});

describe("carteiras e categorias", () => {
  it("cria carteira pronta para uso e so exclui quando vazia de pessoas", async () => {
    const wallet = await createWallet(admin, "Viagem");
    const { body: categories } = await admin.json<CategoryDto[]>(`/wallets/${wallet.id}/categories`);
    expect(categories.map((category) => category.name)).toContain("Alimentação");
    const member = await createMember(app, admin, wallet.id, "viajante@example.com");
    expect((await admin.request(`/wallets/${wallet.id}`, { method: "DELETE" })).status).toBe(409);

    const { body: users } = await admin.json<ManagedUserDto[]>("/users");
    const user = users.find((entry) => entry.email === "viajante@example.com");
    await push(member, wallet.id, [transactionEvent(wallet), recurringEvent(wallet)]);
    expect((await admin.request(`/users/${user?.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await member.request("/wallets")).status).toBe(401);
    expect((await pull(admin, wallet.id)).body.transactions).toHaveLength(1);

    expect((await admin.request(`/wallets/${wallet.id}`, { method: "DELETE" })).status).toBe(204);
    const db = await app.db();
    for (const table of ["transactions", "recurring_expenses", "sync_events", "categories", "accounts"]) {
      const row = await db.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE wallet_id = ?`).bind(wallet.id).first<{ total: number }>();
      expect(row?.total, table).toBe(0);
    }
  });

  it("recusa categoria repetida mesmo com acento ou maiuscula diferente", async () => {
    const wallet = await createWallet(admin, "Categorias");
    const create = (name: string) => admin.json(`/wallets/${wallet.id}/categories`, { method: "POST", body: { name, type: "EXPENSE" } });
    expect((await create("ALIMENTACAO")).status).toBe(409);
    expect((await create("Animais")).status).toBe(201);
  });

  it("excluir categoria move os lancamentos e avisa os outros aparelhos", async () => {
    const wallet = await createWallet(admin, "Mover");
    const { body } = await admin.json<CategoryDto[]>(`/wallets/${wallet.id}/categories`);
    const [from, to] = body.filter((category) => category.type === "EXPENSE");
    const income = body.find((category) => category.type === "INCOME");
    await push(admin, wallet.id, [
      transactionEvent(wallet, { categoryId: from?.id }),
      transactionEvent(wallet, { categoryId: from?.id }),
      recurringEvent(wallet, { categoryId: from?.id })
    ]);
    const before = (await pull(admin, wallet.id)).body.nextSeq;
    const remove = (reassignTo?: string) => admin.request(`/wallets/${wallet.id}/categories/${from?.id}`, { method: "DELETE", body: { reassignTo } });
    expect((await remove(income?.id)).status).toBe(400);
    expect((await remove(to?.id)).status).toBe(204);

    const { body: changes } = await pull(admin, wallet.id, before);
    const rows = [...changes.transactions, ...changes.recurringExpenses];
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.categoryId === to?.id)).toBe(true);
    expect(new Set(rows.map((row) => row.serverSeq)).size).toBe(3);
    expect(changes.nextSeq).toBe(Math.max(...rows.map((row) => row.serverSeq)));
  });
});

describe("usuarios", () => {
  it("redefinir senha derruba sessoes, e mudar de carteira troca o acesso", async () => {
    const first = await createWallet(admin, "Primeira");
    const second = await createWallet(admin, "Segunda");
    const member = await createMember(app, admin, first.id, "ana@example.com");
    const { body: users } = await admin.json<ManagedUserDto[]>("/users");
    const id = users.find((user) => user.email === "ana@example.com")?.id;

    await admin.request(`/users/${id}`, { method: "PATCH", body: { walletId: second.id, walletRole: "VIEWER" } });
    expect((await pull(member, first.id)).status).toBe(404);
    expect((await pull(member, second.id)).status).toBe(200);
    expect((await push(member, second.id, [transactionEvent(second)])).status).toBe(403);

    const password = uuid();
    await admin.request(`/users/${id}`, { method: "PATCH", body: { password } });
    expect((await member.request("/auth/session")).status).toBe(401);
    expect((await app.client("192.0.2.4").login("ana@example.com", MEMBER_PASSWORD)).status).toBe(401);
    expect((await app.client("192.0.2.4").login("ana@example.com", password)).status).toBe(200);
  });

  it("protege o admin e o e-mail unico", async () => {
    const wallet = await createWallet(admin, "Unico");
    const { body: users } = await admin.json<ManagedUserDto[]>("/users");
    const owner = users.find((user) => user.role === "ADMIN");
    expect((await admin.request(`/users/${owner?.id}`, { method: "DELETE" })).status).toBe(403);
    const duplicate = await admin.request("/users", {
      method: "POST",
      body: { name: "Clone", email: ADMIN_EMAIL.toUpperCase(), password: MEMBER_PASSWORD, walletId: wallet.id }
    });
    expect(duplicate.status).toBe(409);
  });
});

describe("sincronizacao", () => {
  it("reenviar a mesma fila nao duplica nem gera novidade", async () => {
    const wallet = await createWallet(admin, "Reenvio");
    const events = [recurringEvent(wallet), transactionEvent(wallet)];
    await push(admin, wallet.id, events);
    const first = await pull(admin, wallet.id);
    expect((await push(admin, wallet.id, events)).body).toEqual({ appliedCount: 2, rejected: [] });
    const second = await pull(admin, wallet.id);
    expect(second.body).toEqual(first.body);
    expect((await pull(admin, wallet.id, first.body.nextSeq)).body.transactions).toEqual([]);
  });

  it("aplica criar, editar e excluir na ordem, dentro da mesma fila", async () => {
    const wallet = await createWallet(admin, "Ordem");
    const id = uuid();
    await push(admin, wallet.id, [
      transactionEvent(wallet, { id }),
      transactionEvent(wallet, { id, amountCents: 2500, description: "Feira" }, "TRANSACTION_UPDATED")
    ]);
    expect((await pull(admin, wallet.id)).body.transactions[0]).toMatchObject({ amountCents: 2500, description: "Feira", deletedAt: null });
    await push(admin, wallet.id, [transactionEvent(wallet, { id }, "TRANSACTION_DELETED")]);
    expect((await pull(admin, wallet.id)).body.transactions[0]?.deletedAt).toBeTruthy();
  });

  it("um evento invalido nao impede os validos de entrar", async () => {
    const wallet = await createWallet(admin, "Invalidos");
    const bad = [transactionEvent(wallet, { amountCents: -5 }), transactionEvent(wallet, { amountCents: 1e15 }), transactionEvent(wallet, { description: "x".repeat(500) })];
    const { status, body } = await push(admin, wallet.id, [...bad, transactionEvent(wallet)]);
    expect(status).toBe(200);
    expect(body.appliedCount).toBe(1);
    expect(body.rejected.map((entry) => entry.eventId)).toEqual(bad.map((event) => event.eventId));
  });

  it("dois aparelhos gerando a mesma despesa mensal resultam em um lancamento", async () => {
    const wallet = await createWallet(admin, "Mensal");
    const recurring = recurringEvent(wallet);
    const id = buildRecurringTransactionId(recurring.payload.id, "2026-12");
    const occurrence = () => transactionEvent(wallet, { id, recurringExpenseId: recurring.payload.id, recurringMonth: "2026-12" });
    await push(admin, wallet.id, [recurring, occurrence()]);
    expect((await push(admin, wallet.id, [occurrence()])).body).toEqual({ appliedCount: 1, rejected: [] });
    expect((await pull(admin, wallet.id)).body.transactions).toHaveLength(1);
  });

  it("entrega historico grande em paginas, sem perder nem repetir", async () => {
    const wallet = await createWallet(admin, "Grande");
    for (let page = 0; page < 6; page += 1) {
      const { body } = await push(admin, wallet.id, Array.from({ length: 100 }, (_, index) => (index % 10 ? transactionEvent(wallet) : recurringEvent(wallet))));
      expect(body.appliedCount).toBe(100);
    }
    const ids: string[] = [];
    let since = 0;
    let pages = 0;
    for (let more = true; more; pages += 1) {
      const { body } = await pull(admin, wallet.id, since);
      ids.push(...body.transactions.map((row) => row.id), ...body.recurringExpenses.map((row) => row.id));
      since = body.nextSeq;
      more = body.hasMore;
    }
    expect(pages).toBe(2);
    expect(ids).toHaveLength(600);
    expect(new Set(ids).size).toBe(600);
  });
});

describe("atualizacao", () => {
  it("leva um banco da primeira versao para a atual sem perder dados", async () => {
    const old = await startApp();
    const id = uuid();
    const db = await old.db();
    await db.batch([
      db.prepare("CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID"),
      ...MIGRATIONS[0]!.map((sql) => db.prepare(sql)),
      db.prepare("INSERT INTO app_meta (key, value) VALUES ('schema_version', '1')"),
      db.prepare("INSERT INTO users VALUES ('u', 'antiga@example.com', 'Antiga', 'x', 'MEMBER', NULL, '2026-01-01', '2026-01-01')"),
      db.prepare("INSERT INTO wallets VALUES (?1, 'Antiga', 'u', 1, '2026-01-01', '2026-01-01')").bind(id),
      db
        .prepare(
          `INSERT INTO transactions (id, wallet_id, account_id, type, amount_cents, occurred_at, description, created_at, updated_at, server_seq)
           VALUES (?1, ?1, ?1, 'EXPENSE', 500, '2026-01-02T12:00:00.000Z', 'Padaria', '2026-01-02', '2026-01-02', 1)`
        )
        .bind(id)
    ]);
    const client = await signIn(old);
    expect((await client.json<{ wallet: { name: string } }[]>("/wallets")).body.map((entry) => entry.wallet.name)).toEqual(["Antiga"]);
    expect((await db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").first<{ value: string }>())?.value).toBe(String(MIGRATIONS.length));
    expect((await pull(client, id)).body.transactions).toMatchObject([{ description: "Padaria", amountCents: 500, installmentId: null }]);
    await old.stop();
  });
});
