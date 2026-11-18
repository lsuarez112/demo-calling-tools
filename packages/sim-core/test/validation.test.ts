import { describe, expect, it } from "vitest";
import { G0, R_EARTH, R_ISA, isaAtGeopotential, simulateFlight, tsiolkovskyDeltaV, terminalVelocity } from "../src";
import type { SimResult } from "../src";

const ok = (r: ReturnType<typeof simulateFlight>): SimResult => {
  if (!r.ok) throw new Error(r.error);
  return r;
};
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

/** Los 5 casos de resultado conocido (+ chequeos extra) que respaldan lo que dice el copiloto. */
describe("Caso 1 — Tsiolkovsky y burnout vertical en vacío (solución analítica)", () => {
  const dry = 20;
  const prop = 30;
  const thrust = 2500;
  const isp = 200;
  const r = ok(
    simulateFlight({
      dryMassKg: dry, propellantMassKg: prop, thrustN: thrust, ispS: isp, diameterM: 0.1,
      launchAngleDeg: 90, drag: false, gravityModel: "constant", alignThrustWithVelocity: false,
    }),
  );
  const ve = isp * G0;
  const m0 = dry + prop;
  const mdot = thrust / ve;
  const tb = prop / mdot;

  it("la función Δv coincide con Isp·g0·ln(m0/mf)", () => {
    expect(tsiolkovskyDeltaV({ ispS: isp, initialMassKg: m0, finalMassKg: dry }).deltaVMs).toBeCloseTo(ve * Math.log(m0 / dry), 9);
  });
  it("velocidad de burnout = Δv − g·tb", () => {
    expect(rel(r.burnout!.speedMs, ve * Math.log(m0 / dry) - G0 * tb)).toBeLessThan(1e-6);
  });
  it("altura de burnout = ve·[tb − (mf/ṁ)·ln(m0/mf)] − ½·g·tb²", () => {
    const h = ve * (tb - (dry / mdot) * Math.log(m0 / dry)) - 0.5 * G0 * tb * tb;
    expect(rel(r.burnout!.yM, h)).toBeLessThan(1e-6);
  });
});

describe("Caso 2 — proyectil en vacío, g constante", () => {
  const v0 = 300;
  const ang = 40;
  const th = (ang * Math.PI) / 180;
  const r = ok(
    simulateFlight({ dryMassKg: 5, diameterM: 0.1, launchAngleDeg: ang, initialSpeedMs: v0, drag: false, gravityModel: "constant" }),
  );
  it("alcance = v²·sin2θ/g", () => expect(rel(r.rangeM, (v0 * v0 * Math.sin(2 * th)) / G0)).toBeLessThan(1e-5));
  it("apogeo = v²·sin²θ/(2g)", () => expect(rel(r.apogee.yM, (v0 * Math.sin(th)) ** 2 / (2 * G0))).toBeLessThan(1e-4));
  it("tiempo de vuelo = 2·v·sinθ/g", () => expect(rel(r.flightTimeS, (2 * v0 * Math.sin(th)) / G0)).toBeLessThan(1e-5));
});

describe("Caso 3 — velocidad terminal (densidad constante)", () => {
  it("la velocidad de impacto converge a sqrt(2mg/(ρSCd))", () => {
    const m = 10, d = 0.1, cd = 1, rho = 1.225;
    const vt = Math.sqrt((2 * m * G0) / (rho * ((Math.PI * d * d) / 4) * cd));
    const r = ok(
      simulateFlight({
        dryMassKg: m, diameterM: d, launchAngleDeg: 90, initialAltitudeM: 30_000, drag: true, cd,
        gravityModel: "constant", densityOverrideKgM3: rho,
      }),
    );
    expect(rel(r.impactSpeedMs, vt)).toBeLessThan(0.01);
  });
  it("la tool terminal_velocity usa la densidad ISA", () => {
    const r = terminalVelocity({ massKg: 10, diameterM: 0.1, cd: 1, altitudeM: 0 });
    expect(rel(r.densityKgM3, 1.225)).toBeLessThan(1e-3);
  });
});

describe("Caso 4 — atmósfera estándar contra tabla ISA", () => {
  const cases: [number, number, number][] = [
    // [H geopotencial m, ρ kg/m³, T K]
    [0, 1.225, 288.15],
    [11_000, 0.36391, 216.65],
    [20_000, 0.08803, 216.65],
    [32_000, 0.013225, 228.65],
    [47_000, 0.001425, 270.65],
  ];
  it.each(cases)("H=%d m → ρ≈%f, T≈%f", (H, rho, T) => {
    const a = isaAtGeopotential(H);
    expect(rel(a.densityKgM3, rho)).toBeLessThan(0.003);
    expect(a.temperatureK).toBeCloseTo(T, 1);
  });
  it("velocidad del sonido a nivel del mar ≈ 340,29 m/s", () => {
    expect(isaAtGeopotential(0).speedOfSoundMs).toBeCloseTo(340.29, 1);
  });
});

describe("Caso 5 — conservación de energía en vuelo balístico en vacío (g variable)", () => {
  it("E = ½v² − μ/(R+h) se conserva (deriva relativa < 1e-6)", () => {
    const mu = G0 * R_EARTH * R_EARTH;
    const E = (y: number, vx: number, vy: number) => 0.5 * (vx * vx + vy * vy) - mu / (R_EARTH + y);
    const r = ok(simulateFlight({ dryMassKg: 5, diameterM: 0.1, launchAngleDeg: 60, initialSpeedMs: 2000, drag: false }));
    const t0 = r.trajectory[0]!;
    const E0 = E(t0.yM, t0.vxMs, t0.vyMs);
    let worst = 0;
    for (const p of r.trajectory) worst = Math.max(worst, Math.abs((E(p.yM, p.vxMs, p.vyMs) - E0) / E0));
    expect(worst).toBeLessThan(1e-6);
  });
});

describe("Chequeos extra", () => {
  it("con arrastre la energía mecánica nunca aumenta en vuelo balístico", () => {
    const mu = G0 * R_EARTH * R_EARTH;
    const r = ok(simulateFlight({ dryMassKg: 8, diameterM: 0.12, launchAngleDeg: 55, initialSpeedMs: 600, drag: true }));
    let prev = Infinity;
    for (const p of r.trajectory) {
      const e = 0.5 * p.speedMs ** 2 - mu / (R_EARTH + p.yM);
      expect(e).toBeLessThanOrEqual(prev + 1e-6);
      prev = e;
    }
  });
  it("el arrastre reduce el apogeo respecto del vacío", () => {
    const base = { dryMassKg: 8, diameterM: 0.12, launchAngleDeg: 80, initialSpeedMs: 500 };
    expect(ok(simulateFlight({ ...base, drag: true })).apogee.yM).toBeLessThan(ok(simulateFlight({ ...base, drag: false })).apogee.yM);
  });
  it("rechaza empuje insuficiente para despegar", () => {
    const r = simulateFlight({ dryMassKg: 50, propellantMassKg: 20, thrustN: 500, ispS: 200, diameterM: 0.1, launchAngleDeg: 85 });
    expect(r.ok).toBe(false);
  });
  it("vuelo propulsado típico: Mach máximo, max-q y burnout coherentes", () => {
    const r = ok(
      simulateFlight({ dryMassKg: 20, propellantMassKg: 15, thrustN: 4000, ispS: 220, diameterM: 0.12, launchAngleDeg: 85 }),
    );
    expect(r.burnout!.tS).toBeCloseTo(r.burnTimeS, 6);
    expect(r.maxQ.tS).toBeLessThanOrEqual(r.flightTimeS);
    expect(r.apogee.yM).toBeGreaterThan(r.burnout!.yM);
    expect(R_ISA).toBeGreaterThan(0);
  });
});
