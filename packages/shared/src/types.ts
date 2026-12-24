import type { CategoryType, TransactionType, UserRole, WalletRole } from "./enums";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  defaultWalletId: string | null;
};

export type WalletEntryDto = {
  role: WalletRole;
  wallet: {
    id: string;
    name: string;
    membersCount: number;
    accounts: { id: string; name: string }[];
  };
};

export type ManagedUserDto = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  walletRole: WalletRole | null;
  defaultWallet: { id: string; name: string } | null;
};

export type CategoryDto = {
  id: string;
  walletId: string;
  name: string;
  type: CategoryType;
  color: string;
  icon: string;
  sortOrder: number;
  archivedAt: string | null;
  monthlyLimitCents: number | null;
  updatedAt: string;
};

export type SyncedTransactionDto = {
  id: string;
  walletId: string;
  accountId: string;
  type: TransactionType;
  amountCents: number;
  occurredAt: string;
  description: string;
  categoryId: string | null;
  counterpartyAccountId: string | null;
  recurringExpenseId: string | null;
  recurringMonth: string | null;
  installmentId: string | null;
  installmentNumber: number | null;
  installmentCount: number | null;
  paidAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  serverSeq: number;
};

export type SyncedRecurringExpenseDto = {
  id: string;
  walletId: string;
  accountId: string;
  description: string;
  amountCents: number;
  categoryId: string | null;
  dayOfMonth: number;
  startMonth: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  serverSeq: number;
};

/** Volta a aparecer se a descricao for usada de novo depois de `hiddenAt`. */
export type HiddenDescriptionDto = { walletId: string; key: string; hiddenAt: string };

export type SyncPushResponseDto = {
  appliedCount: number;
  /** Eventos recusados em definitivo. O cliente nao deve reenviar. */
  rejected: { eventId: string; reason: string }[];
};

export type SyncPullResponseDto = {
  walletId: string;
  nextSeq: number;
  hasMore: boolean;
  transactions: SyncedTransactionDto[];
  recurringExpenses: SyncedRecurringExpenseDto[];
  hiddenDescriptions: HiddenDescriptionDto[];
};
