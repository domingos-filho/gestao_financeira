import { goalAlertText, PushSubscriptionSchema, UserRole } from "@gf/shared";
import { Hono } from "hono";
import { billsText, pendingBills } from "../bills";
import { sha256 } from "../crypto";
import type { AppEnv } from "../env";
import { todayInBrazil } from "../goals";
import { parseBody } from "../http";
import { requireUser } from "../session";
import { getVapid } from "../web-push";

const MAX_DEVICES_PER_USER = 10;

export const push = new Hono<AppEnv>();
push.use(requireUser);

push.get("/key", async (c) => c.json({ publicKey: (await getVapid(c.env)).publicKey }));

push.post("/subscriptions", async (c) => {
  const { endpoint } = await parseBody(c, PushSubscriptionSchema);
  const user = c.get("user");
  const db = c.env.DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_subscriptions (id, session_id, user_id, endpoint, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET session_id = excluded.session_id, user_id = excluded.user_id`
      )
      .bind(await sha256(endpoint), c.get("sessionId"), user.id, endpoint, Date.now()),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN
         (SELECT id FROM push_subscriptions WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ${MAX_DEVICES_PER_USER})`
      )
      .bind(user.id)
  ]);
  return c.body(null, 204);
});

push.delete("/subscriptions", async (c) => {
  const { endpoint } = await parseBody(c, PushSubscriptionSchema);
  await c.env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?1 AND user_id = ?2")
    .bind(await sha256(endpoint), c.get("user").id)
    .run();
  return c.body(null, 204);
});

/** Texto da notificacao, sem valores: ela aparece na tela bloqueada. */
push.get("/message", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT c.name, c.wallet_id AS walletId, a.level, a.alerted_at AS alertedAt FROM goal_alerts a JOIN categories c ON c.id = a.category_id
     WHERE a.month = ?1 AND a.level > 0 AND c.monthly_limit_cents IS NOT NULL AND (?3 OR c.wallet_id IN (SELECT wallet_id FROM wallet_members WHERE user_id = ?2))
     ORDER BY a.alerted_at DESC LIMIT 5`
  )
    .bind(todayInBrazil().slice(0, 7), user.id, user.role === UserRole.ADMIN ? 1 : 0)
    .all<{ name: string; walletId: string; level: number; alertedAt: number }>();
  const [latest] = rows.results;
  const reminded = await c.env.DB.prepare("SELECT value FROM app_meta WHERE key = 'bills_reminded_at'").first<{ value: string }>();
  // O toque chega vazio: vale o assunto mais recente.
  if (Number(reminded?.value ?? 0) > (latest?.alertedAt ?? 0)) {
    const today = todayInBrazil();
    const bills = await pendingBills(c.env.DB, today, user.role === UserRole.ADMIN ? null : user.id);
    if (bills[0]) return c.json({ body: billsText(bills, today), url: `/wallets/${bills[0].walletId}/upcoming`, tag: "contas" });
  }
  if (!latest) return c.json({ body: "Confira suas metas do mês.", url: "/" });
  const together = rows.results.filter((row) => row.alertedAt === latest.alertedAt && row.walletId === latest.walletId);
  return c.json({ body: `${together.map((row) => goalAlertText(row.name, row.level)).join(". ")}.`, url: `/wallets/${latest.walletId}/goals` });
});
