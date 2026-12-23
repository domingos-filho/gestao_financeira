import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv } from "./env";

export const MAX_BODY_BYTES = 256 * 1024;

export class ApiError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 503,
    readonly code: string,
    message: string,
    readonly retryAfter?: number
  ) {
    super(message);
  }
}

export const notFound = (message: string) => new ApiError(404, "NOT_FOUND", message);
export const conflict = (message: string) => new ApiError(409, "CONFLICT", message);
export const badRequest = (message: string) => new ApiError(400, "INVALID_REQUEST", message);
export const forbidden = () => new ApiError(403, "FORBIDDEN", "Você não tem permissão para esta ação.");

/** Le o corpo contando os bytes: Content-Length pode mentir ou nem existir. */
async function readBody(request: Request) {
  const tooLarge = () => new ApiError(413, "PAYLOAD_TOO_LARGE", "Os dados enviados são grandes demais.");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    throw tooLarge();
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function parseBody<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.output<T>> {
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Formato de dados não suportado.");
  }
  let json: unknown;
  try {
    json = JSON.parse(await readBody(c.req.raw));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw badRequest("Dados inválidos.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")).filter(Boolean))];
    throw badRequest(fields.length ? `Confira os campos: ${fields.slice(0, 5).join(", ")}.` : "Dados inválidos.");
  }
  return parsed.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function uuidParam(c: Context<AppEnv>, name: string) {
  const value = (c.req.param(name) ?? "").toLowerCase();
  if (!UUID.test(value)) {
    throw notFound("Registro não encontrado.");
  }
  return value;
}

export function logSecurity(event: string, details: Record<string, unknown> = {}) {
  console.warn(JSON.stringify({ kind: "security", event, ...details }));
}
