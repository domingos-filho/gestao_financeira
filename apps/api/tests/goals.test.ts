import { GoalLevel, type CategoryDto } from "@gf/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMember, createWallet, pull, push, signIn, startApp, transactionEvent, uuid, type App, type Client } from "./harness";

type Sent = { url: string; authorization: string; body: string };
let sent: Sent[] = [];
let status = 201;
let app: App;
let admin: Client;

beforeAll(async () => {
  app = await startApp({}, undefined, async (request) => {
    sent.push({ url: request.url, authorization: request.headers.get("authorization") ?? "", body: await request.text() });
    return new Response(null, { status });
  });
  admin = await signIn(app);
});
afterAll(() => app.stop());
beforeEach(() => {
  sent = [];
  status = 201;
});

const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const occurredAt = `${day}T12:00:00.000Z`;
const lastMonth = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 2, 10, 12)).toISOString();
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
const endpoint = () => `https://fcm.googleapis.com/fcm/send/${uuid()}`;
const subscribe = (client: Client, url: string) => client.request("/push/subscriptions", { method: "POST", body: { endpoint: url } });

async function setup(name: string) {
  const wallet = await createWallet(admin, name);
  const partner = await createMember(app, admin, wallet.id, `${uuid()}@example.com`, "EDITOR", `198.51.100.${Math.ceil(Math.random() * 250)}`);
  const { body } = await admin.json<CategoryDto[]>(`/wallets/${wallet.id}/categories`);
  const category = body.find((entry) => entry.name === "Mercado")!;
  const limit = (cents: number | null, id = category.id) =>
    admin.json<CategoryDto>(`/wallets/${wallet.id}/categories/${id}`, { method: "PATCH", body: { monthlyLimitCents: cents } });
  const spend = async (amountCents: number, extra: object = {}) => {
    const event = transactionEvent(wallet, { amountCents, categoryId: category.id, occurredAt, ...extra });
    await push(admin, wallet.id, [event]);
    await settle();
    return event;
  };
  return { wallet, partner, category, categories: body, limit, spend };
}

describe("metas", () => {
  it("guarda, troca e remove a meta, so em despesas", async () => {
    const { limit, categories } = await setup("Guardar");
    expect((await limit(100000)).body.monthlyLimitCents).toBe(100000);
    expect((await limit(null)).body.monthlyLimitCents).toBeNull();
    expect((await limit(-1)).status).toBe(400);
    expect((await limit(1000, categories.find((entry) => entry.type === "INCOME")!.id)).status).toBe(400);
  });

  it("avisa a outra pessoa uma vez por nivel, e nao quem lancou", async () => {
    const { partner, limit, spend, wallet } = await setup("Avisos");
    const theirs = endpoint();
    const mine = endpoint();
    expect((await subscribe(partner, theirs)).status).toBe(204);
    expect((await subscribe(admin, mine)).status).toBe(204);
    await limit(100000);

    await spend(50000);
    expect(sent).toHaveLength(0);
    await spend(30000);
    expect(sent.map((entry) => entry.url)).toEqual([theirs]);
    expect((await partner.json<object>("/push/message")).body).toEqual({ body: "Mercado está perto da meta.", url: `/wallets/${wallet.id}/goals` });
    await spend(1000);
    expect(sent).toHaveLength(1);
    const big = await spend(40000);
    expect(sent).toHaveLength(2);
    expect((await partner.json<{ body: string }>("/push/message")).body.body).toBe("Mercado passou da meta.");

    // Corrigiu o gasto e passou de novo: volta a avisar.
    await push(admin, wallet.id, [{ ...big, eventId: uuid(), eventType: "TRANSACTION_DELETED" }]);
    await settle();
    expect(sent).toHaveLength(2);
    await spend(40000);
    expect(sent).toHaveLength(3);
  });

  it("ignora gastos de outro mes e de outra categoria", async () => {
    const { partner, limit, spend, categories } = await setup("Fora");
    await subscribe(partner, endpoint());
    await limit(1000);
    await spend(5000, { occurredAt: lastMonth });
    await spend(5000, { categoryId: categories.find((entry) => entry.name === "Lazer")!.id });
    expect(sent).toHaveLength(0);
  });

  it("aumentar a meta rebaixa o nivel guardado", async () => {
    const { limit, spend, category } = await setup("Rebaixar");
    await limit(1000);
    await spend(2000);
    await limit(100000);
    await settle();
    const row = await (await app.db()).prepare("SELECT level FROM goal_alerts WHERE category_id = ?1").bind(category.id).first<{ level: number }>();
    expect(row?.level).toBe(GoalLevel.OK);
  });
});

describe("notificacoes", () => {
  it("assina com a chave publica entregue ao aparelho e nao manda dado nenhum", async () => {
    const { partner, limit, spend } = await setup("Assinatura");
    const { body } = await partner.json<{ publicKey: string }>("/push/key");
    await subscribe(partner, endpoint());
    await limit(1000);
    await spend(2000);
    const [request] = sent;
    expect(request?.body).toBe("");
    const [, token = "", key] = /^vapid t=(.+), k=(.+)$/.exec(request?.authorization ?? "") ?? [];
    expect(key).toBe(body.publicKey);
    const [head = "", claims = "", signature = ""] = token.split(".");
    const publicKey = await crypto.subtle.importKey("raw", Buffer.from(body.publicKey, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, Buffer.from(signature, "base64url"), Buffer.from(`${head}.${claims}`));
    expect(valid).toBe(true);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://uniconta.test" });
  });

  it("guarda a chave privada cifrada", async () => {
    const row = await (await app.db()).prepare("SELECT value FROM app_meta WHERE key = 'vapid'").first<{ value: string }>();
    expect(row?.value).toMatch(/^[\w-]+\.[\w-]+$/);
    expect(Buffer.from(row?.value.split(".")[1] ?? "", "base64url").toString("latin1")).not.toContain("P-256");
  });

  it("recusa enderecos que nao sao de servicos de push", async () => {
    for (const url of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://127.0.0.1/x"]) {
      expect((await subscribe(admin, url)).status).toBe(400);
    }
  });

  it("para de avisar quem saiu e quem desinstalou", async () => {
    const { partner, limit, spend } = await setup("Saida");
    const db = await app.db();
    const url = endpoint();
    const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM push_subscriptions WHERE endpoint = ?1").bind(url).first<{ n: number }>())?.n;
    await subscribe(partner, url);
    await limit(1000);
    status = 410;
    await spend(900);
    expect(await count()).toBe(0);

    status = 201;
    await subscribe(partner, url);
    expect(await count()).toBe(1);
    await partner.request("/auth/logout", { method: "POST" });
    expect(await count()).toBe(0);
  });

  it("nao mostra metas de carteira alheia", async () => {
    const { limit, spend } = await setup("Particular");
    await limit(1000);
    await spend(2000);
    const { partner: outsider } = await setup("Vizinho");
    expect((await outsider.json<{ url: string }>("/push/message")).body.url).toBe("/");
  });
});

describe("parcelas", () => {
  it("vao e voltam na sincronizacao", async () => {
    const wallet = await createWallet(admin, "Parcelas");
    const installmentId = uuid();
    await push(admin, wallet.id, [transactionEvent(wallet, { installmentId, installmentNumber: 3, installmentCount: 10 })]);
    expect((await pull(admin, wallet.id)).body.transactions[0]).toMatchObject({ installmentId, installmentNumber: 3, installmentCount: 10 });
  });
});
