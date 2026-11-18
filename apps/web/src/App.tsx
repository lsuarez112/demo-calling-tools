import { simulateFlight } from "@copiloto/sim-core";
import { CircleAlert, Rocket } from "lucide-react";
import { useDeferredValue, useMemo } from "react";
import { ShimmeringText } from "@/components/shimmering-text";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopilotPanel } from "@/features/copilot-panel";
import { PARAM_LABELS, ParamsPanel } from "@/features/params-panel";
import { ResultsCards } from "@/features/results-cards";
import { ThemeToggle } from "@/features/theme-toggle";
import { TimeSeriesCharts } from "@/features/time-series-charts";
import { TrajectoryXYChart } from "@/features/trajectory-xy-chart";
import { paramsFromSimInput, type SimParams, toSimInput, useSimParams, validateParams } from "@/lib/sim-params";
import { cn } from "@/lib/utils";

export default function App() {
  const [params, setParams] = useSimParams();
  // La simulación corre en el navegador con sim-core; se difiere para que tipear no se trabe.
  const deferredParams = useDeferredValue(params);
  const isStale = deferredParams !== params;
  const result = useMemo(() => simulateFlight(toSimInput(deferredParams)), [deferredParams]);
  const errors = useMemo(() => validateParams(params), [params]);

  // Con campos inválidos se muestran los mensajes del formulario; si no, el motivo que da sim-core.
  const fieldErrors = Object.entries(errors).map(([key, message]) => `${PARAM_LABELS[key as keyof SimParams] ?? key}: ${message}.`);

  const applySimInput = (raw: unknown): string => {
    const imported = paramsFromSimInput(raw);
    if (!imported.ok) {
      return `El copiloto devolvió parámetros que el simulador no acepta (${imported.error}); el formulario no cambió.`;
    }
    void setParams(imported.params);
    return imported.ignoredKeys.length > 0
      ? `Parámetros aplicados al formulario. El copiloto además usó opciones que el formulario no expone (${imported.ignoredKeys.join(", ")}), así que los gráficos pueden diferir de sus números.`
      : "Parámetros aplicados al formulario; los gráficos se recalcularon en tu navegador.";
  };

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-[1680px] flex-col gap-4 px-4 py-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Rocket aria-hidden="true" className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-heading font-medium text-base leading-tight">Copiloto aero</h1>
            <p className="truncate text-muted-foreground text-xs">
              Simulador de vuelo de un cohete genérico: ascenso propulsado y caída balística
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <a
            className="rounded-md px-2 py-1 text-sm underline-offset-4 hover:underline xl:hidden"
            href="#copiloto"
            onClick={(e) => {
              // El ancla no puede ir a la URL: el estado de la simulación vive en el query string.
              e.preventDefault();
              document.getElementById("copiloto")?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            Copiloto
          </a>
          <ThemeToggle />
        </div>
      </header>

      <main className="grid flex-1 content-start items-start gap-4 lg:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_400px]">
        <ParamsPanel
          errors={errors}
          onChange={(patch: Partial<SimParams>) => void setParams(patch)}
          onReset={() => void setParams(null)}
          params={params}
        />

        <section aria-label="Resultados de la simulación" className="grid min-w-0 gap-4">
          {result.ok ? (
            <div className={cn("grid min-w-0 gap-4 transition-opacity duration-200", isStale && "opacity-60")}>
              <ResultsCards result={result} />
              <Card>
                <CardHeader>
                  <CardTitle>Trayectoria</CardTitle>
                  <CardDescription>Altura en función del alcance horizontal.</CardDescription>
                </CardHeader>
                <CardContent>
                  <TrajectoryXYChart result={result} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Evolución en el tiempo</CardTitle>
                  <CardDescription>Los marcadores señalan el fin de la combustión y el apogeo.</CardDescription>
                </CardHeader>
                <CardContent>
                  <TimeSeriesCharts result={result} />
                </CardContent>
              </Card>
            </div>
          ) : (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>No se pudo simular con estos parámetros</AlertTitle>
              <AlertDescription>{fieldErrors.length > 0 ? fieldErrors.join(" ") : result.error}</AlertDescription>
            </Alert>
          )}
          <div aria-live="polite" className="h-4 text-xs">
            {isStale && <ShimmeringText text="Recalculando…" />}
          </div>
        </section>

        <CopilotPanel
          className="lg:col-span-2 xl:sticky xl:top-4 xl:col-span-1 xl:h-[calc(100svh-5.5rem)]"
          onSimInput={applySimInput}
          params={params}
        />
      </main>

      <footer className="text-muted-foreground text-xs">
        Modelo: masa puntual en 2D integrada con RK4, empuje constante, atmósfera estándar. No modela viento, rotación
        terrestre ni ángulo de ataque.
      </footer>
    </div>
  );
}
