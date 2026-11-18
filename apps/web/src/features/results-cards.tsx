import type { SimResult } from "@copiloto/sim-core";
import {
  distanceQuantity,
  formatNumber,
  machText,
  pressureQuantity,
  type Quantity,
  quantityText,
  speedQuantity,
  timeQuantity,
} from "@/lib/format";
import { cn } from "@/lib/utils";

interface Stat {
  label: string;
  quantity: Quantity;
  detail: string;
}

function buildStats(r: SimResult): Stat[] {
  return [
    {
      label: "Apogeo",
      quantity: distanceQuantity(r.apogee.yM),
      detail: `a los ${quantityText(timeQuantity(r.apogee.tS))}`,
    },
    {
      label: "Mach máximo",
      quantity: { value: machText(r.maxMach.value), unit: "" },
      detail: `a los ${quantityText(timeQuantity(r.maxMach.tS))}`,
    },
    {
      label: "Presión dinámica máx. (max-q)",
      quantity: pressureQuantity(r.maxQ.pa),
      detail: `a ${quantityText(distanceQuantity(r.maxQ.altitudeM))} de altura`,
    },
    {
      label: "Alcance",
      quantity: distanceQuantity(r.rangeM),
      detail: "distancia horizontal al impacto",
    },
    {
      label: "Tiempo de vuelo",
      quantity: timeQuantity(r.flightTimeS),
      detail: "del despegue al impacto",
    },
    {
      label: "Velocidad de impacto",
      quantity: speedQuantity(r.impactSpeedMs),
      detail: "al volver al suelo",
    },
    {
      label: "Tiempo de combustión",
      quantity: timeQuantity(r.burnTimeS),
      detail: r.burnout ? `fin a ${quantityText(distanceQuantity(r.burnout.yM))} de altura` : "sin motor",
    },
    {
      label: "Carga propulsiva máx.",
      quantity: { value: formatNumber(r.maxLoadG, 1), unit: "g" },
      detail: "(empuje − arrastre) / peso",
    },
  ];
}

export function ResultsCards({ result, className }: { result: SimResult; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-2 sm:grid-cols-4", className)}>
      {buildStats(result).map((stat) => (
        <div className="rounded-xl bg-card px-3 py-2.5 ring-1 ring-foreground/10" key={stat.label}>
          <dt className="truncate text-muted-foreground text-xs" title={stat.label}>
            {stat.label}
          </dt>
          <dd className="mt-1 flex items-baseline gap-1">
            <span className="font-heading font-medium text-xl tabular-nums leading-tight">{stat.quantity.value}</span>
            {stat.quantity.unit ? <span className="text-muted-foreground text-sm">{stat.quantity.unit}</span> : null}
          </dd>
          <dd className="mt-0.5 truncate text-muted-foreground text-xs" title={stat.detail}>
            {stat.detail}
          </dd>
        </div>
      ))}
    </dl>
  );
}
