import type { TrajectoryPoint } from "@copiloto/sim-core";
import { cn } from "@/lib/utils";

export type Phase = TrajectoryPoint["phase"];

export const PHASE_COLOR: Record<Phase, string> = {
  boost: "var(--phase-boost)",
  coast: "var(--phase-coast)",
};

export const PHASE_LABEL: Record<Phase, string> = {
  boost: "Impulso (motor encendido)",
  coast: "Vuelo balístico",
};

/** Leyenda de fases compartida por todos los gráficos. */
export function PhaseLegend({ hasBoost, className }: { hasBoost: boolean; className?: string }) {
  const phases: Phase[] = hasBoost ? ["boost", "coast"] : ["coast"];
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs", className)}>
      {phases.map((phase) => (
        <li className="flex items-center gap-1.5" key={phase}>
          <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ backgroundColor: PHASE_COLOR[phase] }} />
          {PHASE_LABEL[phase]}
        </li>
      ))}
    </ul>
  );
}
