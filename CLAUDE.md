# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# copiloto-aero
Demo: simulador de cohete (masa puntual 2D: ascenso propulsado + caída balística con arrastre)
y copiloto con LLM que traduce especificaciones a llamadas de tools con Zod.
Se publica en https://lsuarez-tools.com/demos/copiloto/ (ver repo infra: demo-template).

## Comandos
Workspace pnpm en la raíz del repo (`packages/*` y `apps/*`). Usar siempre pnpm, nunca npm ni yarn
(`pnpm dlx` en lugar de `npx`, también para shadcn).

```bash
pnpm install                    # instala todo el workspace
pnpm test                       # vitest en todos los paquetes
pnpm typecheck                  # tsc --noEmit en todos los paquetes
pnpm --filter @copiloto/api dev                                # API en :3000 (lee .env de la raíz)
pnpm --filter @copiloto/web dev                                # front en http://localhost:5173/demos/copiloto/
pnpm --filter @copiloto/web build && pnpm --filter @copiloto/api build
pnpm --filter @copiloto/sim-core exec vitest run -t "Caso 4"   # un solo test/describe por nombre
pnpm --filter @copiloto/sim-core exec vitest                   # modo watch
pnpm --filter <paquete> add <dep>                              # agregar dependencias
pnpm dlx shadcn@latest add @bklit/<comp> | @kokonutui/<comp>   # desde apps/web (registries en components.json)
```

- `pnpm-workspace.yaml`: `minimumReleaseAgeExclude` (pnpm bloquea versiones recién publicadas y agrega
  ahí las excepciones) y `allowBuilds` (scripts de postinstall permitidos; se suman con `pnpm approve-builds <pkg>`).
- `.env` en la raíz (copiar de `.env.example`): `ANTHROPIC_API_KEY` y `ANTHROPIC_MODEL` (default `claude-haiku-5-5`).

## Deploy
Repo `lsuarez112/demo-calling-tools`, slug `copiloto`, un contenedor (Fastify sirve API + front estático en :3000).
Push a `main` despliega al KVM vía `.github/workflows/deploy.yml`; el contrato está en NUEVA-DEMO.md
(copia local sin versionar, igual que `demo-template/`). Traefik saca el prefijo `/demos/copiloto`:
el servidor trabaja en `/` y el front llama a la API con `import.meta.env.BASE_URL` adelante, nunca rutas absolutas.
- Los paquetes internos se consumen como `"@copiloto/sim-core": "workspace:*"`.

## Reglas
- packages/sim-core es la única fuente de cálculo: corre en el navegador y como tool del servidor.
  Nunca duplicar fórmulas en la UI ni dejar que el LLM calcule.
- Todo cambio en sim-core debe mantener verdes los tests de test/validation.test.ts
  (Tsiolkovsky, proyectil en vacío, velocidad terminal, ISA, energía). No relajar tolerancias.
- Es un cohete genérico: sin guiado, objetivo ni cabeza de guerra. No agregarlos.
- SI en el código (nombres con sufijo de unidad: `dryMassKg`, `thrustN`, `speedMs`); es-AR en la UI (Intl.NumberFormat, 24 h).
- UI: KokonutUI primero, shadcn como base, Bklit UI para gráficos (si no cubre la trayectoria XY,
  shadcn Chart o d3), Motion solo con función concreta (150–250 ms, respetar prefers-reduced-motion).
- Vite con base '/demos/copiloto/'. Estado de la simulación en la URL (nuqs).
- Secretos solo en .env del servidor, nunca en git.

## Estructura
```
packages/sim-core   núcleo + tools Zod + tests
apps/web            Vite + React + TS + shadcn; corre simulateFlight en el navegador para los gráficos
apps/api            Fastify: loop de tool-use con Claude (anthropicToolDefs); RAG de teoría pendiente
```

## Arquitectura de sim-core
Sin paso de build: `main`/`types` apuntan a `src/index.ts`, así que los consumidores (Vite, la API)
importan el TypeScript directo. Requiere un bundler o runner que transpile TS (`moduleResolution: Bundler`,
imports sin extensión).

- `sim.ts` — `simulateFlight(input)`: integra el estado `[x, y, vx, vy, m]` con RK4. Valida con
  `SimInputSchema` y **no tira excepciones**: devuelve `SimResult | SimError` discriminado por `ok`.
  El último paso de la fase propulsada se recorta para caer exacto en el burnout; el impacto se
  interpola linealmente en y = 0. `SimInput` es `z.input` (los campos con default son opcionales).
- `atmosphere.ts` — ISA por capas hasta 84 852 m geopotenciales; por encima, extrapolación exponencial
  sin respaldo de tabla. La simulación usa altura geométrica (`isaAtGeometric`); las tablas de
  referencia y los tests usan geopotencial (`isaAtGeopotential`).
- `aero.ts` — `cdFromMach`: curva Cd(Mach) genérica e ilustrativa; se usa si el input no trae `cd`.
- `tools.ts` — registro `TOOLS` (`nombre → { description, schema, run }`), única superficie que ve el LLM.
  `anthropicToolDefs()` lo convierte al formato de tool-use de Anthropic con `z.toJSONSchema` (Zod 4).
  Para sumar una tool: schema Zod + función + entrada en `TOOLS`; la API no debería necesitar cambios.
  `simulate_flight` devuelve al LLM el resumen **sin** `trajectory`; la serie temporal completa va solo al gráfico.
  A diferencia de `simulateFlight`, las tools chicas (`tsiolkovskyDeltaV`, etc.) sí tiran con `.parse()`:
  el loop de la API tiene que capturar y devolver el error como `tool_result`.

Flags de `SimInput` que existen solo para validar contra soluciones analíticas (no exponer en la UI
como opciones de usuario sin motivo): `densityOverrideKgM3`, `gravityModel: "constant"`,
`alignThrustWithVelocity: false`.
