import type Anthropic from "@anthropic-ai/sdk";
import { simulateFlightSummary, tsiolkovskyDeltaV } from "@copiloto/sim-core";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, MAX_ITERATIONS, runChat, type ChatClient } from "../src/chat";

type Params = Anthropic.MessageCreateParamsNonStreaming;
type FakeResponse = Pick<Anthropic.Message, "content" | "stop_reason">;

/** Cliente falso: devuelve respuestas guionadas y guarda una copia de cada pedido. */
function fakeClient(script: FakeResponse[]) {
  const requests: Params[] = [];
  let i = 0;
  const client: ChatClient = {
    messages: {
      async create(body) {
        requests.push(structuredClone(body));
        const next = script[Math.min(i++, script.length - 1)]!;
        return {
          id: `msg_${i}`,
          type: "message",
          role: "assistant",
          model: body.model,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5 },
          ...next,
        } as Anthropic.Message;
      },
    },
  };
  return { client, requests };
}

const text = (t: string) => ({ type: "text", text: t, citations: null }) as Anthropic.TextBlock;
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input }) as Anthropic.ToolUseBlock;
const toolResults = (req: Params) => {
  const last = req.messages[req.messages.length - 1]!;
  expect(last.role).toBe("user");
  return last.content as Anthropic.ToolResultBlockParam[];
};

const SIM_INPUT = { dryMassKg: 20, propellantMassKg: 30, thrustN: 2500, ispS: 200, diameterM: 0.1, launchAngleDeg: 85 };

describe("runChat", () => {
  it("(a) ejecuta tsiolkovsky_delta_v con sim-core y devuelve la respuesta final", async () => {
    const input = { ispS: 250, initialMassKg: 100, finalMassKg: 40 };
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", content: [toolUse("tu_1", "tsiolkovsky_delta_v", input)] },
      { stop_reason: "end_turn", content: [text("El Δv ideal es de unos 2.246 m/s.")] },
    ]);

    const result = await runChat(client, [{ role: "user", content: "Δv con Isp 250 s, 100 kg a 40 kg" }]);

    const expected = tsiolkovskyDeltaV(input);
    expect(result.reply).toBe("El Δv ideal es de unos 2.246 m/s.");
    expect(result.toolCalls).toEqual([{ name: "tsiolkovsky_delta_v", input, output: expected, isError: false }]);
    expect(result.simInput).toBeNull();

    expect(requests).toHaveLength(2);
    expect(requests[0]!.model).toBe(DEFAULT_MODEL);
    expect(requests[0]!.tools!.map((t) => ("name" in t ? t.name : t.type))).toEqual(["simulate_flight", "tsiolkovsky_delta_v", "isa_atmosphere", "terminal_velocity"]);
    // Segundo pedido: user, assistant (tool_use), user (tool_result).
    expect(requests[1]!.messages).toHaveLength(3);
    expect(requests[1]!.messages[1]).toEqual({ role: "assistant", content: [toolUse("tu_1", "tsiolkovsky_delta_v", input)] });
    const results = toolResults(requests[1]!);
    expect(results).toHaveLength(1);
    expect(results[0]!.tool_use_id).toBe("tu_1");
    expect(results[0]!.is_error).toBeUndefined();
    expect(JSON.parse(results[0]!.content as string)).toEqual(expected);
  });

  it("(b) simulate_flight válido llena simInput y al modelo le vuelve el resumen sin trayectoria", async () => {
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", content: [text("Simulo el vuelo."), toolUse("tu_1", "simulate_flight", SIM_INPUT)] },
      { stop_reason: "end_turn", content: [text("Listo.")] },
    ]);

    const result = await runChat(client, [{ role: "user", content: "Simulá este cohete" }]);

    expect(result.simInput).toEqual(SIM_INPUT);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]!.isError).toBe(false);
    expect(result.toolCalls[0]!.output).toEqual(simulateFlightSummary(SIM_INPUT));
    const sent = JSON.parse(toolResults(requests[1]!)[0]!.content as string);
    expect(sent.ok).toBe(true);
    expect(sent.apogee.yM).toBeGreaterThan(0);
    expect(sent).not.toHaveProperty("trajectory");
  });

  it("(c) input inválido produce tool_result con is_error y el loop sigue", async () => {
    const good = { ispS: 250, initialMassKg: 100, finalMassKg: 40 };
    const { client, requests } = fakeClient([
      {
        stop_reason: "tool_use",
        content: [
          toolUse("tu_1", "tsiolkovsky_delta_v", { ispS: -5, initialMassKg: 100, finalMassKg: 40 }), // .parse() tira
          toolUse("tu_2", "simulate_flight", { ...SIM_INPUT, thrustN: 100 }), // devuelve { ok: false }
          toolUse("tu_3", "no_existe", {}),
        ],
      },
      { stop_reason: "tool_use", content: [toolUse("tu_4", "tsiolkovsky_delta_v", good)] },
      { stop_reason: "end_turn", content: [text("Corregido.")] },
    ]);

    const result = await runChat(client, [{ role: "user", content: "Probá con Isp negativo" }]);

    expect(result.reply).toBe("Corregido.");
    expect(result.toolCalls.map((c) => c.isError)).toEqual([true, true, true, false]);
    expect(result.toolCalls[3]!.output).toEqual(tsiolkovskyDeltaV(good));
    expect(result.simInput).toBeNull();

    // Los tres resultados van en un único mensaje user, en orden y marcados como error.
    const results = toolResults(requests[1]!);
    expect(results.map((r) => r.tool_use_id)).toEqual(["tu_1", "tu_2", "tu_3"]);
    expect(results.every((r) => r.is_error === true)).toBe(true);
    expect(results[0]!.content).toContain("ispS");
    expect(results[1]!.content).toContain("Empuje insuficiente");
    expect(requests).toHaveLength(3);
  });

  it("corta a las MAX_ITERATIONS llamadas si el modelo no deja de pedir tools", async () => {
    const { client, requests } = fakeClient([
      { stop_reason: "tool_use", content: [toolUse("tu_x", "isa_atmosphere", { altitudeM: 1000 })] },
    ]);
    const result = await runChat(client, [{ role: "user", content: "ISA a 1000 m" }]);
    expect(requests).toHaveLength(MAX_ITERATIONS);
    expect(result.toolCalls).toHaveLength(MAX_ITERATIONS);
    expect(result.reply).toMatch(/límite de pasos/);
  });

  it("no ejecuta tools si el modelo rechaza o se corta por max_tokens", async () => {
    for (const stop_reason of ["refusal", "max_tokens"] as const) {
      const { client, requests } = fakeClient([{ stop_reason, content: [toolUse("tu_1", "simulate_flight", SIM_INPUT)] }]);
      const result = await runChat(client, [{ role: "user", content: "hola" }]);
      expect(requests).toHaveLength(1);
      expect(result.toolCalls).toEqual([]);
      expect(result.simInput).toBeNull();
      expect(result.reply.length).toBeGreaterThan(0);
    }
  });
});
