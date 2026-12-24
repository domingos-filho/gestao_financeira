import { clampRecurringDay, UserRole } from "@gf/shared";
import type { Bindings } from "./env";
import { todayInBrazil } from "./goals";
import { sendPush } from "./web-push";

export type PendingBill = { walletId: string; description: string; day: string };

const shiftDay = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Gastos sem pagamento que vencem ate amanha. Sem `userId`, olha todas as carteiras (uso do agendador). */
export async function pendingBills(db: D1Database, today: string, userId: string | null = null): Promise<PendingBill[]> {
  const tomorrow = shiftDay(today, 1);
  const months = [...new Set([today.slice(0, 7), tomorrow.slice(0, 7)])];
  const allowed = (column: string) => `(?1 IS NULL OR ${column} IN (SELECT wallet_id FROM wallet_members WHERE user_id = ?1))`;
  const [launched, ...waiting] = await db.batch<{ walletId: string; description: string; day: string; dayOfMonth: number }>([
    db
      .prepare(
        `SELECT wallet_id AS walletId, description, substr(occurred_at, 1, 10) AS day FROM transactions
         WHERE type = 'EXPENSE' AND deleted_at IS NULL AND paid_at IS NULL AND occurred_at < ?2 AND ${allowed("wallet_id")}
         ORDER BY occurred_at LIMIT 200`
      )
      .bind(userId, shiftDay(today, 2)),
    // Conta fixa do mes que ninguem lancou ainda: o lancamento so nasce quando alguem abre o app.
    ...months.map((month) =>
      db
        .prepare(
          `SELECT r.wallet_id AS walletId, r.description, r.day_of_month AS dayOfMonth FROM recurring_expenses r
           WHERE r.start_month <= ?2 AND (r.archived_at IS NULL OR substr(r.archived_at, 1, 7) > ?2) AND ${allowed("r.wallet_id")}
             AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.recurring_expense_id = r.id AND t.recurring_month = ?2)
           LIMIT 200`
        )
        .bind(userId, month)
    )
  ]);
  const rules = waiting.flatMap((result, index) => {
    const month = months[index] ?? "";
    return result.results.map(({ walletId, description, dayOfMonth }) => ({
      walletId,
      description,
      day: `${month}-${String(clampRecurringDay(dayOfMonth, month)).padStart(2, "0")}`
    }));
  });
  return [...(launched?.results ?? []), ...rules.filter((bill) => bill.day <= tomorrow)];
}

/** Aparece na tela bloqueada: diz qual conta, nunca quanto. */
export function billsText(bills: PendingBill[], today: string) {
  const say = (rows: PendingBill[], one: string, many: string) => (rows.length ? [rows.length === 1 ? `${rows[0]?.description} ${one}` : `${rows.length} contas ${many}`] : []);
  return `${[
    ...say(bills.filter((bill) => bill.day === today), "vence hoje", "vencem hoje"),
    ...say(bills.filter((bill) => bill.day < today), "venceu e ainda não foi pago", "venceram e ainda não foram pagas"),
    ...say(bills.filter((bill) => bill.day > today), "vence amanhã", "vencem amanhã")
  ].join(". ")}.`;
}

let knownOrigin = "";

/** O agendador roda sem pedido, entao nao sabe o endereco do app. Guarda uma vez por instancia. */
export async function rememberOrigin(db: D1Database, origin: string) {
  if (knownOrigin === origin) return;
  await db
    .prepare("INSERT INTO app_meta (key, value) VALUES ('origin', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value")
    .bind(origin)
    .run();
  knownOrigin = origin;
}

/** Uma vez por dia: toca os aparelhos de quem tem conta vencendo ou vencida, ate alguem marcar como paga. */
export async function remindBills(env: Bindings) {
  const bills = await pendingBills(env.DB, todayInBrazil());
  if (!bills.length) return;
  const [origin, devices] = await env.DB.batch<{ value: string; id: string; endpoint: string }>([
    env.DB.prepare("SELECT value FROM app_meta WHERE key = 'origin'"),
    env.DB
      .prepare(
        `SELECT p.id, p.endpoint FROM push_subscriptions p JOIN users u ON u.id = p.user_id
         WHERE u.role = ?2 OR p.user_id IN (SELECT user_id FROM wallet_members WHERE wallet_id IN (SELECT value FROM json_each(?1)))
         ORDER BY p.created_at DESC LIMIT 20`
      )
      .bind(JSON.stringify([...new Set(bills.map((bill) => bill.walletId))]), UserRole.ADMIN)
  ]);
  const subject = origin?.results[0]?.value;
  if (!subject || !devices?.results.length) return;
  await env.DB
    .prepare("INSERT INTO app_meta (key, value) VALUES ('bills_reminded_at', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(String(Date.now()))
    .run();
  await sendPush(env, subject, devices.results);
}
