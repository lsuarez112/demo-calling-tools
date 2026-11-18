/**
 * Curva genérica Cd(Mach) para un cuerpo esbelto (ilustrativa, no de un vehículo real):
 * baja en subsónico, joroba transónica, baja de nuevo en supersónico.
 */
const CD_TABLE: readonly (readonly [number, number])[] = [
  [0, 0.3],
  [0.6, 0.3],
  [0.9, 0.38],
  [1.1, 0.62],
  [1.3, 0.6],
  [2, 0.48],
  [3, 0.38],
  [5, 0.3],
];

export function cdFromMach(mach: number): number {
  const first = CD_TABLE[0]!;
  const last = CD_TABLE[CD_TABLE.length - 1]!;
  if (mach <= first[0]) return first[1];
  if (mach >= last[0]) return last[1];
  for (let i = 1; i < CD_TABLE.length; i++) {
    const [m1, c1] = CD_TABLE[i]!;
    const [m0, c0] = CD_TABLE[i - 1]!;
    if (mach <= m1) return c0 + ((c1 - c0) * (mach - m0)) / (m1 - m0);
  }
  return last[1];
}
