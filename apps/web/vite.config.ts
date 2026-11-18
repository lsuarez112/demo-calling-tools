import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const BASE = "/demos/copiloto/";
const ROOT_DIR = path.resolve(import.meta.dirname, "../..");

export default defineConfig(({ mode }) => {
  // El proxy de dev apunta al mismo APP_PORT que usa apps/api (lo lee del .env de la raíz).
  // 127.0.0.1 y no localhost: si otro proceso escucha el mismo puerto en IPv6, localhost cae ahí.
  const env = { ...loadEnv(mode, ROOT_DIR, ""), ...process.env };
  const apiTarget = env.API_PROXY_TARGET ?? `http://127.0.0.1:${env.APP_PORT?.trim() || "3000"}`;

  return {
    base: BASE,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { "@": path.resolve(import.meta.dirname, "./src") },
    },
    server: {
      proxy: {
        [`${BASE}api`]: {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (p) => p.replace(/^\/demos\/copiloto\/api/, "/api"),
        },
      },
    },
  };
});
