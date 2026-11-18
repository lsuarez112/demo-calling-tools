import type Anthropic from "@anthropic-ai/sdk";
import { TOOLS, anthropicToolDefs } from "@copiloto/sim-core";
import { ZodError } from "zod";
import { SYSTEM_PROMPT } from "./system-prompt";

/** Modelo por defecto de la demo (configurable con ANTHROPIC_MODEL). */
export const DEFAULT_MODEL = "claude-haiku-5-5";
/** Tope de llamadas a la API por turno, para acotar gasto. */
export const MAX_ITERATIONS = 6;
/** Incluye los tokens de razonamiento del modelo; las respuestas visibles son cortas. */
export const MAX_TOKENS = 4096;

/** Parte del cliente de Anthropic que usa el loop (permite inyectar uno falso en los tests). */
export interface ChatClient {
  messages: {
    create(body: Anthropic.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Message>;
  };
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ToolCallRecord {
  name: string;
  input: unknown;
  output: unknown;
  isError: boolean;
}

export interface ChatResult {
  reply: string;
  toolCalls: ToolCallRecord[];
  /** Input de la última llamada exitosa a simulate_flight, tal como lo mandó el modelo. */
  simInput: Record<string, unknown> | null;
}

export interface ChatOptions {
  model?: string;
  /** Aviso opcional por iteración (para logs): sin contenido de mensajes. */
  onIteration?: (info: { iteration: number; stopReason: string | null; toolNames: string[]; usage: Anthropic.Usage }) => void;
}

type ToolName = keyof typeof TOOLS;
const isToolName = (name: string): name is ToolName => Object.hasOwn(TOOLS, name);

// Se arma una sola vez: orden y contenido deterministas para no invalidar la caché del prefijo.
const TOOL_DEFS: Anthropic.Tool[] = anthropicToolDefs().map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: t.input_schema as Anthropic.Tool.InputSchema,
}));

const errorMessage = (err: unknown): string => {
  if (err instanceof ZodError) return err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
  return err instanceof Error ? err.message : String(err);
};

/** Ejecuta una tool de sim-core. Nunca tira: los errores vuelven como registro con isError. */
export function executeTool(name: string, input: unknown): ToolCallRecord {
  if (!isToolName(name)) return { name, input, output: { error: `Herramienta desconocida: ${name}` }, isError: true };
  try {
    const run = TOOLS[name].run as (i: unknown) => unknown;
    const output = run(input);
    // simulate_flight no tira: devuelve { ok: false, error }.
    if (typeof output === "object" && output !== null && "ok" in output && output.ok === false) {
      const error = "error" in output ? String(output.error) : "Error en la simulación";
      return { name, input, output: { error }, isError: true };
    }
    return { name, input, output, isError: false };
  } catch (err) {
    return { name, input, output: { error: errorMessage(err) }, isError: true };
  }
}

const textOf = (message: Anthropic.Message): string =>
  message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

const REPLY_REFUSAL = "No puedo ayudar con ese pedido. Si querés, puedo simular el vuelo de un cohete genérico a partir de sus parámetros físicos.";
const REPLY_TRUNCATED = "La respuesta quedó cortada por el límite de longitud. Probá con un pedido más acotado.";
const REPLY_ITERATION_LIMIT = "Llegué al límite de pasos para este pedido sin terminar de responder. Probá con un pedido más acotado.";
const REPLY_EMPTY = "No obtuve una respuesta del modelo. Probá reformular el pedido.";

/**
 * Loop de tool-use: el modelo traduce el pedido a llamadas de tools, sim-core calcula
 * y el modelo presenta los resultados. El cliente llega por parámetro.
 */
export async function runChat(client: ChatClient, history: ChatMessage[], options: ChatOptions = {}): Promise<ChatResult> {
  const messages: Anthropic.MessageParam[] = history.map((m) => ({ role: m.role, content: m.content }));
  const toolCalls: ToolCallRecord[] = [];
  let simInput: Record<string, unknown> | null = null;
  const done = (reply: string): ChatResult => ({ reply, toolCalls, simInput });

  for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
    const response = await client.messages.create({
      model: options.model ?? DEFAULT_MODEL,
      max_tokens: MAX_TOKENS,
      // Tarea simple (traducir a parámetros y presentar): esfuerzo bajo.
      output_config: { effort: "low" },
      // El breakpoint en system cachea el prefijo tools + system.
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      tools: TOOL_DEFS,
      messages,
    });

    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    options.onIteration?.({
      iteration,
      stopReason: response.stop_reason,
      toolNames: toolUses.map((t) => t.name),
      usage: response.usage,
    });

    // Revisar stop_reason antes de usar el contenido: un rechazo o un corte por
    // max_tokens pueden dejar un tool_use incompleto que no hay que ejecutar.
    if (response.stop_reason === "refusal") return done(REPLY_REFUSAL);
    if (response.stop_reason === "max_tokens" || response.stop_reason === "model_context_window_exceeded") {
      const partial = textOf(response);
      return done(partial ? `${partial}\n\n${REPLY_TRUNCATED}` : REPLY_TRUNCATED);
    }
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) return done(textOf(response) || REPLY_EMPTY);

    // Se reenvía el contenido completo del asistente (incluye bloques de thinking, sin tocar).
    messages.push({ role: "assistant", content: response.content });

    // Todos los tool_result del mensaje van juntos en un único mensaje user.
    const results: Anthropic.ToolResultBlockParam[] = toolUses.map((block) => {
      const record = executeTool(block.name, block.input);
      toolCalls.push(record);
      if (!record.isError && block.name === "simulate_flight") simInput = block.input as Record<string, unknown>;
      return {
        type: "tool_result",
        tool_use_id: block.id,
        content: record.isError ? (record.output as { error: string }).error : JSON.stringify(record.output),
        ...(record.isError ? { is_error: true } : {}),
      };
    });
    messages.push({ role: "user", content: results });
  }

  return done(REPLY_ITERATION_LIMIT);
}
