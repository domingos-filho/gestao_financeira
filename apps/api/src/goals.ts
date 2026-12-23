import { GoalLevel, goalLevel, shiftMonthKey, UserRole } from "@gf/shared";
import type { Context } from "hono";
import type { AppEnv } from "./env";
import { sendPush } from "./web-push";

/** O mes e o dia valem no horario de Brasilia, nao em UTC: as 21h do dia 31 ainda e o mes atual. */
export const todayInBrazil = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Confere as metas depois da resposta. Falhar aqui nunca atrapalha o lancamento, que ja esta salvo. */
export function checkGoalsLater(c: Context<AppEnv>, walletId: string) {
  c.executionCtx.waitUntil(
    checkGoals(c, walletId).catch((error: unknown) =>
      console.error(JSON.stringify({ kind: "error", path: "goals", message: error instanceof Error ? error.message : "unknown" }))
    )
  );
}

async function checkGoals(c: Context<AppEnv>, walletId: string) {
  const db = c.env.DB;
  const today = todayInBrazil();
  const month = today.slice(0, 7);
  const goals = await db
    .prepare(
      `SELECT c.id, c.monthly_limit_cents AS limitCents, COALESCE(a.level, 0) AS previous,
         COALESCE(SUM(CASE WHEN substr(t.occurred_at, 1, 10) <= ?2 THEN t.amount_cents END), 0) AS spentCents,
         COALESCE(SUM(CASE WHEN substr(t.occurred_at, 1, 10) > ?2 THEN t.amount_cents END), 0) AS plannedCents
       FROM categories c
       LEFT JOIN goal_alerts a ON a.category_id = c.id AND a.month = ?3
       LEFT JOIN transactions t ON t.category_id = c.id AND t.type = 'EXPENSE' AND t.deleted_at IS NULL
         AND t.occurred_at >= ?3 AND t.occurred_at < ?4
       WHERE c.wallet_id = ?1 AND c.monthly_limit_cents IS NOT NULL AND c.archived_at IS NULL GROUP BY c.id`
    )
    .bind(walletId, today, month, shiftMonthKey(month, 1))
    .all<{ id: string; limitCents: number; previous: number; spentCents: number; plannedCents: number }>();

  const changed = goals.results.map((goal) => ({ ...goal, level: goalLevel(goal) })).filter((goal) => goal.level !== goal.previous);
  if (!changed.length) return;
  // Se o gasto cai, o nivel desce em silencio e o aviso pode voltar mais tarde no mesmo mes.
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO goal_alerts (category_id, month, level, alerted_at)
       SELECT value->>'id', ?1, value->>'level', value->>'alertedAt' FROM json_each(?2) WHERE true
       ON CONFLICT(category_id, month) DO UPDATE SET level = excluded.level,
         alerted_at = CASE WHEN excluded.level > goal_alerts.level THEN excluded.alerted_at ELSE goal_alerts.alerted_at END`
    )
    .bind(month, JSON.stringify(changed.map(({ id, level }) => ({ id, level, alertedAt: level > GoalLevel.OK ? now : 0 }))))
    .run();
  if (!changed.some((goal) => goal.level > goal.previous)) return;

  // Quem acabou de lancar ja ve o aviso na tela; a notificacao vai para os outros aparelhos da carteira.
  const devices = await db
    .prepare(
      `SELECT p.id, p.endpoint FROM push_subscriptions p JOIN users u ON u.id = p.user_id
       WHERE p.session_id <> ?2 AND (u.role = ?3 OR p.user_id IN (SELECT user_id FROM wallet_members WHERE wallet_id = ?1))
       ORDER BY p.created_at DESC LIMIT 20`
    )
    .bind(walletId, c.get("sessionId"), UserRole.ADMIN)
    .all<{ id: string; endpoint: string }>();
  await sendPush(c.env, `https://${new URL(c.req.url).host}`, devices.results);
}
