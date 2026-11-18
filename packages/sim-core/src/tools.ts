import { z } from "zod";
import { isaAtGeopotential, isaAtGeometric } from "./atmosphere";
import { G0 } from "./constants";
import { SimInputSchema, simulateFlight } from "./sim";

/**
 * Herramientas que expone el copiloto al LLM: una por fórmula/cálculo, con esquema Zod.
 * El LLM solo traduce especificaciones a parámetros; los números salen de acá.
 */

export const tsiolkovskyInput = z.object({
  ispS: z.number().positive().describe("Impulso específico, s"),
  initialMassKg: z.number().positive().describe("Masa inicial (con propelente), kg"),
  finalMassKg: z.number().positive().describe("Masa final (seca), kg"),
});
export const tsiolkovskyDeltaV = (i: z.infer<typeof tsiolkovskyInput>) => {
  const v = tsiolkovskyInput.parse(i);
  if (v.finalMassKg >= v.initialMassKg) throw new Error("finalMassKg debe ser menor que initialMassKg");
  return { deltaVMs: v.ispS * G0 * Math.log(v.initialMassKg / v.finalMassKg) };
};

export const isaInput = z.object({ altitudeM: z.number().min(0).max(120_000).describe("Altura geométrica, m") });
export const isaAtmosphere = (i: z.infer<typeof isaInput>) => isaAtGeometric(isaInput.parse(i).altitudeM);

export const terminalVelocityInput = z.object({
  massKg: z.number().positive(),
  diameterM: z.number().positive(),
  cd: z.number().positive(),
  altitudeM: z.number().min(0).max(80_000).default(0),
});
export const terminalVelocity = (i: z.input<typeof terminalVelocityInput>) => {
  const v = terminalVelocityInput.parse(i);
  const rho = isaAtGeometric(v.altitudeM).densityKgM3;
  const area = (Math.PI * v.diameterM ** 2) / 4;
  return { terminalVelocityMs: Math.sqrt((2 * v.massKg * G0) / (rho * area * v.cd)), densityKgM3: rho };
};

/** Versión resumida para el LLM: sin la serie temporal completa (esa va al gráfico). */
export const simulateFlightSummary = (i: z.input<typeof SimInputSchema>) => {
  const r = simulateFlight(i);
  if (!r.ok) return r;
  const { trajectory: _t, ...summary } = r;
  return summary;
};

export const TOOLS = {
  simulate_flight: {
    description:
      "Simula un cohete como masa puntual 2D: ascenso propulsado (empuje constante) y caída balística con arrastre aerodinámico. Devuelve apogeo, Mach máximo, max-q, alcance, tiempo de vuelo y velocidad de impacto.",
    schema: SimInputSchema,
    run: simulateFlightSummary,
  },
  tsiolkovsky_delta_v: {
    description: "Δv ideal de un cohete: Isp·g0·ln(m0/mf).",
    schema: tsiolkovskyInput,
    run: tsiolkovskyDeltaV,
  },
  isa_atmosphere: {
    description: "Temperatura, presión, densidad y velocidad del sonido de la atmósfera estándar a una altura dada.",
    schema: isaInput,
    run: isaAtmosphere,
  },
  terminal_velocity: {
    description: "Velocidad terminal de caída libre: sqrt(2·m·g / (ρ·S·Cd)).",
    schema: terminalVelocityInput,
    run: terminalVelocity,
  },
} as const;

/** Definiciones en el formato de tool-use de Anthropic. */
export const anthropicToolDefs = () =>
  Object.entries(TOOLS).map(([name, t]) => ({
    name,
    description: t.description,
    input_schema: z.toJSONSchema(t.schema, { io: "input" }),
  }));

export { isaAtGeopotential };
