import type { TrajectoryPoint } from "@copiloto/sim-core";

/** Índice del punto de la trayectoria más cercano a un instante (la trayectoria está ordenada por tS). */
export function nearestIndexByTime(trajectory: readonly TrajectoryPoint[], tS: number): number {
  let lo = 0;
  let hi = trajectory.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((trajectory[mid]?.tS ?? 0) <= tS) lo = mid;
    else hi = mid;
  }
  const a = trajectory[lo];
  const b = trajectory[hi];
  if (!a || !b) return lo;
  return Math.abs(a.tS - tS) <= Math.abs(b.tS - tS) ? lo : hi;
}

/**
 * Reduce la cantidad de puntos para dibujar (no recalcula nada: solo elige muestras existentes).
 * Conserva el primer y el último punto y los más cercanos a los instantes pedidos (burnout, apogeo…).
 */
export function sampleTrajectory(
  trajectory: readonly TrajectoryPoint[],
  maxPoints: number,
  keepTimesS: readonly number[] = [],
): TrajectoryPoint[] {
  const n = trajectory.length;
  if (n <= maxPoints) return [...trajectory];
  const step = Math.ceil((n - 1) / (maxPoints - 1));
  const keep = new Set<number>([n - 1]);
  for (let i = 0; i < n; i += step) keep.add(i);
  for (const tS of keepTimesS) keep.add(nearestIndexByTime(trajectory, tS));
  return [...keep]
    .sort((a, b) => a - b)
    .map((i) => trajectory[i])
    .filter((p): p is TrajectoryPoint => p !== undefined);
}
