import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { buildApp, MAX_MESSAGE_CHARS, MAX_MESSAGES } from "../src/app";
import type { ChatClient } from "../src/chat";

const clientReturning = (fn: () => Promise<Anthropic.Message>): ChatClient => ({ messages: { create: fn } });
const finalMessage = (text: string) =>
  ({
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "fake",
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "text", text, citations: null }],
  }) as Anthropic.Message;
const neverCalled = clientReturning(async () => {
  throw new Error("no debería llamarse");
});
const user = (content: string) => ({ role: "user" as const, content });

describe("GET /health", () => {
  it("responde 200 { ok: true } aunque falte la clave", async () => {
    const app = await buildApp({ client: null });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe("POST /api/chat", () => {
  it("valida el body con 400 { error }", async () => {
    const app = await buildApp({ client: neverCalled });
    const invalidBodies: unknown[] = [
      {},
      { messages: [] },
      { messages: [{ role: "system", content: "hola" }] },
      { messages: [user("")] },
      { messages: [user("x".repeat(MAX_MESSAGE_CHARS + 1))] },
      { messages: Array.from({ length: MAX_MESSAGES + 1 }, () => user("hola")) },
      { messages: [user("hola"), { role: "assistant", content: "prefill" }] },
    ];
    for (const payload of invalidBodies) {
      const res = await app.inject({ method: "POST", url: "/api/chat", payload: payload as object });
      expect(res.statusCode).toBe(400);
      expect(typeof res.json().error).toBe("string");
    }
    // JSON mal formado: también { error }.
    const res = await app.inject({ method: "POST", url: "/api/chat", headers: { "content-type": "application/json" }, payload: "{no json" });
    expect(res.statusCode).toBe(400);
    expect(typeof res.json().error).toBe("string");
  });

  it("responde 503 si falta ANTHROPIC_API_KEY", async () => {
    const app = await buildApp({ client: null });
    const res = await app.inject({ method: "POST", url: "/api/chat", payload: { messages: [user("hola")] } });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toMatch(/ANTHROPIC_API_KEY/);
  });

  it("responde 200 con reply, toolCalls y simInput", async () => {
    const app = await buildApp({ client: clientReturning(async () => finalMessage("Hola, ¿qué cohete simulamos?")) });
    const res = await app.inject({ method: "POST", url: "/api/chat", payload: { messages: [user("hola")] } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ reply: "Hola, ¿qué cohete simulamos?", toolCalls: [], simInput: null });
  });

  it("mapea errores de la API de Anthropic a 429 / 502", async () => {
    const cases: [unknown, number][] = [
      [new Anthropic.RateLimitError(429, undefined, "rate limited", new Headers()), 429],
      [new Anthropic.InternalServerError(500, undefined, "boom", new Headers()), 502],
      [new Anthropic.AuthenticationError(401, undefined, "bad key", new Headers()), 502],
      [new Anthropic.APIConnectionError({ message: "sin red" }), 502],
    ];
    for (const [err, status] of cases) {
      const app = await buildApp({
        client: clientReturning(async () => {
          throw err;
        }),
      });
      const res = await app.inject({ method: "POST", url: "/api/chat", payload: { messages: [user("hola")] } });
      expect(res.statusCode).toBe(status);
      expect(typeof res.json().error).toBe("string");
    }
  });

  it("rutas desconocidas devuelven 404 { error } sin front estático", async () => {
    const app = await buildApp({ client: null, staticDir: "/no/existe" });
    const res = await app.inject({ method: "GET", url: "/api/nada" });
    expect(res.statusCode).toBe(404);
    expect(typeof res.json().error).toBe("string");
  });
});
