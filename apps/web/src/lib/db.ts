import type {
  CategoryDto,
  RecurringExpensePayload,
  SyncedRecurringExpenseDto,
  SyncedTransactionDto,
  SyncEventType,
  TransactionPayload,
  WalletEntryDto
} from "@gf/shared";
import Dexie, { type Table } from "dexie";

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
  payload: TransactionPayload | RecurringExpensePayload;
};

class FinanceDB extends Dexie {
  transactions!: Table<TransactionLocal, string>;
  recurring!: Table<RecurringExpenseLocal, string>;
  categories!: Table<CategoryDto, string>;
  wallets!: Table<WalletLocal, string>;
  /** Fila do que ainda nao chegou ao servidor. */
  outbox!: Table<SyncEventLocal, number>;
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
