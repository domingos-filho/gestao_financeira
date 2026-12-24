import {
  buildMonthlyInstallmentDates,
  buildRecurringOccurrenceIso,
  buildRecurringTransactionId,
  descriptionKey,
  HiddenDescriptionPayloadSchema,
  isRecurringExpenseActiveForMonth,
  MAX_SYNC_EVENTS,
  RecurringExpensePayloadSchema,
  SyncEventType,
  TransactionPayloadSchema,
  TransactionType,
  type CategoryDto,
  type RecurringExpensePayload,
  type SyncPullResponseDto,
  type SyncPushResponseDto,
  type TransactionPayload
} from "@gf/shared";
import { api } from "./api";
import { currentMonth, toDateInput } from "./date";
import { db, getMetadata, setMetadata, type RecurringExpenseLocal, type TransactionLocal } from "./db";
import { getDeviceId } from "./device";

export type SyncOutcome = "success" | "error";

type TransactionInput = {
  walletId: string;
  accountId: string;
  type: TransactionType;
  amountCents: number;
  occurredAt: string;
  description: string;
  categoryId?: string | null;
  counterpartyAccountId?: string | null;
  recurringExpenseId?: string | null;
  recurringMonth?: string | null;
  installmentId?: string | null;
  installmentNumber?: number | null;
  installmentCount?: number | null;
  paidAt?: string | null;
};

type RecurringInput = Omit<RecurringExpensePayload, "id">;

const seqKey = (walletId: string) => `seq:${walletId}`;

async function queueTransaction(eventType: SyncEventType, input: TransactionPayload) {
  // Valida com a mesma regra do servidor antes de gravar: nada invalido entra na fila.
  const payload = TransactionPayloadSchema.parse({ ...input, paidAt: input.paidAt ?? null });
  const now = new Date().toISOString();
  await db.transaction("rw", db.transactions, db.outbox, async () => {
    const existing = await db.transactions.get(payload.id);
    await db.transactions.put({
      ...payload,
      categoryId: payload.categoryId ?? null,
      counterpartyAccountId: payload.counterpartyAccountId ?? null,
      recurringExpenseId: payload.recurringExpenseId ?? null,
      recurringMonth: payload.recurringMonth ?? null,
      installmentId: payload.installmentId ?? null,
      installmentNumber: payload.installmentNumber ?? null,
      installmentCount: payload.installmentCount ?? null,
      deletedAt: payload.deletedAt ?? null,
      paidAt: payload.paidAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      serverSeq: existing?.serverSeq ?? null
    });
    await db.outbox.add({ eventId: crypto.randomUUID(), walletId: payload.walletId, entityId: payload.id, eventType, payload });
  });
}

async function queueRecurring(eventType: SyncEventType, input: RecurringExpensePayload) {
  const payload = RecurringExpensePayloadSchema.parse(input);
  const now = new Date().toISOString();
  await db.transaction("rw", db.recurring, db.outbox, async () => {
    const existing = await db.recurring.get(payload.id);
    await db.recurring.put({
      ...payload,
      categoryId: payload.categoryId ?? null,
      archivedAt: payload.archivedAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      serverSeq: existing?.serverSeq ?? null
    });
    await db.outbox.add({ eventId: crypto.randomUUID(), walletId: payload.walletId, entityId: payload.id, eventType, payload });
  });
}

const toPayload = (row: TransactionLocal): TransactionPayload => ({
  id: row.id,
  walletId: row.walletId,
  accountId: row.accountId,
  type: row.type,
  amountCents: row.amountCents,
  occurredAt: row.occurredAt,
  description: row.description,
  categoryId: row.categoryId,
  counterpartyAccountId: row.counterpartyAccountId,
  recurringExpenseId: row.recurringExpenseId,
  recurringMonth: row.recurringMonth,
  installmentId: row.installmentId,
  installmentNumber: row.installmentNumber,
  installmentCount: row.installmentCount,
  deletedAt: row.deletedAt,
  paidAt: row.paidAt
});

export async function createTransaction(input: TransactionInput) {
  const id = crypto.randomUUID();
  await queueTransaction(SyncEventType.TRANSACTION_CREATED, { ...input, id });
  return id;
}

export async function updateTransaction(row: TransactionLocal, changes: Partial<TransactionInput>) {
  const next = { ...toPayload(row), ...changes, deletedAt: null };
  if (next.type !== TransactionType.EXPENSE) {
    Object.assign(next, { recurringExpenseId: null, recurringMonth: null, installmentId: null, installmentNumber: null, installmentCount: null, paidAt: null });
  }
  await queueTransaction(SyncEventType.TRANSACTION_UPDATED, next);
}

export async function deleteTransaction(row: TransactionLocal) {
  await queueTransaction(SyncEventType.TRANSACTION_DELETED, { ...toPayload(row), deletedAt: new Date().toISOString() });
}

export async function restoreTransaction(row: TransactionLocal) {
  await queueTransaction(SyncEventType.TRANSACTION_UPDATED, { ...toPayload(row), deletedAt: null });
}

/** `paidAt` nulo desfaz: o gasto volta para as contas a pagar. */
export async function setPaid(id: string, paidAt: string | null) {
  const row = await db.transactions.get(id);
  if (row && !row.deletedAt) await updateTransaction(row, { paidAt });
}

/**
 * Compra parcelada: `amountCents` e o valor de cada parcela, e cada uma ja nasce na data dela.
 * Com `paidAt`, as parcelas que ja venceram entram como pagas; as proximas ficam a pagar.
 */
export async function createInstallments(input: TransactionInput, count: number) {
  const today = toDateInput();
  const installmentId = crypto.randomUUID();
  await db.transaction("rw", db.transactions, db.outbox, async () => {
    for (const [index, occurredAt] of buildMonthlyInstallmentDates(input.occurredAt, count).entries()) {
      await createTransaction({
        ...input,
        occurredAt,
        paidAt: !input.paidAt ? null : index === 0 ? input.paidAt : toDateInput(occurredAt) <= today ? occurredAt : null,
        installmentId,
        installmentNumber: index + 1,
        installmentCount: count
      });
    }
  });
  return installmentId;
}

/** Apaga esta parcela e as seguintes, para quem quitou antes ou desistiu da compra. */
export async function deleteInstallmentsFrom(row: TransactionLocal) {
  const rows = await db.transactions
    .where("installmentId")
    .equals(row.installmentId ?? "")
    .filter((entry) => !entry.deletedAt && (entry.installmentNumber ?? 0) >= (row.installmentNumber ?? 0))
    .toArray();
  await db.transaction("rw", db.transactions, db.outbox, async () => {
    for (const entry of rows) await deleteTransaction(entry);
  });
  return rows;
}

const recurringTransaction = (recurring: RecurringInput & { id: string }, month: string): TransactionPayload => ({
  id: buildRecurringTransactionId(recurring.id, month),
  walletId: recurring.walletId,
  accountId: recurring.accountId,
  type: TransactionType.EXPENSE,
  amountCents: recurring.amountCents,
  occurredAt: buildRecurringOccurrenceIso(month, recurring.dayOfMonth),
  description: recurring.description,
  categoryId: recurring.categoryId ?? null,
  counterpartyAccountId: null,
  recurringExpenseId: recurring.id,
  recurringMonth: month
});

/** Gasto mensal: guarda a regra e ja lanca o mes escolhido. */
export async function createRecurringExpense(input: RecurringInput, paidAt: string | null = null) {
  const recurring = { ...input, id: crypto.randomUUID() };
  await queueRecurring(SyncEventType.RECURRING_EXPENSE_CREATED, recurring);
  await queueTransaction(SyncEventType.TRANSACTION_CREATED, { ...recurringTransaction(recurring, input.startMonth), paidAt });
  return recurring.id;
}

const toRule = (row: RecurringExpenseLocal): RecurringExpensePayload => ({
  id: row.id,
  walletId: row.walletId,
  accountId: row.accountId,
  description: row.description,
  amountCents: row.amountCents,
  categoryId: row.categoryId,
  dayOfMonth: row.dayOfMonth,
  startMonth: row.startMonth,
  archivedAt: row.archivedAt
});

/** O lancamento deste mes, se ainda nao venceu nem foi pago, acompanha a mudanca. O que ja passou fica como foi. */
async function pendingOccurrence(rule: RecurringExpenseLocal) {
  const month = currentMonth();
  const row = await db.transactions.get(buildRecurringTransactionId(rule.id, month));
  return row && !row.deletedAt && !row.paidAt && toDateInput(row.occurredAt) > toDateInput() ? { row, month } : null;
}

export async function updateRecurringExpense(rule: RecurringExpenseLocal, changes: Pick<RecurringInput, "description" | "amountCents" | "categoryId" | "dayOfMonth">) {
  await queueRecurring(SyncEventType.RECURRING_EXPENSE_UPDATED, { ...toRule(rule), ...changes });
  const pending = await pendingOccurrence(rule);
  if (!pending) return;
  const { dayOfMonth, ...rest } = changes;
  await updateTransaction(pending.row, { ...rest, occurredAt: buildRecurringOccurrenceIso(pending.month, dayOfMonth) });
}

export async function stopRecurringExpense(rule: RecurringExpenseLocal) {
  const pending = await pendingOccurrence(rule);
  await queueRecurring(SyncEventType.RECURRING_EXPENSE_DELETED, { ...toRule(rule), archivedAt: `${currentMonth()}-01T12:00:00.000Z` });
  if (pending) await deleteTransaction(pending.row);
}

export async function ensureMonthlyExpenses(walletId: string, month = currentMonth()) {
  const rules = await db.recurring.where("walletId").equals(walletId).toArray();
  let created = 0;
  for (const rule of rules) {
    if (!isRecurringExpenseActiveForMonth({ startMonth: rule.startMonth, archivedAt: rule.archivedAt, monthKey: month })) continue;
    // Inclui os excluidos: quem apagou a parcela deste mes nao quer que ela volte.
    const existing = await db.transactions
      .where("recurringExpenseId")
      .equals(rule.id)
      .filter((row) => row.recurringMonth === month)
      .count();
    if (existing) continue;
    await queueTransaction(SyncEventType.TRANSACTION_CREATED, recurringTransaction(rule, month));
    created += 1;
  }
  return created;
}

/** Tira da lista de sugestoes. Usar a descricao de novo traz ela de volta. */
export async function hideDescription(walletId: string, description: string) {
  const payload = HiddenDescriptionPayloadSchema.parse({ id: crypto.randomUUID(), walletId, description });
  const key = descriptionKey(payload.description);
  await db.transaction("rw", db.hiddenDescriptions, db.transactions, db.recurring, db.outbox, async () => {
    const same = (row: { description: string }) => descriptionKey(row.description) === key;
    const uses = [...(await db.transactions.where("walletId").equals(walletId).filter(same).toArray()), ...(await db.recurring.where("walletId").equals(walletId).filter(same).toArray())];
    // O relogio do aparelho pode estar atrasado em relacao ao do servidor, que data os lancamentos.
    const hiddenAt = uses.reduce((latest, row) => (row.createdAt > latest ? row.createdAt : latest), new Date().toISOString());
    await db.hiddenDescriptions.put({ walletId, key, hiddenAt });
    await db.outbox.add({ eventId: crypto.randomUUID(), walletId, entityId: payload.id, eventType: SyncEventType.DESCRIPTION_HIDDEN, payload });
  });
}

async function push(walletId: string) {
  let rejectedCount = 0;
  for (;;) {
    const events = await db.outbox.where("walletId").equals(walletId).limit(MAX_SYNC_EVENTS).sortBy("order");
    if (!events.length) return rejectedCount;
    const { rejected } = await api<SyncPushResponseDto>("/sync/push", {
      method: "POST",
      body: {
        deviceId: getDeviceId(),
        walletId,
        events: events.map(({ eventId, eventType, payload }) => ({ eventId, eventType, payload }))
      }
    });
    const rejectedIds = new Set(rejected.map((entry) => entry.eventId));
    await db.transaction("rw", db.outbox, db.transactions, db.recurring, db.metadata, async () => {
      await db.outbox.bulkDelete(events.flatMap((event) => (event.order === undefined ? [] : [event.order])));
      for (const event of events.filter((entry) => rejectedIds.has(entry.eventId))) {
        // Recusado em definitivo: descarta a versao local e baixa de novo a do servidor.
        await db.transactions.delete(event.entityId);
        await db.recurring.delete(event.entityId);
        await setMetadata(seqKey(walletId), "0");
      }
    });
    rejectedCount += rejected.length;
  }
}

async function pull(walletId: string) {
  for (;;) {
    const since = Number((await getMetadata(seqKey(walletId))) ?? 0);
    const page = await api<SyncPullResponseDto>(`/sync/pull?walletId=${walletId}&sinceSeq=${since}`);
    // O servidor esta atras deste aparelho: o banco foi restaurado. Baixa tudo de novo.
    if (page.nextSeq < since) {
      await setMetadata(seqKey(walletId), "0");
      continue;
    }
    await db.transaction("rw", [db.transactions, db.recurring, db.hiddenDescriptions, db.outbox, db.metadata], async () => {
      // Edicao local ainda na fila vence: a versao do servidor chega depois do proximo envio.
      const waiting = new Set((await db.outbox.where("walletId").equals(walletId).toArray()).map((event) => event.entityId));
      await db.transactions.bulkPut(page.transactions.filter((row) => !waiting.has(row.id)));
      await db.recurring.bulkPut(page.recurringExpenses.filter((row) => !waiting.has(row.id)));
      await db.hiddenDescriptions.bulkPut(page.hiddenDescriptions);
      await setMetadata(seqKey(walletId), String(page.nextSeq));
    });
    if (!page.hasMore) return;
  }
}

export async function refreshCategories(walletId: string) {
  const rows = await api<CategoryDto[]>(`/wallets/${walletId}/categories`);
  await db.transaction("rw", db.categories, async () => {
    await db.categories.where("walletId").equals(walletId).delete();
    await db.categories.bulkPut(rows);
  });
}

/** Baixa antes de gerar as despesas do mes, para nao repetir o que outro aparelho ja lancou. */
export async function syncWallet(walletId: string, options: { canEdit: boolean; full?: boolean }) {
  let outcome: SyncOutcome = "error";
  try {
    let rejected = 0;
    if (options.canEdit) rejected += await push(walletId);
    await pull(walletId);
    if (options.canEdit && (await ensureMonthlyExpenses(walletId))) {
      rejected += await push(walletId);
      await pull(walletId);
    }
    if (options.full) await refreshCategories(walletId);
    outcome = "success";
    return { rejected };
  } finally {
    await setMetadata(`syncAt:${walletId}`, new Date().toISOString());
    await setMetadata(`syncResult:${walletId}`, outcome);
  }
}

export const getLastSyncAt = (walletId: string) => getMetadata(`syncAt:${walletId}`);

export async function getLastSyncResult(walletId: string): Promise<SyncOutcome | null> {
  const value = await getMetadata(`syncResult:${walletId}`);
  return value === "success" || value === "error" ? value : null;
}
