import { CircleAlert, KeyRound, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import AI_Prompt from "@/components/kokonutui/ai-prompt";
import AITextLoading from "@/components/kokonutui/ai-text-loading";
import AIToolCalls, { type ToolCallItem } from "@/components/kokonutui/ai-tool-calls";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChatApiError,
  type ChatMessage,
  isAbortError,
  MAX_MESSAGE_CHARS,
  MAX_MESSAGES,
  sendChat,
  type ToolCall,
} from "@/lib/api";
import { formatClock } from "@/lib/format";
import { type SimParams, toSimInput } from "@/lib/sim-params";
import { cn } from "@/lib/utils";

interface UserTurn {
  id: number;
  role: "user";
  content: string;
  at: Date;
}
interface AssistantTurn {
  id: number;
  role: "assistant";
  content: string;
  at: Date;
  toolCalls: ToolCall[];
  /** Qué pasó con el `simInput` del turno (aplicado al formulario, ignorado, etc.). */
  simNote: string | null;
}
type Turn = UserTurn | AssistantTurn;

interface Failure {
  text: string;
  error: ChatApiError;
}

const EXAMPLE_PROMPTS = [
  "Simulá un cohete de 30 kg secos con 25 kg de propelente, 6000 N de empuje e Isp de 230 s, lanzado a 80°.",
  "¿Cuánto cambia el apogeo del caso actual si no hubiera arrastre aerodinámico?",
  "¿Qué Δv ideal da el caso actual según Tsiolkovsky y por qué la velocidad real al fin de la combustión es menor?",
];

const LOADING_TEXTS = ["Interpretando la consulta…", "Llamando a las tools…", "Calculando con el simulador…"];

/** Historial en el formato del contrato: máx. 20 mensajes de hasta 4000 caracteres, empezando por el usuario. */
function buildPayload(turns: Turn[], params: SimParams): ChatMessage[] {
  const messages: ChatMessage[] = turns.map((t) => ({ role: t.role, content: t.content }));
  // El modelo solo ve mensajes: se le adjunta el estado del formulario para que pueda resolver "el caso actual".
  const last = messages[messages.length - 1];
  if (last?.role === "user") {
    const context = `\n\n[Parámetros actuales del formulario: ${JSON.stringify(toSimInput(params))}]`;
    if (last.content.length + context.length <= MAX_MESSAGE_CHARS) last.content += context;
  }
  let recent = messages.slice(-MAX_MESSAGES);
  if (recent[0]?.role === "assistant") recent = recent.slice(1);
  return recent.map((m) => ({ ...m, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
}

const compactJson = (value: unknown) => {
  const text = JSON.stringify(value) ?? "";
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
};
const prettyJson = (value: unknown) => JSON.stringify(value, null, 2) ?? String(value);

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  return (
    <div>
      <p className="mb-1 text-[11px] text-muted-foreground uppercase tracking-wide">{label}</p>
      <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 font-mono text-[11px] leading-relaxed">
        {prettyJson(value)}
      </pre>
    </div>
  );
}

function toToolCallItems(turnId: number, toolCalls: ToolCall[]): ToolCallItem[] {
  return toolCalls.map((call, i) => ({
    id: `${turnId}-${i}`,
    tool: call.name,
    running: call.name,
    detail: compactJson(call.input),
    result: "ok",
    error: "error",
    state: call.isError ? "output-error" : "output-available",
    body: (
      <div className="grid min-w-0 grid-cols-1 gap-2 [&>*]:min-w-0">
        <JsonBlock label="Input" value={call.input} />
        <JsonBlock label={call.isError ? "Error" : "Output"} value={call.output} />
      </div>
    ),
  }));
}

function AssistantMessage({ turn }: { turn: AssistantTurn }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 [&>*]:min-w-0">
      {turn.toolCalls.length > 0 && (
        <AIToolCalls calls={toToolCallItems(turn.id, turn.toolCalls)} className="max-w-none gap-0" />
      )}
      <div className="copilot-markdown text-sm leading-relaxed">
        <Markdown remarkPlugins={[remarkGfm]}>{turn.content}</Markdown>
      </div>
      {turn.simNote && <p className="text-muted-foreground text-xs">{turn.simNote}</p>}
      <time className="text-[11px] text-muted-foreground" dateTime={turn.at.toISOString()}>
        {formatClock(turn.at)}
      </time>
    </div>
  );
}

interface CopilotPanelProps {
  params: SimParams;
  /** Aplica el `simInput` del turno al formulario; devuelve una nota para mostrar en el chat. */
  onSimInput: (raw: unknown) => string;
  className?: string;
}

export function CopilotPanel({ params, onSimInput, className }: CopilotPanelProps) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const turnsRef = useRef<Turn[]>([]);
  const nextId = useRef(1);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Mantener a la vista lo último (mensaje nuevo, carga o error).
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, pending, failure]);

  const commit = (next: Turn[]) => {
    turnsRef.current = next;
    setTurns(next);
  };

  const send = async (rawText: string, externalSignal?: AbortSignal) => {
    const text = rawText.trim();
    if (!text || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    externalSignal?.addEventListener("abort", () => controller.abort(), { once: true });

    const previous = turnsRef.current;
    const history: Turn[] = [...previous, { id: nextId.current++, role: "user", content: text, at: new Date() }];
    commit(history);
    setFailure(null);
    setPending(true);
    try {
      const res = await sendChat(buildPayload(history, params), controller.signal);
      const simNote = res.simInput == null ? null : onSimInput(res.simInput);
      commit([
        ...history,
        { id: nextId.current++, role: "assistant", content: res.reply, at: new Date(), toolCalls: res.toolCalls, simNote },
      ]);
    } catch (err) {
      // El turno sin respuesta se saca del historial para no mandar dos mensajes de usuario seguidos.
      commit(previous);
      if (!isAbortError(err)) {
        setFailure({
          text,
          error: err instanceof ChatApiError ? err : new ChatApiError("unknown", "El copiloto devolvió un error inesperado."),
        });
      }
    } finally {
      abortRef.current = null;
      setPending(false);
    }
  };

  const isEmpty = turns.length === 0 && !pending && !failure;
  const notConfigured = failure?.error.kind === "not-configured";

  return (
    <Card className={cn("gap-0 py-0", className)} id="copiloto">
      <CardHeader className="border-b py-4">
        <CardTitle className="flex items-center gap-2">
          <Sparkles aria-hidden="true" className="size-4" />
          Copiloto
        </CardTitle>
        <CardDescription>
          Traduce tu pedido a llamadas de tools. Los números salen del simulador, no del modelo.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col px-0">
        <div aria-live="polite" className="min-h-40 flex-1 space-y-4 overflow-y-auto px-4 py-4" ref={scrollRef}>
          {isEmpty && (
            <div className="grid min-w-0 grid-cols-1 gap-2 [&>*]:min-w-0">
              <p className="text-muted-foreground text-sm">Probá con un ejemplo o escribí tu consulta:</p>
              {EXAMPLE_PROMPTS.map((prompt) => (
                <Button
                  className="h-auto justify-start whitespace-normal py-2 text-left font-normal"
                  key={prompt}
                  onClick={() => send(prompt)}
                  variant="outline"
                >
                  {prompt}
                </Button>
              ))}
            </div>
          )}

          {turns.map((turn) =>
            turn.role === "user" ? (
              <div className="flex flex-col items-end gap-1" key={turn.id}>
                <p className="max-w-[85%] whitespace-pre-wrap text-pretty rounded-2xl rounded-br-md bg-muted px-3.5 py-2 text-sm leading-snug">
                  {turn.content}
                </p>
                <time className="text-[11px] text-muted-foreground" dateTime={turn.at.toISOString()}>
                  {formatClock(turn.at)}
                </time>
              </div>
            ) : (
              <AssistantMessage key={turn.id} turn={turn} />
            ),
          )}

          {pending && (
            <div className="flex items-center justify-between gap-3">
              <AITextLoading
                className="justify-start text-left text-sm"
                interval={2200}
                label="El copiloto está respondiendo"
                showElapsed
                texts={LOADING_TEXTS}
              />
              <Button onClick={() => abortRef.current?.abort()} size="sm" variant="ghost">
                Cancelar
              </Button>
            </div>
          )}

          {failure && (
            <Alert variant={notConfigured ? "default" : "destructive"}>
              {notConfigured ? <KeyRound aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
              <AlertTitle>{notConfigured ? "El copiloto no está configurado" : "No se pudo obtener una respuesta"}</AlertTitle>
              <AlertDescription>
                <p>
                  {failure.error.message}
                  {notConfigured || failure.error.kind === "network"
                    ? " El formulario y los gráficos funcionan igual, sin copiloto."
                    : ""}
                </p>
                <p className="mt-1 italic">«{failure.text}»</p>
                <Button className="mt-2" onClick={() => send(failure.text)} size="sm" variant="outline">
                  <RotateCcw aria-hidden="true" />
                  Reintentar
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>

        <div className="border-t px-3">
          <AI_Prompt
            allowAttachments={false}
            className="max-w-none py-3"
            commands={[]}
            disabled={pending}
            headerText=""
            maxLength={MAX_MESSAGE_CHARS - 400}
            models={[]}
            onSubmit={(value, _model, { signal }) => send(value, signal)}
            placeholder="Describí el cohete o preguntá sobre el vuelo…"
          />
        </div>
      </CardContent>
    </Card>
  );
}
