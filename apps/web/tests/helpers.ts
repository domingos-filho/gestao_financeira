import { CategoryType, TransactionType, type CategoryDto } from "@gf/shared";
import { vi } from "vitest";
import type { TransactionLocal } from "../src/lib/db";

export const WALLET = "3f1c1f5e-0d1a-4c55-9b1e-0a4f7a1d0001";
export const ACCOUNT = "3f1c1f5e-0d1a-4c55-9b1e-0a4f7a1d0002";

export const row = (changes: Partial<TransactionLocal> = {}): TransactionLocal => ({
  id: crypto.randomUUID(),
  walletId: WALLET,
  accountId: ACCOUNT,
  type: TransactionType.EXPENSE,
  amountCents: 1000,
  occurredAt: "2026-07-10T12:00:00.000Z",
  description: "Feira",
  categoryId: null,
  counterpartyAccountId: null,
  recurringExpenseId: null,
  recurringMonth: null,
  installmentId: null,
  installmentNumber: null,
  installmentCount: null,
  deletedAt: null,
  paidAt: null,
  createdAt: "2026-07-10T12:00:00.000Z",
  updatedAt: "2026-07-10T12:00:00.000Z",
  serverSeq: null,
  ...changes
});

export const category = (changes: Partial<CategoryDto> = {}): CategoryDto => ({
  id: crypto.randomUUID(),
  walletId: WALLET,
  name: "Mercado",
  type: CategoryType.EXPENSE,
  color: "#1F9D6B",
  icon: "tag",
  sortOrder: 1,
  archivedAt: null,
  monthlyLimitCents: null,
  updatedAt: "2026-07-01T12:00:00.000Z",
  ...changes
});

type Handler = (body: unknown, url: string) => unknown;

/** Servidor falso: a chave e "METODO /caminho" sem a query. Um `Response` passa direto. */
export function mockApi(routes: Record<string, Handler>) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const key = `${init?.method ?? "GET"} ${url.split("?")[0]?.replace("/api", "")}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Chamada inesperada: ${key}`);
    const result = await handler(init?.body ? JSON.parse(String(init.body)) : undefined, url);
    if (result instanceof Response) return result;
    return new Response(JSON.stringify(result), { status: 200 });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

export const failure = (status: number, code: string, extra: object = {}) =>
  new Response(JSON.stringify({ code, message: `erro ${code}`, ...extra }), { status });
