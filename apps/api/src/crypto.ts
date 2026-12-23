const encoder = new TextEncoder();

/**
 * O plano gratuito da Cloudflare corta pedidos acima de ~10 ms de CPU, e 100 mil iteracoes passam disso.
 * A defesa contra quebra offline e a pimenta (AUTH_SECRET), que nao fica no banco: sem ela o hash e inutil.
 * O numero vai gravado em cada hash, entao pode subir depois sem invalidar as senhas atuais.
 */
const PBKDF2_ITERATIONS = 50_000;

export function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function constantTimeEqual(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return diff === 0;
}

export function randomToken() {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256(value: string) {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

export async function hmacBytes(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign"
  ]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
}

export async function hmac(secret: string, value: string) {
  return toBase64Url(await hmacBytes(secret, value));
}

async function derive(password: string, secret: string, salt: Uint8Array, iterations: number) {
  // A senha passa por HMAC com a pimenta antes do PBKDF2: um vazamento so do banco nao permite forca bruta.
  const peppered = await hmacBytes(secret, `password:${password.normalize("NFKC")}`);
  const key = await crypto.subtle.importKey("raw", peppered, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string, secret: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, secret, salt, PBKDF2_ITERATIONS);
  return `v1$${PBKDF2_ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(hash)}`;
}

// Formato valido com hash impossivel: mantem o tempo de resposta igual quando o e-mail nao existe.
const DUMMY_HASH = `v1$${PBKDF2_ITERATIONS}$${"A".repeat(22)}$${"A".repeat(43)}`;

export async function verifyPassword(password: string, stored: string | null, secret: string) {
  const [version, iterations, salt, hash] = (stored ?? DUMMY_HASH).split("$");
  if (version !== "v1" || !iterations || !salt || !hash) return false;
  const actual = await derive(password, secret, fromBase64Url(salt), Number(iterations));
  return constantTimeEqual(actual, fromBase64Url(hash)) && stored !== null;
}
