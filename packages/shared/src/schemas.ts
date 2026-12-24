import { z } from "zod";
import { CategoryType, SyncEventType, TransactionType, WalletRole } from "./enums";
import { monthKeyRegex } from "./recurring";

/** Teto de R$ 1 bilhao: evita overflow e valores absurdos vindos de um cliente adulterado. */
export const MAX_AMOUNT_CENTS = 100_000_000_000;
export const MAX_DESCRIPTION_LENGTH = 200;
export const MAX_SYNC_EVENTS = 100;
export const MAX_INSTALLMENTS = 120;
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

// Sem gerar codigo em tempo de execucao: a CSP do site e o Worker proibem eval.
z.config({ jitless: true });

const uuid = z.guid().transform((value) => value.toLowerCase());
const amountCents = z.number().int().positive().max(MAX_AMOUNT_CENTS);
const isoDate = z.iso.datetime({ offset: true });
const description = z.string().trim().min(1).max(MAX_DESCRIPTION_LENGTH);
const monthKey = z.string().regex(monthKeyRegex);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const TransactionPayloadSchema = z
  .object({
    id: uuid,
    walletId: uuid,
    accountId: uuid,
    type: z.enum(TransactionType),
    amountCents,
    occurredAt: isoDate,
    description,
    categoryId: uuid.nullable().optional(),
    counterpartyAccountId: uuid.nullable().optional(),
    deletedAt: isoDate.nullable().optional(),
    /** Dia em que o gasto foi pago. Nulo: falta pagar. Ausente: versao antiga do app, que nao conhece o campo. */
    paidAt: isoDate.nullable().optional(),
    recurringExpenseId: uuid.nullable().optional(),
    recurringMonth: monthKey.nullable().optional(),
    installmentId: uuid.nullable().optional(),
    installmentNumber: z.number().int().min(1).max(MAX_INSTALLMENTS).nullable().optional(),
    installmentCount: z.number().int().min(1).max(MAX_INSTALLMENTS).nullable().optional()
  })
  .superRefine((value, ctx) => {
    const hasRecurringExpenseId = Boolean(value.recurringExpenseId);
    if (hasRecurringExpenseId !== Boolean(value.recurringMonth)) {
      ctx.addIssue({ code: "custom", message: "Recurring transaction metadata is incomplete" });
    }
    if (hasRecurringExpenseId && value.type !== TransactionType.EXPENSE) {
      ctx.addIssue({ code: "custom", message: "Recurring transactions must be expenses" });
    }
    if (value.paidAt && value.type !== TransactionType.EXPENSE) {
      ctx.addIssue({ code: "custom", message: "Only expenses can be paid" });
    }
    const installment = [value.installmentId, value.installmentNumber, value.installmentCount].filter(Boolean).length;
    if (installment !== 0 && installment !== 3) {
      ctx.addIssue({ code: "custom", message: "Installment metadata is incomplete" });
    }
    if ((value.installmentNumber ?? 0) > (value.installmentCount ?? 0)) {
      ctx.addIssue({ code: "custom", message: "Installment number is out of range" });
    }
    if (installment && (value.type !== TransactionType.EXPENSE || hasRecurringExpenseId)) {
      ctx.addIssue({ code: "custom", message: "Installments must be plain expenses" });
    }
    if (value.type === TransactionType.TRANSFER) {
      if (!value.counterpartyAccountId || value.counterpartyAccountId === value.accountId) {
        ctx.addIssue({ code: "custom", message: "Transfers need a different counterparty account" });
      }
    } else if (value.counterpartyAccountId) {
      ctx.addIssue({ code: "custom", message: "Counterparty account is only for transfers" });
    }
  });

export const RecurringExpensePayloadSchema = z.object({
  id: uuid,
  walletId: uuid,
  accountId: uuid,
  description,
  amountCents,
  categoryId: uuid.nullable().optional(),
  dayOfMonth: z.number().int().min(1).max(31),
  startMonth: monthKey,
  archivedAt: isoDate.nullable().optional()
});

/** Tira uma descricao da lista de sugestoes da carteira. Os lancamentos nao mudam. */
export const HiddenDescriptionPayloadSchema = z.object({ id: uuid, walletId: uuid, description });

export const SyncPushSchema = z.strictObject({
  deviceId: z.string().min(1).max(64),
  walletId: uuid,
  events: z
    .array(
      z.strictObject({
        eventId: uuid,
        eventType: z.enum(SyncEventType),
        payload: z.unknown()
      })
    )
    .max(MAX_SYNC_EVENTS)
});

export const SyncPullQuerySchema = z.object({
  walletId: uuid,
  sinceSeq: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
});

export const LoginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH)
});

const newPassword = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);
const personName = z.string().trim().min(2).max(80);

export const ChangePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  newPassword
});

export const WalletInputSchema = z.strictObject({ name: z.string().trim().min(2).max(60) });

export const CreateCategorySchema = z.strictObject({
  name: z.string().trim().min(2).max(60),
  type: z.enum(CategoryType),
  color: hexColor.optional(),
  icon: z.string().regex(/^[a-z-]{1,40}$/).optional(),
  /** Meta de gasto do mes. Nulo: sem meta. */
  monthlyLimitCents: amountCents.nullable().optional()
});

export const UpdateCategorySchema = CreateCategorySchema.omit({ type: true }).partial().extend({
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  archived: z.boolean().optional()
});

export const DeleteCategorySchema = z.strictObject({ reassignTo: uuid.nullable().optional() });

const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

/** O servidor faz um pedido a este endereco. Aceitar qualquer um deixaria usa-lo para atacar terceiros (SSRF). */
function isPushEndpoint(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    (PUSH_HOSTS.includes(url.hostname) || PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix)))
  );
}

export const PushSubscriptionSchema = z.strictObject({ endpoint: z.string().max(1000).refine(isPushEndpoint) });

const memberRole = z.enum([WalletRole.EDITOR, WalletRole.VIEWER]);

export const CreateUserSchema = z.strictObject({
  name: personName,
  email: LoginSchema.shape.email,
  password: newPassword,
  walletId: uuid,
  walletRole: memberRole.default(WalletRole.EDITOR)
});

export const UpdateUserSchema = z.strictObject({
  name: personName.optional(),
  password: newPassword.optional(),
  walletId: uuid.optional(),
  walletRole: memberRole.optional()
});

export type TransactionPayload = z.infer<typeof TransactionPayloadSchema>;
export type RecurringExpensePayload = z.infer<typeof RecurringExpensePayloadSchema>;
export type HiddenDescriptionPayload = z.infer<typeof HiddenDescriptionPayloadSchema>;
export type SyncPushDto = z.infer<typeof SyncPushSchema>;
