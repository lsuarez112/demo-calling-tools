import { z } from "zod";
import { cdFromMach } from "./aero";
import { isaAtGeometric } from "./atmosphere";
import { G0, R_EARTH } from "./constants";

/**
 * Cohete como masa puntual en 2D (x = alcance, y = altura), integrado con RK4.
 * Fase 1: empuje constante hasta agotar el propelente. Fase 2: vuelo balístico hasta el suelo.
 * No modela: viento, rotación terrestre, ángulo de ataque, momento de cabeceo ni guiado.
 */
export const SimInputSchema = z
  .object({
    dryMassKg: z.number().positive().describe("Masa seca (sin propelente), kg"),
    propellantMassKg: z.number().min(0).default(0).describe("Masa de propelente, kg (0 = vuelo sin motor)"),
    thrustN: z.number().min(0).default(0).describe("Empuje constante, N"),
    ispS: z.number().min(0).default(0).describe("Impulso específico, s"),
    diameterM: z.number().positive().describe("Diámetro de la sección de referencia, m"),
    launchAngleDeg: z.number().min(0).max(90).describe("Elevación inicial sobre la horizontal, grados"),
    initialSpeedMs: z.number().min(0).default(0).describe("Velocidad inicial, m/s"),
    initialAltitudeM: z.number().min(0).default(0).describe("Altura inicial, m"),
    drag: z.boolean().default(true).describe("Incluir arrastre aerodinámico"),
    cd: z.number().positive().optional().describe("Cd constante; si se omite se usa la curva Cd(Mach)"),
    gravityModel: z.enum(["inverse-square", "constant"]).default("inverse-square"),
    densityOverrideKgM3: z.number().positive().optional().describe("Densidad fija (solo validación)"),
    alignThrustWithVelocity: z.boolean().default(true).describe("Tras salir del riel, el empuje sigue al vector velocidad"),
    dtS: z.number().positive().max(0.1).default(0.01),
    sampleEveryS: z.number().positive().default(0.1),
    maxTimeS: z.number().positive().default(7200),
  })
  .superRefine((v, ctx) => {
    if (v.propellantMassKg > 0 && (v.thrustN <= 0 || v.ispS <= 0)) {
      ctx.addIssue({ code: "custom", message: "Con propelente hace falta empuje e Isp mayores a 0", path: ["thrustN"] });
    }
  });
export type SimInput = z.input<typeof SimInputSchema>;

export interface TrajectoryPoint {
  tS: number;
  xM: number;
  yM: number;
  vxMs: number;
  vyMs: number;
  speedMs: number;
  massKg: number;
  mach: number;
  dynamicPressurePa: number;
  /** (empuje − arrastre) / (m·g0): carga de aceleración propulsiva, en g */
  loadG: number;
  flightPathAngleDeg: number;
  phase: "boost" | "coast";
}

export interface SimResult {
  ok: true;
  trajectory: TrajectoryPoint[];
  burnTimeS: number;
  burnout: { tS: number; xM: number; yM: number; speedMs: number } | null;
  apogee: { tS: number; xM: number; yM: number };
  maxMach: { value: number; tS: number };
  maxQ: { pa: number; tS: number; altitudeM: number };
  rangeM: number;
  flightTimeS: number;
  impactSpeedMs: number;
  maxLoadG: number;
}
export interface SimError {
  ok: false;
  error: string;
}

const gravity = (y: number, model: "inverse-square" | "constant") =>
  model === "constant" ? G0 : G0 * Math.pow(R_EARTH / (R_EARTH + Math.max(y, 0)), 2);

export function simulateFlight(raw: SimInput): SimResult | SimError {
  const parsed = SimInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const p = parsed.data;

  const area = (Math.PI * p.diameterM ** 2) / 4;
  const m0 = p.dryMassKg + p.propellantMassKg;
  const mdot = p.propellantMassKg > 0 ? p.thrustN / (p.ispS * G0) : 0;
  const burnTimeS = p.propellantMassKg > 0 ? p.propellantMassKg / mdot : 0;
  const theta = (p.launchAngleDeg * Math.PI) / 180;
  const V_MIN_ALIGN = 20; // m/s: antes de esto se considera "en el riel"

  if (p.propellantMassKg > 0 && p.thrustN / (m0 * gravity(p.initialAltitudeM, p.gravityModel)) <= 1 && p.initialSpeedMs === 0 && p.initialAltitudeM === 0) {
    return { ok: false, error: `Empuje insuficiente: relación empuje/peso = ${(p.thrustN / (m0 * G0)).toFixed(2)} (necesita > 1 para despegar)` };
  }

  type S = [number, number, number, number, number]; // x, y, vx, vy, m

  const env = (s: S) => {
    const speed = Math.hypot(s[2], s[3]);
    const atm = isaAtGeometric(s[1]);
    const rho = p.drag ? (p.densityOverrideKgM3 ?? atm.densityKgM3) : 0;
    const mach = speed / atm.speedOfSoundMs;
    const cd = p.cd ?? cdFromMach(mach);
    const q = 0.5 * rho * speed * speed;
    return { speed, atm, rho, mach, cd, q };
  };

  // `boosting` se fija al inicio de cada paso (los pasos se recortan para terminar justo en el burnout).
  const deriv = (s: S, boosting: boolean): S => {
    const [, y, vx, vy, m] = s;
    const { speed, rho, cd } = env(s);
    const thrust = boosting ? p.thrustN : 0;
    let dx = Math.cos(theta);
    let dy = Math.sin(theta);
    if (p.alignThrustWithVelocity && speed > V_MIN_ALIGN) {
      dx = vx / speed;
      dy = vy / speed;
    }
    const dragAcc = speed > 0 ? (0.5 * rho * speed * cd * area) / m : 0; // a_drag = k·v
    const ax = (thrust * dx) / m - dragAcc * vx;
    const ay = (thrust * dy) / m - dragAcc * vy - gravity(y, p.gravityModel);
    return [vx, vy, ax, ay, boosting ? -mdot : 0];
  };

  const add = (s: S, d: S, h: number): S => [s[0] + d[0] * h, s[1] + d[1] * h, s[2] + d[2] * h, s[3] + d[3] * h, s[4] + d[4] * h];

  let t = 0;
  let s: S = [0, p.initialAltitudeM, p.initialSpeedMs * Math.cos(theta), p.initialSpeedMs * Math.sin(theta), m0];

  const trajectory: TrajectoryPoint[] = [];
  const point = (tt: number, st: S): TrajectoryPoint => {
    const e = env(st);
    const boosting = p.propellantMassKg > 0 && tt < burnTimeS - 1e-9;
    const thrust = boosting ? p.thrustN : 0;
    const dragForce = e.q * e.cd * area;
    return {
      tS: tt,
      xM: st[0],
      yM: st[1],
      vxMs: st[2],
      vyMs: st[3],
      speedMs: e.speed,
      massKg: st[4],
      mach: e.mach,
      dynamicPressurePa: e.q,
      loadG: (thrust - dragForce) / (st[4] * G0),
      flightPathAngleDeg: (Math.atan2(st[3], st[2]) * 180) / Math.PI,
      phase: boosting ? "boost" : "coast",
    };
  };

  trajectory.push(point(0, s));
  let nextSample = p.sampleEveryS;
  let apogee = { tS: 0, xM: s[0], yM: s[1] };
  let maxMach = { value: env(s).mach, tS: 0 };
  let maxQ = { pa: env(s).q, tS: 0, altitudeM: s[1] };
  let maxLoadG = trajectory[0]!.loadG;
  let burnout: SimResult["burnout"] = null;
  let impact: { tS: number; xM: number; speedMs: number } | null = null;

  const maxSteps = Math.ceil(p.maxTimeS / p.dtS);
  for (let i = 0; i < maxSteps; i++) {
    const boostingNow = p.propellantMassKg > 0 && t < burnTimeS - 1e-9;
    const h = boostingNow ? Math.min(p.dtS, burnTimeS - t) : p.dtS;
    const k1 = deriv(s, boostingNow);
    const k2 = deriv(add(s, k1, h / 2), boostingNow);
    const k3 = deriv(add(s, k2, h / 2), boostingNow);
    const k4 = deriv(add(s, k3, h), boostingNow);
    const prev = s;
    s = [0, 1, 2, 3, 4].map((j) => prev[j]! + (h / 6) * (k1[j]! + 2 * k2[j]! + 2 * k3[j]! + k4[j]!)) as S;
    const tPrev = t;
    t += h;

    // El motor se agota dentro de este paso: guardar el estado de burnout (aprox. al paso).
    if (!burnout && p.propellantMassKg > 0 && t >= burnTimeS - 1e-9) {
      burnout = { tS: t, xM: s[0], yM: s[1], speedMs: Math.hypot(s[2], s[3]) };
    }

    // Impacto: cruce de y = 0 hacia abajo, con interpolación lineal.
    if (s[1] <= 0 && (prev[1] > 0 || s[3] < 0)) {
      const f = prev[1] === s[1] ? 1 : prev[1] / (prev[1] - s[1]);
      const xi = prev[0] + (s[0] - prev[0]) * f;
      const vx = prev[2] + (s[2] - prev[2]) * f;
      const vy = prev[3] + (s[3] - prev[3]) * f;
      impact = { tS: tPrev + h * f, xM: xi, speedMs: Math.hypot(vx, vy) };
      trajectory.push(point(impact.tS, [xi, 0, vx, vy, s[4]]));
      break;
    }
    // Empuje que no despega (queda en el suelo): corte.
    if (s[1] < 0) s = [s[0], 0, s[2], Math.max(s[3], 0), s[4]];

    if (s[1] > apogee.yM) apogee = { tS: t, xM: s[0], yM: s[1] };
    const e = env(s);
    if (e.mach > maxMach.value) maxMach = { value: e.mach, tS: t };
    if (e.q > maxQ.pa) maxQ = { pa: e.q, tS: t, altitudeM: s[1] };

    if (t + 1e-9 >= nextSample) {
      const pt = point(t, s);
      if (pt.loadG > maxLoadG) maxLoadG = pt.loadG;
      trajectory.push(pt);
      nextSample += p.sampleEveryS;
    }
  }

  if (!impact) return { ok: false, error: `El vuelo no terminó en ${p.maxTimeS} s (no vuelve al suelo)` };
  return {
    ok: true,
    trajectory,
    burnTimeS,
    burnout,
    apogee,
    maxMach,
    maxQ,
    rangeM: impact.xM,
    flightTimeS: impact.tS,
    impactSpeedMs: impact.speedMs,
    maxLoadG,
  };
}
