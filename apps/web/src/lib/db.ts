import type {
  CategoryDto,
  HiddenDescriptionDto,
  HiddenDescriptionPayload,
  RecurringExpensePayload,
  SyncedRecurringExpenseDto,
  SyncedTransactionDto,
  SyncEventType,
  TransactionPayload,
  WalletEntryDto
} from "@gf/shared";
import Dexie, { type Table } from "dexie";
import { toDateInput } from "./date";

/** serverSeq nulo: o registro ainda so existe neste aparelho. */
export type TransactionLocal = Omit<SyncedTransactionDto, "serverSeq"> & { serverSeq: number | null };
export type RecurringExpenseLocal = Omit<SyncedRecurringExpenseDto, "serverSeq"> & { serverSeq: number | null };
export type WalletLocal = WalletEntryDto["wallet"] & Pick<WalletEntryDto, "role">;

export type SyncEventLocal = {
  /** Ordem de criacao, dada pelo IndexedDB. */
  order?: number;
  eventId: string;
  walletId: string;
  entityId: string;
  eventType: SyncEventType;
  payload: TransactionPayload | RecurringExpensePayload | HiddenDescriptionPayload;
};

/** Antes desta versao, o app tratava como pago tudo o que ja tinha vencido. Mesma regra da migracao do servidor. */
export function legacyPaidAt(row: Pick<TransactionPayload, "type" | "occurredAt" | "recurringExpenseId" | "installmentId">, today = toDateInput()) {
  const day = toDateInput(row.occurredAt);
  const isBill = Boolean(row.recurringExpenseId || row.installmentId);
  return row.type === "EXPENSE" && day <= today && (!isBill || day.slice(0, 7) < today.slice(0, 7)) ? row.occurredAt : null;
}

class FinanceDB extends Dexie {
  transactions!: Table<TransactionLocal, string>;
  recurring!: Table<RecurringExpenseLocal, string>;
  categories!: Table<CategoryDto, string>;
  wallets!: Table<WalletLocal, string>;
  /** Fila do que ainda nao chegou ao servidor. */
  outbox!: Table<SyncEventLocal, number>;
  /** Descricoes que a familia tirou da lista de sugestoes. */
  hiddenDescriptions!: Table<HiddenDescriptionDto, [string, string]>;
  metadata!: Table<{ key: string; value: string }, string>;

  constructor() {
    super("uniconta");
    this.version(1).stores({
      transactions: "id, walletId, recurringExpenseId",
      recurring: "id, walletId",
      categories: "id, walletId",
      debts: "id, walletId",
      wallets: "id",
      outbox: "++order, walletId, entityId",
      metadata: "key"
    });
    this.version(2).stores({ debts: null, transactions: "id, walletId, recurringExpenseId, installmentId" });
    this.version(3)
      .stores({ hiddenDescriptions: "[walletId+key], walletId" })
      .upgrade(async (tx) => {
        await tx.table("transactions").toCollection().modify((row: TransactionLocal) => {
          row.paidAt = legacyPaidAt(row);
        });
        await tx.table("outbox").toCollection().modify((event: SyncEventLocal) => {
          if ("occurredAt" in event.payload) event.payload.paidAt = legacyPaidAt(event.payload);
        });
        // Baixa tudo de novo: o servidor preencheu o pagamento dos lancamentos antigos.
        await tx.table("metadata").filter((entry: { key: string }) => entry.key.startsWith("seq:")).delete();
      });
  }
}

export const db = new FinanceDB();

export async function getMetadata(key: string) {
  return (await db.metadata.get(key))?.value ?? null;
}

export async function setMetadata(key: string, value: string) {
  await db.metadata.put({ key, value });
}

/** Ao sair, nada da familia fica neste aparelho. */
export async function clearLocalData() {
  await db.transaction("rw", db.tables, () => Promise.all(db.tables.map((table) => table.clear())));
}
