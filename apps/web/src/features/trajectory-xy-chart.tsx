import type { SimResult, TrajectoryPoint } from "@copiloto/sim-core";
import { scaleLinear } from "d3-scale";
import { line as d3Line } from "d3-shape";
import { useEffect, useMemo, useRef, useState } from "react";
import { distanceQuantity, distanceUnitFor, formatNumber, machText, quantityText, speedQuantity, timeQuantity } from "@/lib/format";
import { sampleTrajectory } from "@/lib/trajectory-sampling";
import { PHASE_COLOR, PHASE_LABEL, PhaseLegend } from "./phase";

/**
 * Trayectoria altura vs. alcance. Los dos ejes son numéricos (no temporales), algo que los charts
 * de Bklit no cubren (su eje X es de fechas), así que se dibuja con d3-scale/d3-shape sobre SVG.
 * No calcula nada: solo proyecta puntos de `result.trajectory` a píxeles.
 */

const MARGIN = { top: 28, right: 20, bottom: 44, left: 56 };
const MAX_POINTS = 400;

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

interface Landmark {
  key: string;
  label: string;
  xM: number;
  yM: number;
}

export function TrajectoryXYChart({ result }: { result: SimResult }) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>();
  const [hovered, setHovered] = useState<TrajectoryPoint | null>(null);

  const points = useMemo(
    () => sampleTrajectory(result.trajectory, MAX_POINTS, [result.burnout?.tS ?? 0, result.apogee.tS]),
    [result],
  );

  const height = Math.round(Math.min(420, Math.max(240, width * 0.5)));
  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = height - MARGIN.top - MARGIN.bottom;

  const view = useMemo(() => {
    let maxXM = 0;
    let maxYM = 0;
    for (const p of points) {
      if (p.xM > maxXM) maxXM = p.xM;
      if (p.yM > maxYM) maxYM = p.yM;
    }
    const x = scaleLinear().domain([0, maxXM || 1]).nice(5).range([0, innerWidth]);
    const y = scaleLinear().domain([0, maxYM || 1]).nice(5).range([innerHeight, 0]);
    const path = d3Line<TrajectoryPoint>()
      .x((p) => x(p.xM))
      .y((p) => y(p.yM));
    // El tramo balístico arranca en el último punto de impulso para que la curva no se corte.
    const firstCoast = points.findIndex((p) => p.phase === "coast");
    const boost = firstCoast === -1 ? points : points.slice(0, firstCoast + 1);
    const coast = firstCoast === -1 ? [] : points.slice(firstCoast);
    return {
      x,
      y,
      xUnit: distanceUnitFor(maxXM),
      yUnit: distanceUnitFor(maxYM),
      boostPath: firstCoast === 0 ? null : path(boost),
      coastPath: path(coast),
    };
  }, [points, innerWidth, innerHeight]);

  const landmarks: Landmark[] = [
    ...(result.burnout ? [{ key: "burnout", label: "Fin de combustión", xM: result.burnout.xM, yM: result.burnout.yM }] : []),
    { key: "apogee", label: "Apogeo", xM: result.apogee.xM, yM: result.apogee.yM },
  ];

  const onPointerMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let best: TrajectoryPoint | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const p of points) {
      const distance = (view.x(p.xM) - px) ** 2 + (view.y(p.yM) - py) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = p;
      }
    }
    setHovered(best);
  };

  const hoveredPx = hovered ? { x: view.x(hovered.xM), y: view.y(hovered.yM) } : null;
  const tooltipOnLeft = hoveredPx ? hoveredPx.x > innerWidth / 2 : false;

  return (
    <div>
      <div className="relative" ref={containerRef} style={{ height }}>
        {width > 0 && (
          <svg
            aria-label={`Trayectoria: apogeo de ${quantityText(distanceQuantity(result.apogee.yM))} y alcance de ${quantityText(distanceQuantity(result.rangeM))}.`}
            className="block select-none"
            height={height}
            role="img"
            width={width}
          >
            <g transform={`translate(${MARGIN.left},${MARGIN.top})`}>
              {view.y.ticks(5).map((tick) => (
                <g key={`y-${tick}`} transform={`translate(0,${view.y(tick)})`}>
                  <line className="stroke-chart-grid" strokeDasharray={tick === 0 ? undefined : "4 4"} x2={innerWidth} />
                  <text className="fill-chart-label text-[11px] tabular-nums" dy="0.32em" textAnchor="end" x={-8}>
                    {formatNumber(tick / view.yUnit.perUnitM, 2)}
                  </text>
                </g>
              ))}
              {view.x.ticks(width < 480 ? 4 : 6).map((tick) => (
                <text
                  className="fill-chart-label text-[11px] tabular-nums"
                  key={`x-${tick}`}
                  textAnchor="middle"
                  x={view.x(tick)}
                  y={innerHeight + 18}
                >
                  {formatNumber(tick / view.xUnit.perUnitM, 2)}
                </text>
              ))}
              <text className="fill-muted-foreground text-[11px]" textAnchor="start" x={-MARGIN.left + 4} y={-12}>
                Altura ({view.yUnit.unit})
              </text>
              <text className="fill-muted-foreground text-[11px]" textAnchor="end" x={innerWidth} y={innerHeight + 36}>
                Alcance ({view.xUnit.unit})
              </text>

              {view.coastPath && (
                <path d={view.coastPath} fill="none" stroke={PHASE_COLOR.coast} strokeLinejoin="round" strokeWidth={2} />
              )}
              {view.boostPath && (
                <path
                  d={view.boostPath}
                  fill="none"
                  stroke={PHASE_COLOR.boost}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                />
              )}

              {landmarks.map((mark) => {
                const cx = view.x(mark.xM);
                const cy = view.y(mark.yM);
                const anchorEnd = cx > innerWidth * 0.7;
                return (
                  <g key={mark.key}>
                    <circle className="fill-background stroke-foreground" cx={cx} cy={cy} r={4} strokeWidth={1.5} />
                    <text
                      className="fill-foreground text-[11px]"
                      paintOrder="stroke"
                      stroke="var(--card)"
                      strokeWidth={3}
                      textAnchor={anchorEnd ? "end" : "start"}
                      x={cx + (anchorEnd ? -8 : 8)}
                      y={cy - 8}
                    >
                      {mark.label}
                    </text>
                  </g>
                );
              })}

              {hovered && hoveredPx && (
                <circle
                  cx={hoveredPx.x}
                  cy={hoveredPx.y}
                  fill={PHASE_COLOR[hovered.phase]}
                  r={5}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              )}
              <rect
                fill="transparent"
                height={innerHeight}
                onPointerDown={onPointerMove}
                onPointerLeave={() => setHovered(null)}
                onPointerMove={onPointerMove}
                width={innerWidth}
              />
            </g>
          </svg>
        )}

        {hovered && hoveredPx && (
          <div
            className="pointer-events-none absolute z-10 min-w-40 rounded-lg border bg-popover px-3 py-2 text-popover-foreground text-xs shadow-md"
            style={{
              top: Math.max(0, MARGIN.top + hoveredPx.y - 12),
              ...(tooltipOnLeft
                ? { right: width - (MARGIN.left + hoveredPx.x) + 12 }
                : { left: MARGIN.left + hoveredPx.x + 12 }),
            }}
          >
            <div className="mb-1.5 flex items-center gap-1.5 font-medium">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: PHASE_COLOR[hovered.phase] }}
              />
              t = {quantityText(timeQuantity(hovered.tS))} · {PHASE_LABEL[hovered.phase]}
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 tabular-nums">
              <dt className="text-muted-foreground">Altura</dt>
              <dd className="text-right">{quantityText(distanceQuantity(hovered.yM))}</dd>
              <dt className="text-muted-foreground">Alcance</dt>
              <dd className="text-right">{quantityText(distanceQuantity(hovered.xM))}</dd>
              <dt className="text-muted-foreground">Velocidad</dt>
              <dd className="text-right">{quantityText(speedQuantity(hovered.speedMs))}</dd>
              <dt className="text-muted-foreground">Mach</dt>
              <dd className="text-right">{machText(hovered.mach)}</dd>
            </dl>
          </div>
        )}
      </div>
      <PhaseLegend className="mt-2" hasBoost={result.burnout !== null} />
      <p className="mt-1 text-muted-foreground text-xs">Los ejes usan escalas independientes (la forma no está a escala 1:1).</p>
    </div>
  );
}
