import { G0, GAMMA_AIR, P0, R_AIR, R_ISA, T0 } from "./constants";

/**
 * Atmósfera estándar internacional (ISA), 0–84,852 km geopotenciales.
 * Por encima se extrapola densidad con una exponencial (APROXIMACIÓN, sin respaldo de tabla).
 */
const LAYERS = [
  // [altura base geopotencial (m), gradiente (K/m)]
  [0, -0.0065],
  [11_000, 0],
  [20_000, 0.001],
  [32_000, 0.0028],
  [47_000, 0],
  [51_000, -0.0028],
  [71_000, -0.002],
] as const;
const H_TOP = 84_852; // m geopotencial
const SCALE_HEIGHT_ABOVE_TOP = 6_500; // m, aproximación para > 84,852 km

export interface AtmosphereState {
  temperatureK: number;
  pressurePa: number;
  densityKgM3: number;
  speedOfSoundMs: number;
}

/** Altura geométrica → geopotencial. */
export const geopotentialFromGeometric = (h: number) => (R_ISA * h) / (R_ISA + h);

function baseStates() {
  // Temperatura y presión en la base de cada capa.
  const out: { H: number; L: number; T: number; P: number }[] = [];
  let T = T0;
  let P = P0;
  for (let i = 0; i < LAYERS.length; i++) {
    const [H, L] = LAYERS[i]!;
    out.push({ H, L, T, P });
    const Hnext = i + 1 < LAYERS.length ? LAYERS[i + 1]![0] : H_TOP;
    const dH = Hnext - H;
    if (L === 0) {
      P = P * Math.exp((-G0 * dH) / (R_AIR * T));
    } else {
      const Tn = T + L * dH;
      P = P * Math.pow(Tn / T, -G0 / (R_AIR * L));
      T = Tn;
    }
  }
  return { layers: out, topT: T, topP: P };
}
const BASE = baseStates();

function stateAtGeopotential(H: number): AtmosphereState {
  if (H <= H_TOP) {
    const Hc = Math.max(H, 0);
    let layer = BASE.layers[0]!;
    for (const b of BASE.layers) if (Hc >= b.H) layer = b;
    const dH = Hc - layer.H;
    let T: number;
    let P: number;
    if (layer.L === 0) {
      T = layer.T;
      P = layer.P * Math.exp((-G0 * dH) / (R_AIR * layer.T));
    } else {
      T = layer.T + layer.L * dH;
      P = layer.P * Math.pow(T / layer.T, -G0 / (R_AIR * layer.L));
    }
    return { temperatureK: T, pressurePa: P, densityKgM3: P / (R_AIR * T), speedOfSoundMs: Math.sqrt(GAMMA_AIR * R_AIR * T) };
  }
  const T = BASE.topT;
  const rhoTop = BASE.topP / (R_AIR * T);
  const rho = rhoTop * Math.exp(-(H - H_TOP) / SCALE_HEIGHT_ABOVE_TOP);
  return { temperatureK: T, pressurePa: rho * R_AIR * T, densityKgM3: rho, speedOfSoundMs: Math.sqrt(GAMMA_AIR * R_AIR * T) };
}

/** ISA a una altura geométrica (m sobre el nivel del mar). */
export const isaAtGeometric = (h: number) => stateAtGeopotential(geopotentialFromGeometric(h));

/** ISA a una altura geopotencial (m). Es la que usan las tablas de referencia. */
export const isaAtGeopotential = (H: number) => stateAtGeopotential(H);
