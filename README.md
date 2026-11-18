# copiloto-aero

Demo: un simulador de cohete genérico (masa puntual 2D: ascenso propulsado y caída
balística con arrastre) y un copiloto con LLM que traduce especificaciones en lenguaje
natural a llamadas de tools validadas con Zod. El modelo no calcula nada: todos los
números salen de `packages/sim-core`, que corre igual en el navegador y como tool del
servidor.

Publicada en https://lsuarez-tools.com/demos/copiloto/ (acceso con usuario y contraseña).

## Estructura

| Carpeta | Qué es |
|---|---|
| `packages/sim-core` | Núcleo de simulación, tools Zod y tests de validación |
| `apps/web` | Front: Vite + React + TypeScript |
| `apps/api` | Servidor Fastify: loop de tool-use con Claude y, en producción, el front estático |

## Correr en local

Requiere Node 24 y pnpm (la versión está fijada en `packageManager` del `package.json`;
con `corepack enable` se usa sola).

```bash
pnpm install
cp .env.example .env        # y completar ANTHROPIC_API_KEY
pnpm --filter @copiloto/api dev
pnpm --filter @copiloto/web dev     # en otra terminal
```

Abrir http://localhost:5173/demos/copiloto/

El `.env` no se sube a git.

## Tests

```bash
pnpm typecheck
pnpm test
```

Los tests de `packages/sim-core/test/validation.test.ts` comparan el simulador contra
soluciones conocidas (Tsiolkovsky, proyectil en vacío, velocidad terminal, atmósfera ISA,
energía). El workflow de deploy los corre antes de publicar: si fallan, no se despliega.

## Deploy

Un solo contenedor (Node 24) detrás del Traefik del KVM, según `NUEVA-DEMO.md` del repo
`infraHostinger`. Archivos: `Dockerfile`, `docker-compose.yml` y
`.github/workflows/deploy.yml`. Slug `copiloto`, puerto 3000 dentro del contenedor.

### 1. Secrets en GitHub

En Settings → Secrets and variables → Actions → **Secrets** (no en *Variables*):

| Secret | Valor |
|---|---|
| `KVM_HOST` | la IP del KVM |
| `KVM_USER` | `deploy` |
| `KVM_SSH_KEY` | el contenido completo de la clave privada de deploy |
| `KVM_KNOWN_HOSTS` | la línea `known_hosts` del KVM (la misma que en `demo-rag`) |
| `ANTHROPIC_API_KEY` | la clave exclusiva de demos, con tope de gasto |

### 2. Desplegar

`git push` a `main` (o correr el workflow a mano desde la pestaña Actions). El workflow
corre typecheck y tests, sube el código a `/srv/demos/demo-calling-tools`, escribe el
`.env` del servidor y levanta el contenedor. No hay que entrar al servidor. Si falta un
secret, corta y dice cuál.

### 3. Card en el panel

En `infraHostinger`, sumar esta entrada en `landing/site/demos.json`:

```json
{
  "name": "Copiloto aero",
  "desc": "Simulador de cohete genérico con un copiloto LLM que traduce especificaciones a llamadas de tools. Los cálculos los hace el simulador, no el modelo.",
  "path": "/demos/copiloto/",
  "status": "En vivo",
  "tags": ["Tool use", "LLM", "Simulación"]
}
```

Push, y en el KVM: `cd /srv/infra && git pull`. No hay que reiniciar nada.

### 4. Verificar

```bash
curl -I https://lsuarez-tools.com/demos/copiloto/health    # 200
curl -I https://lsuarez-tools.com/demos/copiloto           # 401 (usa demo-auth)
```

Y en el navegador: que carguen los estilos y que las llamadas a la API no den 404
(pestaña Network). Si la página carga sin estilos, es el base path.

Para diagnosticar en el KVM:

```bash
cd /srv/demos/demo-calling-tools && docker compose ps && docker compose logs --tail=50
```
