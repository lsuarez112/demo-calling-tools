import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { buildApp } from "./app";
import { DEFAULT_MODEL } from "./chat";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Front compilado: STATIC_DIR o ../web/dist relativo a este archivo. En el monorepo
 * (apps/api/dist o apps/api/src) el front queda en ../../web/dist, así que se prueba también.
 */
function resolveStaticDir(): string | null {
  const fromEnv = process.env.STATIC_DIR?.trim();
  if (fromEnv) return resolve(fromEnv);
  const candidates = [resolve(here, "../web/dist"), resolve(here, "../../web/dist")];
  return candidates.find((dir) => existsSync(dir)) ?? null;
}

function resolvePort(): number {
  const raw = process.env.APP_PORT?.trim() || process.env.PORT?.trim() || "3000";
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Puerto inválido: ${raw}`);
  return port;
}

const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL;

const app = await buildApp({
  client: apiKey ? new Anthropic({ apiKey }) : null,
  model,
  staticDir: resolveStaticDir(),
  logger: { level: process.env.LOG_LEVEL?.trim() || "info" },
});

if (!apiKey) app.log.warn("ANTHROPIC_API_KEY no está configurada: POST /api/chat va a responder 503");
app.log.info({ model }, "modelo del copiloto");

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}

try {
  await app.listen({ host: "0.0.0.0", port: resolvePort() });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
