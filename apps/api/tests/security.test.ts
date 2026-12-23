import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  createMember,
  createWallet,
  MEMBER_PASSWORD,
  ORIGIN,
  pull,
  push,
  signIn,
  startApp,
  transactionEvent,
  uuid,
  type App
} from "./harness";

let app: App;
beforeEach(async () => {
  app = await startApp();
});
afterEach(() => app.stop());

describe("configuracao", () => {
  it("recusa funcionar sem segredos fortes e nao revela valores", async () => {
    const weak = await startApp({ AUTH_SECRET: "curto", ADMIN_PASSWORD: "123" });
    try {
      const { status, body } = await weak.client().json<{ code: string; missing: string[] }>("/auth/session");
      expect(status).toBe(503);
      expect(body.code).toBe("SETUP_REQUIRED");
      expect(body.missing).toEqual(["AUTH_SECRET", "ADMIN_PASSWORD"]);
      expect(JSON.stringify(body)).not.toContain("curto");
    } finally {
      await weak.stop();
    }
  });
});

describe("invasao por senha", () => {
  it("bloqueia forca bruta depois de 5 erros, mesmo com a senha certa em seguida", async () => {
    const attacker = app.client();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await attacker.login(ADMIN_EMAIL, `errada-${attempt}`)).status).toBe(401);
    }
    const blocked = await attacker.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("nao deixa tentativas em paralelo furarem o limite", async () => {
    const attacker = app.client();
    const results = await Promise.all(Array.from({ length: 15 }, (_, index) => attacker.login(ADMIN_EMAIL, `errada-${index}`)));
    expect(results.filter((result) => result.status === 401).length).toBeLessThanOrEqual(5);
  });

  it("bloqueia lista de senhas vazadas: muitas contas a partir do mesmo IP", async () => {
    const attacker = app.client();
    const statuses: number[] = [];
    for (let index = 0; index < 35; index += 1) statuses.push((await attacker.login(`pessoa${index}@example.com`, "senha")).status);
    expect(statuses.filter((status) => status === 401).length).toBeLessThanOrEqual(30);
    expect(statuses.at(-1)).toBe(429);
  });

  it("ataque distribuido nao tranca o dono em um aparelho conhecido", async () => {
    const owner = await signIn(app);
    await owner.request("/auth/logout", { method: "POST" });
    let last = 0;
    for (let index = 0; index < 52; index += 1) {
      last = (await app.client(`198.51.100.${index}`).login(ADMIN_EMAIL, "errada-sempre")).status;
    }
    expect(last).toBe(429);
    expect((await owner.login(ADMIN_EMAIL, ADMIN_PASSWORD)).status).toBe(200);
  });

  it("para de gravar no banco quando ja esta bloqueado, preservando a cota gratuita", async () => {
    const attacker = app.client();
    for (let attempt = 0; attempt < 6; attempt += 1) await attacker.login(ADMIN_EMAIL, "errada-sempre");
    const db = await app.db();
    const total = () => db.prepare("SELECT SUM(count) AS total FROM rate_limits").first<{ total: number }>();
    const before = await total();
    for (let attempt = 0; attempt < 5; attempt += 1) await attacker.login(ADMIN_EMAIL, "errada-sempre");
    expect(await total()).toEqual(before);
  });

  it("trocar de endereco dentro do mesmo bloco IPv6 nao zera o limite", async () => {
    const attacker = app.client();
    for (let attempt = 0; attempt < 5; attempt += 1) await attacker.login(ADMIN_EMAIL, "errada", `2001:db8:1:2::${attempt + 1}`);
    expect((await attacker.login(ADMIN_EMAIL, "errada", "2001:db8:1:2:ffff::1")).status).toBe(429);
    expect((await attacker.login(ADMIN_EMAIL, "errada", "2001:db8:1:3::1")).status).toBe(401);
  });

  it("nao revela quais e-mails existem", async () => {
    const known = await app.client().login(ADMIN_EMAIL, "errada-sempre");
    const unknown = await app.client().login("ninguem@example.com", "errada-sempre");
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(JSON.stringify(known.body)).not.toContain(ADMIN_EMAIL);
  });
});

describe("roubo de credencial e de sessao", () => {
  it("entrega a sessao so em cookie protegido", async () => {
    const response = await app.client().request("/auth/login", { method: "POST", body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith("__Host-gf_session=")) ?? "";
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) expect(cookie).toContain(attribute);
    const token = cookie.split(";")[0]?.split("=")[1] ?? "";
    expect(token).toHaveLength(43);
    expect(await response.text()).not.toContain(token);
  });

  it("o banco vazado nao contem senha, token, e-mail tentado nem IP", async () => {
    const client = await signIn(app);
    const db = await app.db();
    const dump: unknown[] = [];
    for (const table of ["users", "sessions", "rate_limits", "app_meta"]) dump.push((await db.prepare(`SELECT * FROM ${table}`).all()).results);
    const text = JSON.stringify(dump);
    expect(text).not.toContain(ADMIN_PASSWORD);
    expect(text).not.toContain(client.cookies.get("__Host-gf_session"));
    expect(JSON.stringify(dump[2])).not.toContain("203.0.113.10");
    expect(text).toContain("v1$");
  });

  it("sair invalida o cookie copiado por outra pessoa", async () => {
    const client = await signIn(app);
    const thief = app.client();
    thief.cookies = new Map(client.cookies);
    expect((await thief.request("/auth/session")).status).toBe(200);
    await client.request("/auth/logout", { method: "POST" });
    expect((await thief.request("/auth/session")).status).toBe(401);
  });

  it("trocar a senha derruba os outros aparelhos e exige a senha atual", async () => {
    const mine = await signIn(app);
    const other = await signIn(app);
    const next = uuid();
    const wrong = await mine.json("/auth/password", { method: "POST", body: { currentPassword: "errada", newPassword: next } });
    expect(wrong.status).toBe(400);
    expect((await mine.request("/auth/password", { method: "POST", body: { currentPassword: ADMIN_PASSWORD, newPassword: next } })).status).toBe(204);
    expect((await other.request("/auth/session")).status).toBe(401);
    expect((await mine.request("/auth/session")).status).toBe(200);
    expect((await app.client().login(ADMIN_EMAIL, next)).status).toBe(200);
  });

  it("sessao vencida para de valer", async () => {
    const client = await signIn(app);
    await (await app.db()).prepare("UPDATE sessions SET last_seen_at = ?").bind(Date.now() - 31 * 86_400_000).run();
    expect((await client.request("/auth/session")).status).toBe(401);
  });
});

describe("injecao de SQL", () => {
  const attacks = ["' OR '1'='1", "'; DROP TABLE users; --", '" OR 1=1 --', "x') UNION SELECT password_hash FROM users --"];

  it("nao autentica nem quebra com texto malicioso no login", async () => {
    for (const attack of attacks) {
      expect((await app.client().login(attack, attack)).status).toBe(400);
      expect((await app.client(uuid()).login("alguem@example.com", attack)).status).toBe(401);
    }
  });

  it("guarda o texto como texto em carteira, categoria e lancamento", async () => {
    const admin = await signIn(app);
    const wallet = await createWallet(admin, "Casa");
    for (const attack of attacks) {
      expect((await admin.request(`/wallets/${wallet.id}`, { method: "PATCH", body: { name: attack } })).status).toBe(200);
      expect((await admin.request(`/wallets/${wallet.id}/categories`, { method: "POST", body: { name: attack, type: "EXPENSE" } })).status).toBe(201);
      expect((await push(admin, wallet.id, [transactionEvent(wallet, { description: attack })])).body.appliedCount).toBe(1);
      expect((await admin.request(`/wallets/${encodeURIComponent(attack)}/categories`)).status).toBe(404);
      expect((await admin.request(`/sync/pull?walletId=${wallet.id}&sinceSeq=${encodeURIComponent(attack)}`)).status).toBe(400);
    }
    const { body } = await pull(admin, wallet.id);
    expect(body.transactions.map((row) => row.description).sort()).toEqual([...attacks].sort());
    expect((await admin.request("/users")).status).toBe(200);
  });
});

describe("acesso a dados de outra familia", () => {
  it("esconde a carteira alheia em todas as rotas", async () => {
    const admin = await signIn(app);
    const mine = await createWallet(admin, "Minha");
    const other = await createWallet(admin, "Alheia");
    const member = await createMember(app, admin, mine.id, "membro@example.com");
    const targets: [string, string, unknown?][] = [
      ["GET", `/wallets/${other.id}/categories`],
      ["POST", `/wallets/${other.id}/categories`, { name: "Nova", type: "EXPENSE" }],
      ["GET", `/sync/pull?walletId=${other.id}&sinceSeq=0`],
      ["POST", "/sync/push", { deviceId: "d", walletId: other.id, events: [transactionEvent(other)] }]
    ];
    for (const [method, path, body] of targets) expect((await member.request(path, { method, body })).status, path).toBe(404);
    const { body } = await member.json<{ wallet: { id: string } }[]>("/wallets");
    expect(body.map((entry) => entry.wallet.id)).toEqual([mine.id]);
  });

  it("impede alterar lancamento de outra carteira pelo id (falha da versao antiga)", async () => {
    const admin = await signIn(app);
    const mine = await createWallet(admin, "Minha");
    const other = await createWallet(admin, "Alheia");
    const member = await createMember(app, admin, mine.id, "membro@example.com");
    const victim = transactionEvent(other, { description: "Original", amountCents: 5000 });
    await push(admin, other.id, [victim]);

    for (const type of ["TRANSACTION_UPDATED", "TRANSACTION_DELETED", "TRANSACTION_CREATED"]) {
      const { body } = await push(member, mine.id, [transactionEvent(mine, { id: victim.payload.id, amountCents: 1 }, type)]);
      expect(body.rejected[0]?.reason).toBe("NOT_ALLOWED");
    }
    const mismatch = await push(member, mine.id, [transactionEvent(other)]);
    expect(mismatch.body.rejected[0]?.reason).toBe("WALLET_MISMATCH");
    const { body } = await pull(admin, other.id);
    expect(body.transactions).toHaveLength(1);
    expect(body.transactions[0]).toMatchObject({ description: "Original", amountCents: 5000, deletedAt: null });
  });

  it("nao aceita categoria nem conta de outra carteira", async () => {
    const admin = await signIn(app);
    const mine = await createWallet(admin, "Minha");
    const other = await createWallet(admin, "Alheia");
    const { body: categories } = await admin.json<{ id: string }[]>(`/wallets/${other.id}/categories`);
    await push(admin, mine.id, [transactionEvent(mine, { categoryId: categories[0]?.id, accountId: other.accountId })]);
    const { body } = await pull(admin, mine.id);
    expect(body.transactions[0]).toMatchObject({ categoryId: null, accountId: mine.accountId });
    expect((await admin.request(`/wallets/${mine.id}/categories/${categories[0]?.id}`, { method: "PATCH", body: { name: "Invadida" } })).status).toBe(404);
  });
});

describe("escalada de privilegio", () => {
  it("membro nao usa rotas de admin e leitor nao escreve", async () => {
    const admin = await signIn(app);
    const wallet = await createWallet(admin, "Casa");
    const viewer = await createMember(app, admin, wallet.id, "leitor@example.com", "VIEWER");
    const { body: me } = await viewer.json<{ user: { id: string } }>("/auth/session");
    const attempts: [string, string, unknown?][] = [
      ["GET", "/users"],
      ["POST", "/users", { name: "Eu", email: "eu@example.com", password: MEMBER_PASSWORD, walletId: wallet.id }],
      ["PATCH", `/users/${me.user.id}`, { walletRole: "EDITOR" }],
      ["DELETE", `/users/${me.user.id}`],
      ["POST", "/wallets", { name: "Minha" }],
      ["PATCH", `/wallets/${wallet.id}`, { name: "Outra" }],
      ["DELETE", `/wallets/${wallet.id}`],
      ["POST", `/wallets/${wallet.id}/categories`, { name: "Nova", type: "EXPENSE" }],
      ["POST", "/sync/push", { deviceId: "d", walletId: wallet.id, events: [transactionEvent(wallet)] }]
    ];
    for (const [method, path, body] of attempts) expect((await viewer.request(path, { method, body })).status, `${method} ${path}`).toBe(403);
  });

  it("recusa campos extras que tentem virar admin", async () => {
    const admin = await signIn(app);
    const wallet = await createWallet(admin, "Casa");
    const body = { name: "Eu", email: "eu@example.com", password: MEMBER_PASSWORD, walletId: wallet.id };
    expect((await admin.request("/users", { method: "POST", body: { ...body, role: "ADMIN" } })).status).toBe(400);
    expect((await admin.request("/users", { method: "POST", body: { ...body, walletRole: "ADMIN" } })).status).toBe(400);
  });

  it("toda rota privada exige sessao", async () => {
    for (const path of ["/auth/session", "/wallets", "/users", `/wallets/${uuid()}/categories`, "/push/key", "/push/message", `/sync/pull?walletId=${uuid()}`]) {
      expect((await app.client().request(path)).status, path).toBe(401);
    }
  });
});

describe("pedidos forjados e sobrecarga", () => {
  it("bloqueia escrita vinda de outro site ou sem origem", async () => {
    const admin = await signIn(app);
    for (const origin of ["https://site-malicioso.example", "null", ""]) {
      expect((await admin.request("/wallets", { method: "POST", body: { name: "Forjada" }, headers: { origin } })).status).toBe(403);
    }
    const form = await admin.request("/wallets", { method: "POST", raw: "name=Forjada", headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(form.status).toBe(415);
    expect((await admin.json<unknown[]>("/wallets")).body).toEqual([]);
  });

  it("recusa corpo gigante, lista gigante e JSON quebrado", async () => {
    const admin = await signIn(app);
    const wallet = await createWallet(admin, "Casa");
    expect((await admin.request("/wallets", { method: "POST", raw: JSON.stringify({ name: "x".repeat(300_000) }) })).status).toBe(413);
    expect((await admin.request("/wallets", { method: "POST", raw: "{" })).status).toBe(400);
    expect((await push(admin, wallet.id, Array.from({ length: 101 }, () => transactionEvent(wallet)))).status).toBe(400);
  });

  it("limita rajadas por IP sem consultar o banco", async () => {
    const flood = app.client();
    const statuses = await Promise.all(Array.from({ length: 320 }, async () => (await flood.request("/auth/session")).status));
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(20);
    expect((await app.client("198.51.100.7").request("/auth/session")).status).toBe(401);
  });

  it("nao expoe detalhes internos e envia cabecalhos de protecao", async () => {
    const admin = await signIn(app);
    await (await app.db()).prepare("ALTER TABLE wallets RENAME TO wallets_x").run();
    const { status, headers, body } = await admin.json<{ message: string }>("/wallets");
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toMatch(/sql|table|wallets/i);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(headers.get("access-control-allow-origin")).toBeNull();
    expect(ORIGIN).toMatch(/^https/);
  });
});
