export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly missing: string[] = []
  ) {
    super(message);
  }
}

let onSessionLost: (() => void) | null = null;

export function setSessionLostHandler(handler: (() => void) | null) {
  onSessionLost = handler;
}

export const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : "Algo deu errado. Tente de novo em instantes.";

/** Chamada unica a API. A sessao viaja em cookie HttpOnly: nenhum token passa por este codigo. */
export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "same-origin",
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "Sem conexão. Verifique a internet e tente de novo.");
  }
  if (response.status === 204) return undefined as T;

  const data = (await response.json().catch(() => null)) as (T & { code?: string; message?: string; missing?: string[] }) | null;
  if (response.ok && data !== null) return data;
  if (response.status === 401 && data?.code === "UNAUTHENTICATED") onSessionLost?.();
  throw new ApiError(
    response.status,
    data?.code ?? "UNKNOWN",
    data?.message ?? "O servidor não respondeu como esperado. Tente de novo em instantes.",
    data?.missing
  );
}
