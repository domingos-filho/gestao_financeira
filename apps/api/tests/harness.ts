import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { SyncEventType, TransactionType, type SyncPullResponseDto, type WalletEntryDto } from "@gf/shared";

export const ORIGIN = "https://uniconta.test";
export const ADMIN_EMAIL = "admin@example.com";
// Gerados a cada execucao: nenhum segredo fica no repositorio.
export const ADMIN_PASSWORD = randomBytes(12).toString("hex");
export const MEMBER_PASSWORD = randomBytes(12).toString("hex");
const AUTH_SECRET = randomBytes(32).toString("hex");

const scriptPath = fileURLToPath(new URL("../dist/_worker.js", import.meta.url));

export type Options = { method?: string; body?: unknown; raw?: BodyInit; headers?: Record<string, string>; ip?: string };

/** Navegador minimo: guarda cookies e manda Origin, como um navegador de verdade. */
export class Client {
  cookies = new Map<string, string>();
  constructor(
    private readonly mf: Miniflare,
    public ip = "203.0.113.10"
  ) {}

  async request(path: string, { method = "GET", body, raw, headers = {}, ip = this.ip }: Options = {}) {
    const response = await this.mf.dispatchFetch(`${ORIGIN}/api${path}`, {
      method,
      headers: {
        "cf-connecting-ip": ip,
        ...(method === "GET" ? {} : { origin: ORIGIN, "content-type": "application/json" }),
        ...(this.cookies.size ? { cookie: [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; ") } : {}),
        ...headers
      },
      body: (raw ?? (body === undefined ? undefined : JSON.stringify(body))) as never
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = cookie.split("; ");
      const [name = "", value = ""] = pair.split("=");
      if (attributes.includes("Max-Age=0") || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  async json<T>(path: string, options?: Options) {
    const response = await this.request(path, options);
    return { status: response.status, headers: response.headers, body: (await response.json().catch(() => null)) as T };
  }

  login(email: string, password: string, ip?: string) {
    return this.json<{ code?: string; message?: string }>("/auth/login", { method: "POST", body: { email, password }, ip });
  }
}

export async function startApp(overrides: Record<string, string> = {}, persist?: string, outbound?: (request: Request) => Response | Promise<Response>) {
  const mf = new Miniflare({
    ...convertV4MiniflareOptions({
      modules: true,
      scriptPath,
      compatibilityDate: "2026-12-01",
      d1Databases: ["DB"],
      ...(outbound ? { outboundService: outbound as never } : {}),
      bindings: { ADMIN_EMAIL, ADMIN_PASSWORD, AUTH_SECRET, ...overrides }
    }),
    ...(persist ? { resourcePersistencePath: persist } : {})
  });
  const client = (ip?: string) => new Client(mf, ip);
  return { mf, client, db: () => mf.getD1Database("DB"), stop: () => mf.dispose() };
}

export type App = Awaited<ReturnType<typeof startApp>>;

export async function signIn(app: App, email = ADMIN_EMAIL, password = ADMIN_PASSWORD, ip?: string) {
  const client = app.client(ip);
  const { status } = await client.login(email, password);
  if (status !== 200) throw new Error(`login failed with ${status}`);
  return client;
}

export async function createWallet(admin: Client, name: string) {
  const { body } = await admin.json<WalletEntryDto>("/wallets", { method: "POST", body: { name } });
  return { id: body.wallet.id, accountId: body.wallet.accounts[0]?.id ?? "" };
}

export async function createMember(app: App, admin: Client, walletId: string, email: string, walletRole = "EDITOR", ip?: string) {
  const { status } = await admin.json("/users", {
    method: "POST",
    body: { name: "Pessoa", email, password: MEMBER_PASSWORD, walletId, walletRole }
  });
  if (status !== 201) throw new Error(`create user failed with ${status}`);
  return signIn(app, email, MEMBER_PASSWORD, ip);
}

export const uuid = () => crypto.randomUUID();

export function transactionEvent(wallet: { id: string; accountId: string }, payload: Record<string, unknown> = {}, eventType: string = SyncEventType.TRANSACTION_CREATED) {
  return {
    eventId: uuid(),
    eventType,
    payload: {
      id: uuid(),
      walletId: wallet.id,
      accountId: wallet.accountId,
      type: TransactionType.EXPENSE,
      amountCents: 1000,
      occurredAt: "2026-12-10T12:00:00.000Z",
      description: "Mercado",
      ...payload
    }
  };
}

export const push = (client: Client, walletId: string, events: unknown[]) =>
  client.json<{ appliedCount: number; rejected: { eventId: string; reason: string }[]; code?: string }>("/sync/push", {
    method: "POST",
    body: { deviceId: "device", walletId, events }
  });

export const pull = (client: Client, walletId: string, since = 0) =>
  client.json<SyncPullResponseDto>(`/sync/pull?walletId=${walletId}&sinceSeq=${since}`);
