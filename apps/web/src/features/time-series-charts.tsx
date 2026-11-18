import type { SimResult, TrajectoryPoint } from "@copiloto/sim-core";
import { curveLinear } from "d3-shape";
import { Flame, Mountain } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { Grid } from "@/components/charts/grid";
import { Line, LineChart } from "@/components/charts/line-chart";
import { type ChartMarker, ChartMarkers } from "@/components/charts/markers";
import { ChartTooltip, TooltipContent } from "@/components/charts/tooltip";
import { XAxis } from "@/components/charts/x-axis";
import { YAxis } from "@/components/charts/y-axis";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  distanceQuantity,
  distanceUnitFor,
  formatNumber,
  machText,
  pressureQuantity,
  quantityText,
  speedQuantity,
  timeQuantity,
} from "@/lib/format";
import { nearestIndexByTime, sampleTrajectory } from "@/lib/trajectory-sampling";
import { PHASE_COLOR, PHASE_LABEL, PhaseLegend } from "./phase";

/** Menos que el umbral de decimación interno de Bklit, para que filas y etiquetas queden alineadas. */
const MAX_POINTS = 200;

/**
 * Los charts de Bklit son de series temporales: su eje X es de fechas y los marcadores se agrupan
 * por día calendario. El tiempo de vuelo se lleva a ese eje con 0,1 s = 1 día (el muestreo de
 * sim-core), así cada muestra cae en un día distinto y la posición sigue siendo proporcional a tS.
 * Es solo un cambio de eje para dibujar; las etiquetas muestran siempre los segundos reales.
 */
const DAYS_PER_SECOND = 10;
const MS_PER_DAY = 86_400_000;
function flightTimeToAxisDate(tS: number): Date {
  const days = tS * DAYS_PER_SECOND;
  const wholeDays = Math.round(days);
  // El resto (solo el punto de impacto cae fuera de la grilla de muestreo) se comprime un 10 %
  // para no cruzar la medianoche y quedar en el día de la muestra más cercana.
  return new Date(2001, 0, 1 + wholeDays, 12, 0, 0, Math.round((days - wholeDays) * MS_PER_DAY * 0.9));
}

type SeriesKey = "yM" | "speedMs" | "mach" | "dynamicPressurePa";

interface SeriesSpec {
  key: SeriesKey;
  tab: string;
  title: (r: SimResult) => string;
  axis: (value: number, r: SimResult) => string;
  tooltip: (value: number) => string;
}

const SERIES: SeriesSpec[] = [
  {
    key: "yM",
    tab: "Altura",
    title: (r) => `Altura (${distanceUnitFor(r.apogee.yM).unit}) en función del tiempo`,
    axis: (v, r) => formatNumber(v / distanceUnitFor(r.apogee.yM).perUnitM, 2),
    tooltip: (v) => quantityText(distanceQuantity(v)),
  },
  {
    key: "speedMs",
    tab: "Velocidad",
    title: () => "Velocidad (m/s) en función del tiempo",
    axis: (v) => formatNumber(v, 0),
    tooltip: (v) => quantityText(speedQuantity(v)),
  },
  {
    key: "mach",
    tab: "Mach",
    title: () => "Número de Mach en función del tiempo",
    axis: (v) => formatNumber(v, 2),
    tooltip: (v) => machText(v),
  },
  {
    key: "dynamicPressurePa",
    tab: "Presión din.",
    title: () => "Presión dinámica (kPa) en función del tiempo",
    axis: (v) => pressureQuantity(v).value,
    tooltip: (v) => quantityText(pressureQuantity(v)),
  },
];

type Row = TrajectoryPoint & { date: Date };

export function TimeSeriesCharts({ result }: { result: SimResult }) {
  const [activeKey, setActiveKey] = useState<SeriesKey>("yM");
  const reduceMotion = useReducedMotion();
  const spec = SERIES.find((s) => s.key === activeKey) ?? SERIES[0]!;

  const { rows, labels, markers, strokeGradient } = useMemo(() => {
    const keepTimesS = [result.apogee.tS, ...(result.burnout ? [result.burnout.tS] : [])];
    const sampled = sampleTrajectory(result.trajectory, MAX_POINTS, keepTimesS);
    const rows: Row[] = sampled.map((p) => ({ ...p, date: flightTimeToAxisDate(p.tS) }));
    const labels = rows.map((row) => quantityText(timeQuantity(row.tS)));

    // Los marcadores se anclan a la muestra dibujada más cercana; el texto lleva el valor exacto.
    const rowAt = (tS: number) => rows[nearestIndexByTime(rows, tS)];
    const markers: ChartMarker[] = [];
    const burnoutRow = result.burnout ? rowAt(result.burnout.tS) : undefined;
    if (result.burnout && burnoutRow) {
      markers.push({
        date: burnoutRow.date,
        icon: <Flame aria-hidden="true" className="size-full" />,
        title: "Fin de combustión",
        description: `t = ${quantityText(timeQuantity(result.burnout.tS))} · ${quantityText(speedQuantity(result.burnout.speedMs))}`,
      });
    }
    const apogeeRow = rowAt(result.apogee.tS);
    if (apogeeRow) {
      markers.push({
        date: apogeeRow.date,
        icon: <Mountain aria-hidden="true" className="size-full" />,
        title: "Apogeo",
        description: `t = ${quantityText(timeQuantity(result.apogee.tS))} · ${quantityText(distanceQuantity(result.apogee.yM))}`,
      });
    }

    // Color por fase: corte neto en la fracción del eje donde termina la combustión.
    const burnFraction = result.burnout && result.flightTimeS > 0 ? result.burnout.tS / result.flightTimeS : 0;
    const strokeGradient =
      burnFraction > 0
        ? [
            { offset: 0, color: PHASE_COLOR.boost },
            { offset: burnFraction, color: PHASE_COLOR.boost },
            // Bklit fusiona paradas con el mismo offset: el corte neto necesita dos offsets distintos.
            { offset: Math.min(1, burnFraction + 0.002), color: PHASE_COLOR.coast },
            { offset: 1, color: PHASE_COLOR.coast },
          ]
        : undefined;

    return { rows, labels, markers, strokeGradient };
  }, [result]);

  return (
    <div>
      <Tabs onValueChange={(value) => setActiveKey(value as SeriesKey)} value={activeKey}>
        <TabsList className="w-full sm:w-fit">
          {SERIES.map((s) => (
            <TabsTrigger key={s.key} value={s.key}>
              {s.tab}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <p className="mt-3 text-muted-foreground text-xs">{spec.title(result)}</p>
      <LineChart
        animationDuration={reduceMotion ? 0 : 200}
        aspectRatio=""
        className="h-64 sm:h-80"
        data={rows as unknown as Record<string, unknown>[]}
        key={spec.key}
        margin={{ top: 44, right: 20, bottom: 40, left: 52 }}
        xDataKey="date"
      >
        <Grid horizontal />
        <Line
          curve={curveLinear}
          dataKey={spec.key}
          fadeEdges={false}
          stroke={PHASE_COLOR.coast}
          strokeWidth={2}
          {...(strokeGradient ? { strokeGradient } : {})}
        />
        <XAxis labels={labels} numTicks={5} />
        <YAxis formatValue={(value) => spec.axis(value, result)} />
        <ChartMarkers animate={false} items={markers} />
        <ChartTooltip
          content={({ point }) => {
            const row = point as unknown as Row;
            return (
              <TooltipContent
                rows={[{ color: PHASE_COLOR[row.phase], label: spec.tab, value: spec.tooltip(row[spec.key]) }]}
                title={`t = ${quantityText(timeQuantity(row.tS))} · ${PHASE_LABEL[row.phase]}`}
              />
            );
          }}
          dateLabels={labels}
        />
      </LineChart>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <PhaseLegend hasBoost={result.burnout !== null} />
        <p className="text-muted-foreground text-xs">Eje horizontal: tiempo de vuelo (s)</p>
      </div>
    </div>
  );
}
