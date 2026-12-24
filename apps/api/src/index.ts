import { Hono } from "hono";
import { rememberOrigin, remindBills } from "./bills";
import { findConfigProblems, type AppEnv } from "./env";
import { ApiError, logSecurity } from "./http";
import { limitInMemory, normalizeIp } from "./rate-limit";
import { auth } from "./routes/auth";
import { push } from "./routes/push";
import { sync } from "./routes/sync";
import { users } from "./routes/users";
import { wallets } from "./routes/wallets";
import { ensureReady } from "./schema";

const api = new Hono<AppEnv>().basePath("/api");

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY"
};

api.use(async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) c.res.headers.set(name, value);
});

api.get("/health", (c) => c.json({ status: "ok" }));

api.use(async (c, next) => {
  c.set("clientIp", normalizeIp(c.req.header("cf-connecting-ip") ?? ""));
  limitInMemory(`ip:${c.get("clientIp")}`, 300);

  // CSRF: alem do cookie SameSite=Strict, toda escrita precisa vir da propria pagina do app.
  const isRead = c.req.method === "GET" || c.req.method === "HEAD";
  if (!isRead && c.req.header("origin") !== new URL(c.req.url).origin) {
    logSecurity("cross_origin_blocked", { path: c.req.path });
    throw new ApiError(403, "CROSS_ORIGIN", "Pedido bloqueado por segurança.");
  }

  const missing = findConfigProblems(c.env);
  if (missing.length) {
    return c.json({ code: "SETUP_REQUIRED", message: "Falta configurar o aplicativo na Cloudflare.", missing }, 503);
  }
  await ensureReady(c.env);
  await rememberOrigin(c.env.DB, new URL(c.req.url).origin);
  await next();
});

api.route("/auth", auth);
api.route("/wallets", wallets);
api.route("/users", users);
api.route("/sync", sync);
api.route("/push", push);

api.notFound((c) => c.json({ code: "NOT_FOUND", message: "Endereço não encontrado." }, 404));

api.onError((error, c) => {
  if (error instanceof ApiError) {
    if (error.retryAfter) c.header("Retry-After", String(error.retryAfter));
    return c.json({ code: error.code, message: error.message }, error.status);
  }
  // O detalhe fica no log da Cloudflare. Quem chamou nunca ve mensagem do banco.
  console.error(JSON.stringify({ kind: "error", path: c.req.path, message: error.message, stack: error.stack }));
  return c.json({ code: "INTERNAL_ERROR", message: "Algo deu errado do nosso lado. Tente de novo em instantes." }, 500);
});

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api" || pathname.startsWith("/api/")) return api.fetch(request, env, ctx);
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
  },
  /** Horario em wrangler.jsonc. */
  async scheduled(_controller, env) {
    if (findConfigProblems(env).length) return;
    await ensureReady(env);
    await remindBills(env);
  }
} satisfies ExportedHandler<AppEnv["Bindings"]>;
