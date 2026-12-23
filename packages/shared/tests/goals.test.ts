import { describe, expect, it } from "vitest";
import { goalAlertText, GoalLevel, goalLevel } from "../src/goals";
import { PushSubscriptionSchema, TransactionPayloadSchema } from "../src/schemas";

const level = (spentCents: number, plannedCents = 0) => goalLevel({ limitCents: 1000, spentCents, plannedCents });

describe("metas", () => {
  it("sobe de nivel nos pontos certos", () => {
    expect(level(799)).toBe(GoalLevel.OK);
    expect(level(800)).toBe(GoalLevel.NEAR);
    expect(level(1000)).toBe(GoalLevel.NEAR);
    expect(level(1001)).toBe(GoalLevel.OVER);
  });
  it("avisa antes quando o previsto do mes estoura a meta", () => {
    expect(level(100, 900)).toBe(GoalLevel.OK);
    expect(level(100, 901)).toBe(GoalLevel.WILL_PASS);
    expect(level(1200, 500)).toBe(GoalLevel.OVER);
  });
  it("escreve um texto diferente para cada aviso", () => {
    expect(new Set([1, 2, 3].map((value) => goalAlertText("Mercado", value))).size).toBe(3);
  });
});

describe("endereco de notificacao", () => {
  const accepts = (endpoint: string) => PushSubscriptionSchema.safeParse({ endpoint }).success;
  it("so aceita os servicos de push dos navegadores", () => {
    expect(accepts("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(accepts("https://web.push.apple.com/abc")).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil.example/fcm.googleapis.com",
      "https://user@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "https://169.254.169.254/latest",
      "https://localhost/x",
      "nada"
    ]) expect(accepts(bad), bad).toBe(false);
  });
});

describe("parcela", () => {
  const base = { id: crypto.randomUUID(), walletId: crypto.randomUUID(), accountId: crypto.randomUUID(), type: "EXPENSE", amountCents: 1, occurredAt: "2026-01-01T12:00:00.000Z", description: "x" };
  const accepts = (extra: object) => TransactionPayloadSchema.safeParse({ ...base, ...extra }).success;
  it("exige os tres dados juntos e coerentes", () => {
    const installmentId = crypto.randomUUID();
    expect(accepts({ installmentId, installmentNumber: 2, installmentCount: 10 })).toBe(true);
    expect(accepts({ installmentId })).toBe(false);
    expect(accepts({ installmentId, installmentNumber: 11, installmentCount: 10 })).toBe(false);
    expect(accepts({ installmentId, installmentNumber: 1, installmentCount: 2, type: "INCOME" })).toBe(false);
  });
});
