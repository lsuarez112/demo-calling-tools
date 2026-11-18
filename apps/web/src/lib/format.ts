/** Formateo para la UI (es-AR). Solo presentación: los valores vienen de sim-core en SI. */
const LOCALE = "es-AR";

const formatters = new Map<string, Intl.NumberFormat>();
function numberFormat(minFractionDigits: number, maxFractionDigits: number) {
  const key = `${minFractionDigits}:${maxFractionDigits}`;
  let nf = formatters.get(key);
  if (!nf) {
    nf = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: minFractionDigits,
      maximumFractionDigits: maxFractionDigits,
    });
    formatters.set(key, nf);
  }
  return nf;
}

export function formatNumber(value: number, maxFractionDigits = 2, minFractionDigits = 0) {
  return numberFormat(minFractionDigits, maxFractionDigits).format(value);
}

export interface Quantity {
  value: string;
  unit: string;
}
export const quantityText = (q: Quantity) => `${q.value} ${q.unit}`;

const M_PER_KM = 1000;
const PA_PER_KPA = 1000;

/** Unidad de distancia para un eje o una cifra según la magnitud de referencia. */
export function distanceUnitFor(referenceM: number): { unit: "m" | "km"; perUnitM: number } {
  return Math.abs(referenceM) >= 2 * M_PER_KM ? { unit: "km", perUnitM: M_PER_KM } : { unit: "m", perUnitM: 1 };
}

export function distanceQuantity(valueM: number, referenceM = valueM): Quantity {
  const { unit, perUnitM } = distanceUnitFor(referenceM);
  return unit === "km"
    ? { value: formatNumber(valueM / perUnitM, 2), unit }
    : { value: formatNumber(valueM, Math.abs(valueM) < 100 ? 1 : 0), unit };
}

export function pressureQuantity(valuePa: number): Quantity {
  return { value: formatNumber(valuePa / PA_PER_KPA, 2), unit: "kPa" };
}

export function timeQuantity(valueS: number): Quantity {
  return { value: formatNumber(valueS, valueS < 100 ? 1 : 0), unit: "s" };
}

export function speedQuantity(valueMs: number): Quantity {
  return { value: formatNumber(valueMs, valueMs < 100 ? 1 : 0), unit: "m/s" };
}

export function machText(mach: number) {
  return formatNumber(mach, 2, 2);
}

const clockFormat = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false });
export const formatClock = (date: Date) => clockFormat.format(date);
