import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS } from "../src/schema";
import { createMember, createWallet, pull, push, signIn, startApp, transactionEvent, uuid, type App, type Client } from "./harness";

let sent: string[] = [];
let app: App;
let admin: Client;
beforeAll(async () => {
  app = await startApp({}, undefined, (request) => {
    sent.push(request.url);
    return new Response(null, { status: 201 });
  });
  admin = await signIn(app);
});
afterAll(() => app.stop());
beforeEach(() => {
  sent = [];
});

const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const at = (days: number) => new Date(Date.parse(`${today}T12:00:00.000Z`) + days * 86_400_000).toISOString();
const daily = async () => (await app.mf.getWorker()).scheduled({ cron: "0 11 * * *" });
const setup = async (name: string) => {
  const wallet = await createWallet(admin, name);
  const partner = await createMember(app, admin, wallet.id, `${uuid()}@example.com`, "EDITOR", `198.51.100.${Math.ceil(Math.random() * 250)}`);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${uuid()}`;
  await partner.request("/push/subscriptions", { method: "POST", body: { endpoint } });
  const message = async () => (await partner.json<{ body: string; url: string; tag?: string }>("/push/message")).body;
  return { wallet, partner, endpoint, message };
};

describe("pagamento", () => {
  it("vai e volta na sincronizacao, e a versao antiga do app nao apaga", async () => {
    const { wallet } = await setup("Pagamento");
    const event = transactionEvent(wallet, { paidAt: at(0) });
    await push(admin, wallet.id, [event]);
    const read = async () => (await pull(admin, wallet.id)).body.transactions[0];
    expect((await read())?.paidAt).toBe(at(0));
    const { paidAt: _, ...old } = event.payload as typeof event.payload & { paidAt: string };
    await push(admin, wallet.id, [{ eventId: uuid(), eventType: "TRANSACTION_UPDATED", payload: { ...old, description: "Editado" } }]);
    expect(await read()).toMatchObject({ description: "Editado", paidAt: at(0) });
    await push(admin, wallet.id, [{ eventId: uuid(), eventType: "TRANSACTION_UPDATED", payload: { ...old, paidAt: null } }]);
    expect((await read())?.paidAt).toBeNull();
  });

  it("recusa receita paga", async () => {
    const { wallet } = await setup("Receita");
    expect((await push(admin, wallet.id, [transactionEvent(wallet, { type: "INCOME", paidAt: at(0) })])).body.rejected).toHaveLength(1);
  });
});

describe("lembrete diario", () => {
  it("avisa so a familia da conta, sem valores, ate ser paga", async () => {
    const home = await setup("Lembrete");
    const neighbor = await setup("Vizinhos");
    const bill = transactionEvent(home.wallet, { description: "Aluguel", occurredAt: at(0) });
    await push(admin, home.wallet.id, [
      bill,
      transactionEvent(home.wallet, { description: "Luz", occurredAt: at(-3) }),
      transactionEvent(home.wallet, { description: "Gás", occurredAt: at(-2) }),
      transactionEvent(home.wallet, { description: "Longe", occurredAt: at(5) }),
      transactionEvent(home.wallet, { description: "Quitada", occurredAt: at(0), paidAt: at(0) })
    ]);
    await daily();
    expect(sent).toContain(home.endpoint);
    expect(sent).not.toContain(neighbor.endpoint);
    expect(await home.message()).toEqual({ body: "Aluguel vence hoje. 2 contas venceram e ainda não foram pagas.", url: `/wallets/${home.wallet.id}/upcoming`, tag: "contas" });
    expect((await neighbor.message()).url).toBe("/");

    const paid = (await pull(admin, home.wallet.id)).body.transactions.map((row) => ({ eventId: uuid(), eventType: "TRANSACTION_UPDATED", payload: { ...row, paidAt: at(0) } }));
    await push(admin, home.wallet.id, paid);
    sent = [];
    await daily();
    expect(sent).not.toContain(home.endpoint);
  });

  it("nao deixa ninguem de fora quando outra carteira tem muitas contas atrasadas", async () => {
    const busy = await setup("Cheia");
    const quiet = await setup("Tranquila");
    for (let page = 0; page < 3; page += 1) await push(admin, busy.wallet.id, Array.from({ length: 100 }, () => transactionEvent(busy.wallet, { occurredAt: at(-30) })));
    await push(admin, quiet.wallet.id, [transactionEvent(quiet.wallet, { occurredAt: at(0) })]);
    await daily();
    expect(sent).toContain(quiet.endpoint);
  });

  it("lembra a conta fixa mesmo que ninguem tenha aberto o app neste mes", async () => {
    const { wallet, message, endpoint } = await setup("Fechado");
    const id = uuid();
    const rule = { id, walletId: wallet.id, accountId: wallet.accountId, description: "Internet", amountCents: 9900, dayOfMonth: Number(today.slice(8)), startMonth: "2026-01" };
    await push(admin, wallet.id, [{ eventId: uuid(), eventType: "RECURRING_EXPENSE_CREATED", payload: rule }]);
    await daily();
    expect(sent).toContain(endpoint);
    expect((await message()).body).toBe("Internet vence hoje.");
    // Excluida de proposito neste mes: nao lembra.
    const occurrence = transactionEvent(wallet, { recurringExpenseId: id, recurringMonth: today.slice(0, 7), occurredAt: at(0) });
    await push(admin, wallet.id, [occurrence, { ...occurrence, eventId: uuid(), eventType: "TRANSACTION_DELETED" }]);
    sent = [];
    await daily();
    expect(sent).not.toContain(endpoint);
  });
});

describe("lista de descricoes", () => {
  it("excluir vale para a carteira toda, e so para ela", async () => {
    const { wallet, partner } = await setup("Descricoes");
    const other = await createWallet(admin, "Outra");
    const hide = (walletId: string) => ({ eventId: uuid(), eventType: "DESCRIPTION_HIDDEN", payload: { id: uuid(), walletId, description: " Pão  Francês" } });
    const event = hide(wallet.id);
    expect((await push(admin, wallet.id, [event, transactionEvent(wallet)])).body).toEqual({ appliedCount: 2, rejected: [] });
    const { body } = await pull(partner, wallet.id);
    expect(body.hiddenDescriptions).toEqual([{ walletId: wallet.id, key: "pao frances", hiddenAt: expect.any(String) }]);
    expect((await pull(partner, wallet.id, body.nextSeq)).body.hiddenDescriptions).toEqual([]);
    await push(admin, wallet.id, [event]);
    expect((await pull(partner, wallet.id)).body.nextSeq).toBe(body.nextSeq);
    expect((await push(partner, wallet.id, [hide(other.id)])).body.rejected).toMatchObject([{ reason: "WALLET_MISMATCH" }]);
    expect((await pull(admin, other.id)).body.hiddenDescriptions).toEqual([]);
  });
});

describe("descricao excluida e usada de novo na mesma fila", () => {
  it("vale a ordem em que a pessoa fez, e a repeticao automatica nao conta como uso", async () => {
    const { wallet } = await setup("Ordem");
    const hide = () => ({ eventId: uuid(), eventType: "DESCRIPTION_HIDDEN", payload: { id: uuid(), walletId: wallet.id, description: "Feira" } });
    const hidden = async () => (await pull(admin, wallet.id)).body.hiddenDescriptions.map((entry) => entry.key);
    await push(admin, wallet.id, [hide(), transactionEvent(wallet, { description: "Feira" })]);
    expect(await hidden()).toEqual([]);
    await push(admin, wallet.id, [transactionEvent(wallet, { description: "Feira" }), hide(), transactionEvent(wallet, { description: "Feira", recurringExpenseId: uuid(), recurringMonth: "2026-12" })]);
    expect(await hidden()).toEqual(["feira"]);
  });
});

describe("atualizacao", () => {
  it("trata o passado como pago e deixa as contas deste mes para confirmar", async () => {
    const old = await startApp();
    const db = await old.db();
    const wallet = uuid();
    const month = today.slice(0, 7);
    const add = (description: string, day: string, rule: string | null = null) =>
      db
        .prepare(
          `INSERT INTO transactions (id, wallet_id, account_id, type, amount_cents, occurred_at, description, recurring_expense_id, recurring_month, created_at, updated_at, server_seq)
           VALUES (?1, ?2, 'a', 'EXPENSE', 500, ?3, ?4, ?5, ?6, '2026', '2026', 1)`
        )
        .bind(uuid(), wallet, `${day}T12:00:00.000Z`, description, rule, rule && day.slice(0, 7));
    await db.batch([
      db.prepare("CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)"),
      ...[...MIGRATIONS[0]!, ...MIGRATIONS[1]!].map((sql) => db.prepare(sql)),
      db.prepare("INSERT INTO app_meta (key, value) VALUES ('schema_version', '2')"),
      db.prepare("INSERT INTO wallets VALUES (?1, 'Antiga', 'u', 1, '2026', '2026')").bind(wallet),
      add("Feira", `${month}-01`),
      add("Futuro", at(40).slice(0, 10)),
      add("Luz deste mês", `${month}-01`, uuid()),
      add("Luz antiga", "2020-01-05", uuid())
    ]);
    const client = await signIn(old);
    const rows = (await pull(client, wallet)).body.transactions;
    expect(rows.filter((row) => row.paidAt).map((row) => row.description).sort()).toEqual(["Feira", "Luz antiga"]);
    await old.stop();
  });
});
