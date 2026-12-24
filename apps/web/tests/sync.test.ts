import { TransactionType } from "@gf/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shiftMonthKey } from "@gf/shared";
import { currentMonth } from "../src/lib/date";
import { db } from "../src/lib/db";
import {
  createInstallments, createRecurringExpense, createTransaction, deleteInstallmentsFrom, deleteTransaction, ensureMonthlyExpenses, getLastSyncResult,
  hideDescription, restoreTransaction, setPaid, stopRecurringExpense, syncWallet, updateRecurringExpense, updateTransaction
} from "../src/lib/sync";
import { ACCOUNT, failure, mockApi, row, WALLET } from "./helpers";

const input = { walletId: WALLET, accountId: ACCOUNT, type: TransactionType.EXPENSE, amountCents: 1234, occurredAt: "2026-07-10T12:00:00.000Z", description: "Feira" };
const emptyPull = { transactions: [], recurringExpenses: [], hiddenDescriptions: [], nextSeq: 0, hasMore: false };
type Push = { events: { eventId: string; payload: { id: string } }[] };
const accept = () => ({ appliedCount: 1, rejected: [] });

describe("sincronizacao", () => {
  beforeEach(() => Promise.all(db.tables.map((table) => table.clear())));
  afterEach(() => vi.unstubAllGlobals());

  it("saves offline first and sends in order later", async () => {
    const id = await createTransaction(input);
    const saved = await db.transactions.get(id);
    expect(saved?.amountCents).toBe(1234);
    await updateTransaction(saved!, { amountCents: 2000 });
    await deleteTransaction((await db.transactions.get(id))!);

    const sent: string[] = [];
    mockApi({
      "POST /sync/push": (body) => { sent.push(...(body as { events: { eventType: string }[] }).events.map((event) => event.eventType)); return accept(); },
      "GET /sync/pull": () => emptyPull
    });
    await syncWallet(WALLET, { canEdit: true });
    expect(sent).toEqual(["TRANSACTION_CREATED", "TRANSACTION_UPDATED", "TRANSACTION_DELETED"]);
    expect(await db.outbox.count()).toBe(0);
    expect(await getLastSyncResult(WALLET)).toBe("success");
  });

  it("keeps the queue when the server fails", async () => {
    await createTransaction(input);
    mockApi({ "POST /sync/push": () => failure(500, "INTERNAL") });
    await expect(syncWallet(WALLET, { canEdit: true })).rejects.toThrow();
    expect(await db.outbox.count()).toBe(1);
    expect(await getLastSyncResult(WALLET)).toBe("error");
  });

  it("does not let one refused event block the others", async () => {
    const bad = await createTransaction(input);
    const good = await createTransaction({ ...input, description: "Padaria" });
    mockApi({
      "POST /sync/push": (body) => ({ appliedCount: 1, rejected: (body as Push).events.filter((event) => event.payload.id === bad).map(({ eventId }) => ({ eventId, reason: "x" })) }),
      "GET /sync/pull": () => emptyPull
    });
    expect((await syncWallet(WALLET, { canEdit: true })).rejected).toBe(1);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.transactions.get(bad)).toBeUndefined();
    expect(await db.transactions.get(good)).toBeDefined();
  });

  it("does not overwrite an edit made while downloading", async () => {
    const id = crypto.randomUUID();
    await db.transactions.put(row({ id, description: "antiga" }));
    mockApi({
      "GET /sync/pull": async () => {
        await updateTransaction((await db.transactions.get(id))!, { description: "minha edicao" });
        return { ...emptyPull, transactions: [row({ id, description: "do servidor" })], nextSeq: 5 };
      }
    });
    await syncWallet(WALLET, { canEdit: false });
    expect((await db.transactions.get(id))?.description).toBe("minha edicao");
  });

  it("follows every page and starts over when the server was restored", async () => {
    await db.metadata.put({ key: `seq:${WALLET}`, value: "900" });
    const asked: string[] = [];
    mockApi({
      "GET /sync/pull": (_, url) => {
        const since = new URL(url, "http://x").searchParams.get("sinceSeq")!;
        asked.push(since);
        if (since === "900") return { ...emptyPull, nextSeq: 2 };
        return since === "0" ? { ...emptyPull, transactions: [row()], nextSeq: 1, hasMore: true } : { ...emptyPull, transactions: [row()], nextSeq: 2 };
      }
    });
    await syncWallet(WALLET, { canEdit: false });
    expect(asked).toEqual(["900", "0", "1"]);
    expect(await db.transactions.count()).toBe(2);
  });

  it("creates each monthly expense once, even if this month's was deleted", async () => {
    const id = await createRecurringExpense({ walletId: WALLET, accountId: ACCOUNT, description: "Internet", amountCents: 9900, dayOfMonth: 31, startMonth: "2026-01" });
    expect(await ensureMonthlyExpenses(WALLET, "2026-02")).toBe(1);
    expect(await ensureMonthlyExpenses(WALLET, "2026-02")).toBe(0);
    const february = (await db.transactions.where("recurringExpenseId").equals(id).toArray()).find((item) => item.recurringMonth === "2026-02")!;
    expect(february.occurredAt).toContain("2026-02-28");
    await deleteTransaction(february);
    expect(await ensureMonthlyExpenses(WALLET, "2026-02")).toBe(0);
    await restoreTransaction((await db.transactions.get(february.id))!);
    expect((await db.transactions.get(february.id))?.deletedAt).toBeNull();

    await stopRecurringExpense((await db.recurring.get(id))!);
    expect(await ensureMonthlyExpenses(WALLET, "2099-01")).toBe(0);
  });

  it("launches each installment with the typed amount, on its own date", async () => {
    const id = await createInstallments({ ...input, amountCents: 3334, occurredAt: "2026-01-31T12:00:00.000Z" }, 3);
    const rows = (await db.transactions.where("installmentId").equals(id).toArray()).sort((a, b) => a.installmentNumber! - b.installmentNumber!);
    expect(rows.map((entry) => [entry.installmentNumber, entry.amountCents, entry.occurredAt.slice(0, 10)])).toEqual([
      [1, 3334, "2026-01-31"],
      [2, 3334, "2026-02-28"],
      [3, 3334, "2026-03-31"]
    ]);
    expect(await db.outbox.count()).toBe(3);

    const removed = await deleteInstallmentsFrom(rows[1]!);
    expect(removed).toHaveLength(2);
    expect((await db.transactions.get(rows[0]!.id))?.deletedAt).toBeNull();
    await Promise.all(removed.map(restoreTransaction));
    expect(await db.transactions.filter((entry) => !entry.deletedAt).count()).toBe(3);
  });

  it("marks as paid with a date, undoes it, and sends both", async () => {
    const id = await createTransaction(input);
    expect((await db.transactions.get(id))?.paidAt).toBeNull();
    await setPaid(id, "2026-07-12T12:00:00.000Z");
    expect((await db.transactions.get(id))?.paidAt).toBe("2026-07-12T12:00:00.000Z");
    await setPaid(id, null);
    expect((await db.transactions.get(id))?.paidAt).toBeNull();
    expect((await db.outbox.toArray()).map((event) => (event.payload as { paidAt: string | null }).paidAt)).toEqual([null, "2026-07-12T12:00:00.000Z", null]);
    await setPaid(id, "2026-07-12T12:00:00.000Z");
    await updateTransaction((await db.transactions.get(id))!, { type: TransactionType.INCOME });
    expect((await db.transactions.get(id))?.paidAt).toBeNull();
  });

  it("starts with past installments paid and next ones open", async () => {
    const today = new Date().toISOString();
    const start = `${shiftMonthKey(currentMonth(), -2)}-01T12:00:00.000Z`;
    const id = await createInstallments({ ...input, occurredAt: start, paidAt: today }, 5);
    const rows = (await db.transactions.where("installmentId").equals(id).toArray()).sort((a, b) => a.installmentNumber! - b.installmentNumber!);
    expect(rows.map((entry) => Boolean(entry.paidAt))).toEqual([true, true, true, false, false]);
    expect(rows[0]!.paidAt).toBe(today);
  });

  it("leaves the next months of a fixed bill unpaid", async () => {
    const id = await createRecurringExpense({ walletId: WALLET, accountId: ACCOUNT, description: "Luz", amountCents: 100, dayOfMonth: 5, startMonth: "2026-01" }, "2026-01-05T12:00:00.000Z");
    await ensureMonthlyExpenses(WALLET, "2026-02");
    const rows = (await db.transactions.where("recurringExpenseId").equals(id).toArray()).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    expect(rows.map((entry) => entry.paidAt)).toEqual(["2026-01-05T12:00:00.000Z", null]);
  });

  it("hides a description from this device and queues it for the others", async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    await db.transactions.put(row({ description: "Pão  Francês", createdAt: future }));
    await hideDescription(WALLET, "pão francês");
    expect(await db.hiddenDescriptions.toArray()).toEqual([{ walletId: WALLET, key: "pao frances", hiddenAt: future }]);
    expect((await db.outbox.toArray())[0]).toMatchObject({ eventType: "DESCRIPTION_HIDDEN", payload: { description: "pão francês" } });
  });

  describe("conta fixa que ainda vai vencer", () => {
    const month = currentMonth();
    const next = shiftMonthKey(month, 1)!;
    beforeEach(() => vi.useFakeTimers({ now: new Date(`${month}-10T15:00:00.000Z`), toFake: ["Date"] }));
    afterEach(() => vi.useRealTimers());
    const create = async (dayOfMonth: number) => {
      const id = await createRecurringExpense({ walletId: WALLET, accountId: ACCOUNT, description: "Luz", amountCents: 20000, dayOfMonth, startMonth: month });
      await ensureMonthlyExpenses(WALLET);
      return { rule: (await db.recurring.get(id))!, occurrence: async () => (await db.transactions.where("recurringExpenseId").equals(id).toArray())[0]! };
    };

    it("changes this month's bill along with the rule", async () => {
      const { rule, occurrence } = await create(20);
      await updateRecurringExpense(rule, { description: "Energia", amountCents: 25000, categoryId: null, dayOfMonth: 25 });
      expect(await occurrence()).toMatchObject({ description: "Energia", amountCents: 25000, occurredAt: expect.stringContaining(`${month}-25`), recurringMonth: month });
      await ensureMonthlyExpenses(WALLET, next);
      expect(await db.transactions.where("recurringExpenseId").equals(rule.id).count()).toBe(2);
    });
    it("keeps what was already paid", async () => {
      const { rule, occurrence } = await create(5);
      await updateRecurringExpense(rule, { description: "Energia", amountCents: 25000, categoryId: null, dayOfMonth: 25 });
      expect(await occurrence()).toMatchObject({ description: "Luz", amountCents: 20000 });
      await stopRecurringExpense((await db.recurring.get(rule.id))!);
      expect((await occurrence()).deletedAt).toBeNull();
    });
    it("removes the unpaid bill when it stops repeating", async () => {
      const { rule, occurrence } = await create(20);
      await stopRecurringExpense(rule);
      expect((await occurrence()).deletedAt).not.toBeNull();
    });
  });

  it("refuses invalid data before it reaches the queue", async () => {
    await expect(createTransaction({ ...input, amountCents: -5 })).rejects.toThrow();
    expect(await db.outbox.count()).toBe(0);
  });
});
