import { existsSync, statSync } from "node:fs";
import { extname } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { z } from "zod";
import { DEFAULT_MODEL, runChat, type ChatClient } from "./chat";

export const MAX_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 4000;

export const ChatBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
      }),
    )
    .min(1)
    .max(MAX_MESSAGES)
    // La API exige empezar con user, y terminar con assistant sería un prefill (no soportado).
    .refine((m) => m[0]?.role === "user" && m[m.length - 1]?.role === "user", {
      message: "El primer y el último mensaje deben ser del usuario",
    }),
});

export interface AppOptions {
  /** Cliente de Anthropic; null si falta ANTHROPIC_API_KEY (el chat responde 503). */
  client: ChatClient | null;
  model?: string;
  /** Directorio del front compilado; si no existe se omite (modo dev). */
  staticDir?: string | null;
  logger?: FastifyServerOptions["logger"];
}

const isDirectory = (path: string): boolean => existsSync(path) && statSync(path).isDirectory();

/** Traduce errores del SDK a status HTTP (clase más específica primero). */
function mapAnthropicError(err: unknown): { status: number; error: string } {
  if (err instanceof Anthropic.RateLimitError) {
    return { status: 429, error: "El servicio de IA está recibiendo demasiados pedidos. Probá de nuevo en un momento." };
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return { status: 502, error: "El servidor no pudo autenticarse con el servicio de IA (revisar ANTHROPIC_API_KEY)." };
  }
  if (err instanceof Anthropic.NotFoundError) {
    return { status: 502, error: "El modelo configurado no existe o no está disponible (revisar ANTHROPIC_MODEL)." };
  }
  if (err instanceof Anthropic.BadRequestError) {
    return { status: 502, error: "El servicio de IA rechazó el pedido." };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 502, error: "No se pudo conectar con el servicio de IA." };
  }
  if (err instanceof Anthropic.APIError) {
    return { status: 502, error: "El servicio de IA devolvió un error. Probá de nuevo en un momento." };
  }
  return { status: 500, error: "Error interno del servidor." };
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 256 * 1024 });
  const model = options.model || DEFAULT_MODEL;

  // Todos los errores salen como { error: string } (incluido JSON mal formado).
  app.setErrorHandler((err: { statusCode?: number; message?: string }, request, reply) => {
    const status = typeof err.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) request.log.error({ err }, "error no controlado");
    return reply.code(status).send({ error: status === 500 ? "Error interno del servidor." : (err.message ?? "Pedido inválido.") });
  });

  app.get("/health", async () => ({ ok: true }));

  app.post("/api/chat", async (request, reply) => {
    const parsed = ChatBodySchema.safeParse(request.body);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
      return reply.code(400).send({ error: `Body inválido: ${detail}` });
    }
    if (!options.client) {
      return reply.code(503).send({ error: "El copiloto no está disponible: falta configurar ANTHROPIC_API_KEY en el servidor." });
    }

    try {
      // Se loguea solo metadata (nunca la clave ni el texto de los mensajes).
      return await runChat(options.client, parsed.data.messages, {
        model,
        onIteration: ({ iteration, stopReason, toolNames, usage }) =>
          request.log.info(
            {
              iteration,
              stopReason,
              toolNames,
              inputTokens: usage.input_tokens,
              outputTokens: usage.output_tokens,
              cacheReadTokens: usage.cache_read_input_tokens,
            },
            "chat: iteración",
          ),
      });
    } catch (err) {
      const mapped = mapAnthropicError(err);
      const status = err instanceof Anthropic.APIError ? err.status : undefined;
      request.log.error({ errorName: err instanceof Error ? err.name : typeof err, upstreamStatus: status }, "chat: error");
      return reply.code(mapped.status).send({ error: mapped.error });
    }
  });

  const staticDir = options.staticDir && isDirectory(options.staticDir) ? options.staticDir : null;
  if (staticDir) {
    await app.register(fastifyStatic, { root: staticDir, prefix: "/" });
    app.log.info({ staticDir }, "front estático habilitado");
  }

  // Fallback de SPA: rutas del front (sin extensión) devuelven index.html; el resto es 404 JSON.
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split("?")[0] ?? "/";
    const isApi = path === "/api" || path.startsWith("/api/") || path === "/health";
    const isPage = (request.method === "GET" || request.method === "HEAD") && extname(path) === "";
    if (staticDir && !isApi && isPage) return reply.sendFile("index.html");
    return reply.code(404).send({ error: "No encontrado." });
  });

  return app;
}
