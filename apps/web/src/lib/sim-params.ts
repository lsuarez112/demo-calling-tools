import { type SimInput, SimInputSchema } from "@copiloto/sim-core";
import { parseAsBoolean, parseAsFloat, useQueryStates } from "nuqs";

/** Caso por defecto: cohete genérico chico. */
export const DEFAULT_PARAMS = {
  dryMassKg: 20,
  propellantMassKg: 15,
  thrustN: 4000,
  ispS: 220,
  diameterM: 0.12,
  launchAngleDeg: 85,
  initialSpeedMs: 0,
  initialAltitudeM: 0,
  drag: true,
} as const;

/** Estado de la simulación en la URL. Las claves coinciden con los campos de SimInput. */
const simParamParsers = {
  dryMassKg: parseAsFloat.withDefault(DEFAULT_PARAMS.dryMassKg),
  propellantMassKg: parseAsFloat.withDefault(DEFAULT_PARAMS.propellantMassKg),
  thrustN: parseAsFloat.withDefault(DEFAULT_PARAMS.thrustN),
  ispS: parseAsFloat.withDefault(DEFAULT_PARAMS.ispS),
  diameterM: parseAsFloat.withDefault(DEFAULT_PARAMS.diameterM),
  launchAngleDeg: parseAsFloat.withDefault(DEFAULT_PARAMS.launchAngleDeg),
  initialSpeedMs: parseAsFloat.withDefault(DEFAULT_PARAMS.initialSpeedMs),
  initialAltitudeM: parseAsFloat.withDefault(DEFAULT_PARAMS.initialAltitudeM),
  drag: parseAsBoolean.withDefault(DEFAULT_PARAMS.drag),
  /** Cd constante opcional; null = curva Cd(Mach) de sim-core. */
  cd: parseAsFloat,
};

export interface SimParams {
  dryMassKg: number;
  propellantMassKg: number;
  thrustN: number;
  ispS: number;
  diameterM: number;
  launchAngleDeg: number;
  initialSpeedMs: number;
  initialAltitudeM: number;
  drag: boolean;
  cd: number | null;
}
export type NumericParamKey = Exclude<keyof SimParams, "drag">;

export function useSimParams() {
  return useQueryStates(simParamParsers, { history: "replace" });
}

export function toSimInput(p: SimParams): SimInput {
  const { cd, ...rest } = p;
  return cd === null ? rest : { ...rest, cd };
}

const decimalComma = (n: unknown) => String(n).replace(".", ",");

/** Errores por campo, según el esquema de sim-core (única fuente de validación). */
export function validateParams(p: SimParams): Partial<Record<keyof SimParams, string>> {
  const parsed = SimInputSchema.safeParse(toSimInput(p));
  if (parsed.success) return {};
  const errors: Partial<Record<keyof SimParams, string>> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0] as keyof SimParams | undefined;
    if (!key || key in errors) continue;
    if (issue.code === "too_small") {
      errors[key] = `Debe ser ${issue.inclusive ? "mayor o igual a" : "mayor a"} ${decimalComma(issue.minimum)}`;
    } else if (issue.code === "too_big") {
      errors[key] = `Debe ser ${issue.inclusive ? "menor o igual a" : "menor a"} ${decimalComma(issue.maximum)}`;
    } else if (issue.code === "invalid_type") {
      errors[key] = "Ingresá un número";
    } else {
      errors[key] = issue.message;
    }
  }
  return errors;
}

/** Campos de SimInput que el formulario no expone (flags de validación y paso numérico). */
const HIDDEN_KEYS = [
  "gravityModel",
  "densityOverrideKgM3",
  "alignThrustWithVelocity",
  "dtS",
  "sampleEveryS",
  "maxTimeS",
] as const;

export type SimInputImport =
  | { ok: true; params: SimParams; ignoredKeys: string[] }
  | { ok: false; error: string };

/** Valida el `simInput` que devuelve la API y lo traduce al estado del formulario. */
export function paramsFromSimInput(raw: unknown): SimInputImport {
  const parsed = SimInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  }
  const d = parsed.data;
  const defaults = SimInputSchema.parse({ dryMassKg: 1, diameterM: 1, launchAngleDeg: 45 });
  const ignoredKeys = HIDDEN_KEYS.filter((k) => d[k] !== defaults[k]);
  return {
    ok: true,
    ignoredKeys,
    params: {
      dryMassKg: d.dryMassKg,
      propellantMassKg: d.propellantMassKg,
      thrustN: d.thrustN,
      ispS: d.ispS,
      diameterM: d.diameterM,
      launchAngleDeg: d.launchAngleDeg,
      initialSpeedMs: d.initialSpeedMs,
      initialAltitudeM: d.initialAltitudeM,
      drag: d.drag,
      cd: d.cd ?? null,
    },
  };
}
