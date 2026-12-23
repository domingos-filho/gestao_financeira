import { fromBase64Url, hmacBytes, toBase64Url } from "./crypto";
import type { Bindings } from "./env";

const encoder = new TextEncoder();
const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" } as const;

type Vapid = { publicKey: string; privateKey: CryptoKey };

async function storageKey(env: Bindings) {
  return crypto.subtle.importKey("raw", await hmacBytes(env.AUTH_SECRET, "vapid-storage"), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function open(env: Bindings, stored: string): Promise<Vapid | null> {
  const [iv = "", data = ""] = stored.split(".");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64Url(iv) }, await storageKey(env), fromBase64Url(data));
    const jwk = JSON.parse(new TextDecoder().decode(plain)) as JsonWebKey;
    const point = new Uint8Array([4, ...fromBase64Url(jwk.x ?? ""), ...fromBase64Url(jwk.y ?? "")]);
    return { publicKey: toBase64Url(point), privateKey: await crypto.subtle.importKey("jwk", jwk, ALGORITHM, false, ["sign"]) };
  } catch {
    return null;
  }
}

/** Cria a chave na primeira vez e guarda cifrada com AUTH_SECRET: nada a mais para configurar no painel. */
async function loadVapid(env: Bindings): Promise<Vapid> {
  const read = () => env.DB.prepare("SELECT value FROM app_meta WHERE key = 'vapid'").first<{ value: string }>();
  const current = await read();
  const opened = current && (await open(env, current.value));
  if (opened) return opened;

  const pair = (await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await storageKey(env), encoder.encode(JSON.stringify(jwk)));
  const value = `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(data))}`;
  if (current) {
    // AUTH_SECRET mudou: as inscricoes feitas com a chave antiga nao servem mais.
    await env.DB.batch([
      env.DB.prepare("UPDATE app_meta SET value = ?1 WHERE key = 'vapid'").bind(value),
      env.DB.prepare("DELETE FROM push_subscriptions")
    ]);
  } else {
    await env.DB.prepare("INSERT OR IGNORE INTO app_meta (key, value) VALUES ('vapid', ?1)").bind(value).run();
  }
  const saved = await read();
  const vapid = saved && (await open(env, saved.value));
  if (!vapid) throw new Error("vapid key could not be stored");
  return vapid;
}

let cached: Promise<Vapid> | null = null;

export function getVapid(env: Bindings) {
  cached ??= loadVapid(env).catch((error) => {
    cached = null;
    throw error;
  });
  return cached;
}

const encode = (value: object) => toBase64Url(encoder.encode(JSON.stringify(value)));

/**
 * Manda so um toque, sem conteudo: o Google e a Apple nao recebem nada sobre os gastos.
 * O aparelho acorda e busca o texto em /api/push/message com a propria sessao.
 */
export async function sendPush(env: Bindings, subject: string, devices: { id: string; endpoint: string }[]) {
  if (!devices.length) return;
  const { publicKey, privateKey } = await getVapid(env);
  const tokens = new Map<string, Promise<string>>();
  const tokenFor = (origin: string) => {
    const existing = tokens.get(origin);
    if (existing) return existing;
    const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })}`;
    const token = crypto.subtle
      .sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, encoder.encode(unsigned))
      .then((signature) => `${unsigned}.${toBase64Url(new Uint8Array(signature))}`);
    tokens.set(origin, token);
    return token;
  };

  const expired: string[] = [];
  await Promise.all(
    devices.map(async ({ id, endpoint }) => {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
          headers: { TTL: "86400", Urgency: "normal", Authorization: `vapid t=${await tokenFor(new URL(endpoint).origin)}, k=${publicKey}` }
        });
        if (response.status === 404 || response.status === 410) expired.push(id);
        else if (!response.ok) console.error(JSON.stringify({ kind: "error", path: "push", status: response.status }));
      } catch {
        // Servico fora do ar: o aviso continua aparecendo dentro do app.
      }
    })
  );
  if (expired.length) {
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE id IN (SELECT value FROM json_each(?1))").bind(JSON.stringify(expired)).run();
  }
}
