import {
  descriptionKey,
  HiddenDescriptionPayloadSchema,
  RecurringExpensePayloadSchema,
  SyncEventType,
  SyncPullQuerySchema,
  SyncPushSchema,
  TransactionPayloadSchema,
  TransactionType,
  type HiddenDescriptionDto,
  type HiddenDescriptionPayload,
  type RecurringExpensePayload,
  type SyncPullResponseDto,
  type SyncPushResponseDto,
  type SyncedRecurringExpenseDto,
  type SyncedTransactionDto,
  type TransactionPayload
} from "@gf/shared";
import { Hono } from "hono";
import type { AppEnv } from "../env";
import { checkGoalsLater } from "../goals";
import { badRequest, logSecurity, parseBody } from "../http";
import { limitInMemory } from "../rate-limit";
import { requireUser, requireWallet } from "../session";

const PULL_LIMIT = 500;

export const sync = new Hono<AppEnv>();
sync.use(requireUser);

type Change<T> = { position: number; row: T };
type Kind = "transaction" | "recurring";

const isTransactionEvent = (type: SyncEventType) =>
  type === SyncEventType.TRANSACTION_CREATED ||
  type === SyncEventType.TRANSACTION_UPDATED ||
  type === SyncEventType.TRANSACTION_DELETED;

const isCreateEvent = (type: SyncEventType) =>
  type === SyncEventType.TRANSACTION_CREATED || type === SyncEventType.RECURRING_EXPENSE_CREATED;

sync.post("/push", async (c) => {
  const user = c.get("user");
  limitInMemory(`push:${user.id}`, 30);
  const { walletId, deviceId, events } = await parseBody(c, SyncPushSchema);
  const wallet = await requireWallet(c, walletId, "edit");
  const db = c.env.DB;
  const rejected: SyncPushResponseDto["rejected"] = [];

  // 1. Valida cada evento sozinho: um evento ruim nao trava a fila dos outros.
  type Parsed = { eventId: string; eventType: SyncEventType } & (
    | { kind: "transaction"; payload: TransactionPayload }
    | { kind: "recurring"; payload: RecurringExpensePayload }
    | { kind: "description"; payload: HiddenDescriptionPayload }
  );
  const parsed: Parsed[] = [];
  for (const { eventId, eventType, payload } of events) {
    const base = { eventId, eventType };
    const result = isTransactionEvent(eventType)
      ? TransactionPayloadSchema.safeParse(payload)
      : eventType === SyncEventType.DESCRIPTION_HIDDEN
        ? HiddenDescriptionPayloadSchema.safeParse(payload)
        : RecurringExpensePayloadSchema.safeParse(payload);
    if (!result.success) {
      rejected.push({ eventId, reason: "INVALID_PAYLOAD" });
    } else if (result.data.walletId !== wallet.id) {
      rejected.push({ eventId, reason: "WALLET_MISMATCH" });
    } else {
      parsed.push(
        isTransactionEvent(eventType)
          ? { ...base, kind: "transaction", payload: result.data as TransactionPayload }
          : eventType === SyncEventType.DESCRIPTION_HIDDEN
            ? { ...base, kind: "description", payload: result.data }
            : { ...base, kind: "recurring", payload: result.data as RecurringExpensePayload }
      );
    }
  }
  if (!parsed.length) return c.json({ appliedCount: 0, rejected } satisfies SyncPushResponseDto);

  // 2. Busca o que ja existe. A posse e conferida no banco, nunca no que o cliente diz.
  const idsOf = (kind: Kind) => JSON.stringify(parsed.filter((event) => event.kind === kind).map((event) => event.payload.id));
  const lookup = await db.batch<{ id: string; wallet_id: string; paid_at?: string | null }>([
    db.prepare("SELECT id, wallet_id FROM accounts WHERE wallet_id = ?1 ORDER BY created_at").bind(wallet.id),
    db.prepare("SELECT id, wallet_id FROM categories WHERE wallet_id = ?1").bind(wallet.id),
    db.prepare("SELECT id, wallet_id, paid_at FROM transactions WHERE id IN (SELECT value FROM json_each(?1))").bind(idsOf("transaction")),
    db.prepare("SELECT id, wallet_id FROM recurring_expenses WHERE id IN (SELECT value FROM json_each(?1))").bind(idsOf("recurring")),
    db
      .prepare("SELECT event_id AS id, wallet_id FROM sync_events WHERE event_id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(parsed.map((event) => event.eventId)))
  ]);
  const rowsAt = (index: number) => lookup[index]?.results ?? [];
  const accountIds = rowsAt(0).map((row) => row.id);
  const categoryIds = new Set(rowsAt(1).map((row) => row.id));
  const owners = {
    transaction: new Map(rowsAt(2).map((row) => [row.id, row.wallet_id])),
    recurring: new Map(rowsAt(3).map((row) => [row.id, row.wallet_id]))
  };
  const paidAt = new Map(rowsAt(2).map((row) => [row.id, row.paid_at ?? null]));
  const seenEvents = new Set(rowsAt(4).map((row) => row.id));
  const defaultAccount = accountIds[0];
  if (!defaultAccount) throw badRequest("Esta carteira não tem conta cadastrada.");

  // 3. Reduz a fila ao estado final de cada registro.
  const now = new Date().toISOString();
  const transactions = new Map<string, Change<object>>();
  const recurring = new Map<string, Change<object>>();
  const hidden = new Map<string, Change<object>>();
  const audit: object[] = [];
  let position = 0;
  let appliedCount = 0;

  for (const event of parsed) {
    if (seenEvents.has(event.eventId)) {
      appliedCount += 1;
      continue;
    }
    const { id } = event.payload;
    if (event.kind === "description") {
      seenEvents.add(event.eventId);
      appliedCount += 1;
      position += 1;
      const key = descriptionKey(event.payload.description);
      hidden.set(key, { position, row: { key } });
      audit.push({ eventId: event.eventId, eventType: event.eventType, entityId: id, position });
      continue;
    }
    const owner = owners[event.kind].get(id);
    if (owner && owner !== wallet.id) {
      logSecurity("cross_wallet_write_blocked", { userId: user.id, walletId: wallet.id });
      rejected.push({ eventId: event.eventId, reason: "NOT_ALLOWED" });
      continue;
    }
    const accountId = accountIds.includes(event.payload.accountId) ? event.payload.accountId : defaultAccount;
    const categoryId = event.payload.categoryId && categoryIds.has(event.payload.categoryId) ? event.payload.categoryId : null;
    const target = event.kind === "transaction" ? transactions : recurring;

    if (event.kind === "transaction" && event.payload.counterpartyAccountId) {
      const counterparty = event.payload.counterpartyAccountId;
      if (!accountIds.includes(counterparty) || counterparty === accountId) {
        rejected.push({ eventId: event.eventId, reason: "INVALID_PAYLOAD" });
        continue;
      }
    }

    seenEvents.add(event.eventId);
    appliedCount += 1;
    // Criar algo que ja existe nao faz nada: dois aparelhos podem gerar a mesma parcela mensal.
    if (isCreateEvent(event.eventType) && (owner || target.has(id))) continue;
    // Excluiu da lista e usou de novo na mesma fila: o uso veio depois, entao a descricao fica.
    const repeated = event.kind === "transaction" && Boolean(event.payload.recurringExpenseId);
    if (isCreateEvent(event.eventType) && !repeated) hidden.delete(descriptionKey(event.payload.description));

    position += 1;
    if (event.kind === "transaction") {
      const deleted = event.eventType === SyncEventType.TRANSACTION_DELETED;
      // Aparelho com a versao antiga do app nao manda o campo: mantem o que ja estava marcado.
      if (event.payload.paidAt !== undefined) paidAt.set(id, event.payload.paidAt);
      const paid = event.payload.type === TransactionType.EXPENSE ? paidAt.get(id) ?? null : null;
      transactions.set(id, {
        position,
        row: { ...event.payload, paidAt: paid, accountId, categoryId, deletedAt: deleted ? event.payload.deletedAt ?? now : null }
      });
    } else {
      const deleted = event.eventType === SyncEventType.RECURRING_EXPENSE_DELETED;
      recurring.set(id, {
        position,
        row: { ...event.payload, accountId, categoryId, archivedAt: event.payload.archivedAt ?? (deleted ? now : null) }
      });
    }
    audit.push({ eventId: event.eventId, eventType: event.eventType, entityId: id, position });
  }

  // 4. Grava tudo em uma transacao com numero fixo de comandos, qualquer que seja o tamanho da fila.
  if (audit.length) {
    const pack = (changes: Map<string, Change<object>>) =>
      JSON.stringify([...changes.values()].map((change) => ({ ...change.row, position: change.position })));
    const seq = "(SELECT server_seq FROM wallets WHERE id = ?1) - ?3 + (value->>'position')";
    await db.batch([
      db.prepare("UPDATE wallets SET server_seq = server_seq + ?2 WHERE id = ?1").bind(wallet.id, position),
      db
        .prepare(
          `INSERT INTO recurring_expenses (id, wallet_id, account_id, description, amount_cents, category_id, day_of_month,
             start_month, archived_at, created_at, updated_at, server_seq)
           SELECT value->>'id', ?1, value->>'accountId', value->>'description', value->>'amountCents', value->>'categoryId',
             value->>'dayOfMonth', value->>'startMonth', value->>'archivedAt', ?2, ?2, ${seq}
           FROM json_each(?4) WHERE true
           ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, description = excluded.description,
             amount_cents = excluded.amount_cents, category_id = excluded.category_id, day_of_month = excluded.day_of_month,
             start_month = excluded.start_month, archived_at = excluded.archived_at, updated_at = excluded.updated_at,
             server_seq = excluded.server_seq
           WHERE recurring_expenses.wallet_id = excluded.wallet_id`
        )
        .bind(wallet.id, now, position, pack(recurring)),
      db
        .prepare(
          `INSERT INTO transactions (id, wallet_id, account_id, type, amount_cents, occurred_at, description, category_id,
             counterparty_account_id, recurring_expense_id, recurring_month, installment_id, installment_number, installment_count,
             deleted_at, paid_at, created_at, updated_at, server_seq)
           SELECT value->>'id', ?1, value->>'accountId', value->>'type', value->>'amountCents', value->>'occurredAt',
             value->>'description', value->>'categoryId', value->>'counterpartyAccountId', value->>'recurringExpenseId',
             value->>'recurringMonth', value->>'installmentId', value->>'installmentNumber', value->>'installmentCount',
             value->>'deletedAt', value->>'paidAt', ?2, ?2, ${seq}
           FROM json_each(?4) WHERE true
           ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, type = excluded.type,
             amount_cents = excluded.amount_cents, occurred_at = excluded.occurred_at, description = excluded.description,
             category_id = excluded.category_id, counterparty_account_id = excluded.counterparty_account_id,
             recurring_expense_id = excluded.recurring_expense_id, recurring_month = excluded.recurring_month,
             installment_id = excluded.installment_id, installment_number = excluded.installment_number,
             installment_count = excluded.installment_count,
             deleted_at = excluded.deleted_at, paid_at = excluded.paid_at, updated_at = excluded.updated_at, server_seq = excluded.server_seq
           WHERE transactions.wallet_id = excluded.wallet_id`
        )
        .bind(wallet.id, now, position, pack(transactions)),
      db
        .prepare(
          `INSERT INTO hidden_descriptions (wallet_id, key, hidden_at, server_seq)
           SELECT ?1, value->>'key', ?2, ${seq} FROM json_each(?4) WHERE true
           ON CONFLICT(wallet_id, key) DO UPDATE SET hidden_at = excluded.hidden_at, server_seq = excluded.server_seq`
        )
        .bind(wallet.id, now, position, pack(hidden)),
      db
        .prepare(
          `INSERT OR IGNORE INTO sync_events (event_id, wallet_id, user_id, device_id, event_type, entity_id, server_seq, received_at)
           SELECT value->>'eventId', ?1, ?5, ?6, value->>'eventType', value->>'entityId', ${seq}, ?2 FROM json_each(?4)`
        )
        .bind(wallet.id, now, position, JSON.stringify(audit), user.id, deviceId)
    ]);
    if (transactions.size) checkGoalsLater(c, wallet.id);
  }
  return c.json({ appliedCount, rejected } satisfies SyncPushResponseDto);
});

sync.get("/pull", async (c) => {
  const query = SyncPullQuerySchema.safeParse({ walletId: c.req.query("walletId"), sinceSeq: c.req.query("sinceSeq") ?? "0" });
  if (!query.success) throw badRequest("Pedido de sincronização inválido.");
  const wallet = await requireWallet(c, query.data.walletId, "read");
  const db = c.env.DB;
  const since = query.data.sinceSeq;

  const page = await db.batch([
    db.prepare("SELECT server_seq AS serverSeq FROM wallets WHERE id = ?1").bind(wallet.id),
    db
      .prepare(
        `SELECT id, wallet_id AS walletId, account_id AS accountId, type, amount_cents AS amountCents, occurred_at AS occurredAt,
           description, category_id AS categoryId, counterparty_account_id AS counterpartyAccountId,
           recurring_expense_id AS recurringExpenseId, recurring_month AS recurringMonth,
           installment_id AS installmentId, installment_number AS installmentNumber, installment_count AS installmentCount, deleted_at AS deletedAt,
           paid_at AS paidAt,
           created_at AS createdAt, updated_at AS updatedAt, server_seq AS serverSeq
         FROM transactions WHERE wallet_id = ?1 AND server_seq > ?2 ORDER BY server_seq LIMIT ${PULL_LIMIT}`
      )
      .bind(wallet.id, since),
    db
      .prepare(
        `SELECT id, wallet_id AS walletId, account_id AS accountId, description, amount_cents AS amountCents,
           category_id AS categoryId, day_of_month AS dayOfMonth, start_month AS startMonth, archived_at AS archivedAt,
           created_at AS createdAt, updated_at AS updatedAt, server_seq AS serverSeq
         FROM recurring_expenses WHERE wallet_id = ?1 AND server_seq > ?2 ORDER BY server_seq LIMIT ${PULL_LIMIT}`
      )
      .bind(wallet.id, since),
    db
      .prepare(
        `SELECT wallet_id AS walletId, key, hidden_at AS hiddenAt, server_seq AS serverSeq
         FROM hidden_descriptions WHERE wallet_id = ?1 AND server_seq > ?2 ORDER BY server_seq LIMIT ${PULL_LIMIT}`
      )
      .bind(wallet.id, since)
  ]);
  const current = (page[0]?.results[0] as { serverSeq: number } | undefined)?.serverSeq ?? 0;
  const transactions = (page[1]?.results ?? []) as SyncedTransactionDto[];
  const recurringExpenses = (page[2]?.results ?? []) as SyncedRecurringExpenseDto[];
  const hiddenDescriptions = (page[3]?.results ?? []) as (HiddenDescriptionDto & { serverSeq: number })[];

  // Se uma lista encheu, so entrega ate onde todas estao completas; o resto vem na proxima pagina.
  const lastSeqs = [transactions, recurringExpenses, hiddenDescriptions]
    .filter((rows) => rows.length === PULL_LIMIT)
    .map((rows) => rows[rows.length - 1]?.serverSeq ?? current);
  const hasMore = lastSeqs.length > 0;
  const nextSeq = hasMore ? Math.min(...lastSeqs) : current;
  const response: SyncPullResponseDto = {
    walletId: wallet.id,
    nextSeq,
    hasMore,
    transactions: transactions.filter((row) => row.serverSeq <= nextSeq),
    recurringExpenses: recurringExpenses.filter((row) => row.serverSeq <= nextSeq),
    hiddenDescriptions: hiddenDescriptions.filter((row) => row.serverSeq <= nextSeq).map(({ walletId, key, hiddenAt }) => ({ walletId, key, hiddenAt }))
  };
  return c.json(response);
});
