import { z } from "zod";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const ChatResponseSchema = z.object({
  reply: z.string(),
  toolCalls: z
    .array(z.object({ name: z.string(), input: z.unknown(), output: z.unknown(), isError: z.boolean() }))
    .default([]),
  simInput: z.unknown().nullish(),
});
export type ChatResponse = z.infer<typeof ChatResponseSchema>;
export type ToolCall = ChatResponse["toolCalls"][number];

export const MAX_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 4000;

export type ChatErrorKind = "not-configured" | "rate-limited" | "bad-request" | "upstream" | "network" | "unknown";

export class ChatApiError extends Error {
  readonly kind: ChatErrorKind;
  readonly status: number | undefined;
  constructor(kind: ChatErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ChatApiError";
    this.kind = kind;
    this.status = status;
  }
}

const KIND_BY_STATUS: Record<number, ChatErrorKind> = {
  400: "bad-request",
  429: "rate-limited",
  502: "upstream",
  503: "not-configured",
};

const FALLBACK_TEXT: Record<ChatErrorKind, string> = {
  "not-configured": "Falta configurar la clave de Anthropic en el servidor.",
  "rate-limited": "Demasiadas consultas seguidas. Esperá un momento y volvé a intentar.",
  "bad-request": "El servidor rechazó la consulta.",
  upstream: "El modelo no respondió. Volvé a intentar en un momento.",
  network: "No se pudo conectar con el servidor del copiloto.",
  unknown: "El copiloto devolvió un error inesperado.",
};

/** La API vive bajo el mismo prefijo que la app; nunca rutas absolutas. */
const CHAT_URL = `${import.meta.env.BASE_URL}api/chat`;

export const isAbortError = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

export async function sendChat(messages: ChatMessage[], signal?: AbortSignal): Promise<ChatResponse> {
  let res: Response;
  try {
    res = await fetch(CHAT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages }),
      signal: signal ?? null,
    });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ChatApiError("network", FALLBACK_TEXT.network);
  }

  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    // Sin API detrás (p. ej. `vite preview` o el proxy sin backend) llega 404/500 sin el JSON del contrato.
    const kind = KIND_BY_STATUS[res.status] ?? (res.status === 404 || res.status >= 500 ? "network" : "unknown");
    const detail = z.object({ error: z.string() }).safeParse(body);
    const text =
      kind === "not-configured" || !detail.success ? FALLBACK_TEXT[kind] : `${FALLBACK_TEXT[kind]} (${detail.data.error})`;
    throw new ChatApiError(kind, text, res.status);
  }
  const parsed = ChatResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ChatApiError("unknown", "La respuesta del copiloto no tiene el formato esperado.", res.status);
  }
  return parsed.data;
}
