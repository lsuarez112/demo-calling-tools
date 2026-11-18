import { ChevronDown, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { NumericParamKey, SimParams } from "@/lib/sim-params";
import { cn } from "@/lib/utils";

const toText = (value: number | null) => (value === null ? "" : String(value).replace(".", ","));

/** Acepta coma o punto decimal. Devuelve undefined si no es un número. */
function parseDecimal(text: string): number | undefined {
  const normalized = text.trim().replace(",", ".");
  if (normalized === "" || !/^-?(\d+\.?\d*|\.\d+)$/.test(normalized)) return undefined;
  return Number(normalized);
}

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number | null;
  /** Permite dejarlo vacío (valor null). */
  optional?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string | undefined;
  onChange: (value: number | null) => void;
}

function NumberField({ label, unit, value, optional = false, placeholder, hint, error, onChange }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(() => toText(value));
  const [syncedValue, setSyncedValue] = useState(value);

  // Cambio externo (URL, copiloto, restablecer): reescribir el texto salvo que ya represente ese valor.
  if (value !== syncedValue) {
    setSyncedValue(value);
    if ((parseDecimal(text) ?? null) !== value) setText(toText(value));
  }

  const isEmpty = text.trim() === "";
  const localError =
    isEmpty && !optional ? "Ingresá un número" : !isEmpty && parseDecimal(text) === undefined ? "Número no válido" : undefined;
  const shownError = localError ?? error;
  const describedBy = shownError ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          aria-describedby={describedBy}
          aria-invalid={shownError ? true : undefined}
          autoComplete="off"
          className="pr-12 tabular-nums"
          id={id}
          inputMode="decimal"
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            if (next.trim() === "") {
              if (optional) onChange(null);
              return;
            }
            const parsed = parseDecimal(next);
            if (parsed !== undefined) onChange(parsed);
          }}
          placeholder={placeholder}
          type="text"
          value={text}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground text-xs">
          {unit}
        </span>
      </div>
      {shownError ? (
        <p className="text-destructive text-xs" id={`${id}-error`}>
          {shownError}
        </p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface FieldSpec {
  key: NumericParamKey;
  label: string;
  unit: string;
}

const MAIN_FIELDS: FieldSpec[] = [
  { key: "dryMassKg", label: "Masa seca", unit: "kg" },
  { key: "propellantMassKg", label: "Propelente", unit: "kg" },
  { key: "thrustN", label: "Empuje", unit: "N" },
  { key: "ispS", label: "Impulso específico", unit: "s" },
  { key: "diameterM", label: "Diámetro", unit: "m" },
  { key: "launchAngleDeg", label: "Ángulo de lanzamiento", unit: "°" },
];

const ADVANCED_FIELDS: FieldSpec[] = [
  { key: "initialSpeedMs", label: "Velocidad inicial", unit: "m/s" },
  { key: "initialAltitudeM", label: "Altura inicial", unit: "m" },
];

const CD_LABEL = "Cd constante";

/** Nombre visible de cada parámetro (para mensajes de error fuera del formulario). */
export const PARAM_LABELS: Partial<Record<keyof SimParams, string>> = {
  ...Object.fromEntries([...MAIN_FIELDS, ...ADVANCED_FIELDS].map((f) => [f.key, f.label])),
  cd: CD_LABEL,
};

interface ParamsPanelProps {
  params: SimParams;
  errors: Partial<Record<keyof SimParams, string>>;
  onChange: (patch: Partial<SimParams>) => void;
  onReset: () => void;
  className?: string;
}

export function ParamsPanel({ params, errors, onChange, onReset, className }: ParamsPanelProps) {
  const dragId = useId();
  const [advancedOpen, setAdvancedOpen] = useState(
    () => params.initialSpeedMs !== 0 || params.initialAltitudeM !== 0 || params.cd !== null,
  );

  const field = (spec: FieldSpec) => (
    <NumberField
      error={errors[spec.key]}
      key={spec.key}
      label={spec.label}
      onChange={(v) => {
        if (v !== null) onChange({ [spec.key]: v });
      }}
      unit={spec.unit}
      value={params[spec.key]}
    />
  );

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Parámetros</CardTitle>
        <CardDescription>Cohete genérico, masa puntual en 2D. Se recalcula al editar.</CardDescription>
        <CardAction>
          <Button onClick={onReset} size="sm" variant="ghost">
            <RotateCcw aria-hidden="true" />
            Restablecer
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4">{MAIN_FIELDS.map(field)}</div>

        <div className="flex items-center justify-between gap-3">
          <div className="grid gap-0.5">
            <Label htmlFor={dragId}>Arrastre aerodinámico</Label>
            <p className="text-muted-foreground text-xs">Atmósfera estándar y Cd según el Mach.</p>
          </div>
          <Switch checked={params.drag} id={dragId} onCheckedChange={(drag) => onChange({ drag })} />
        </div>

        <Collapsible onOpenChange={setAdvancedOpen} open={advancedOpen}>
          <CollapsibleTrigger asChild>
            <Button className="-ml-2.5" size="sm" variant="ghost">
              <ChevronDown
                aria-hidden="true"
                className={cn("transition-transform duration-200 motion-reduce:transition-none", advancedOpen && "rotate-180")}
              />
              Avanzado
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid grid-cols-2 gap-x-3 gap-y-4 pt-3">
            {ADVANCED_FIELDS.map(field)}
            <div className="col-span-2">
              <NumberField
                error={errors.cd}
                hint="Vacío: se usa la curva Cd(Mach) del simulador."
                label={`${CD_LABEL} (opcional)`}
                onChange={(cd) => onChange({ cd })}
                optional
                placeholder="Cd(Mach)"
                unit="–"
                value={params.cd}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}
