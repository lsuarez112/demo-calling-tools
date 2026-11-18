import { defineConfig } from "tsup";

/**
 * Bundle ESM único y autocontenido: la imagen de runtime solo corre `node dist/server.js`,
 * sin node_modules. sim-core es TypeScript fuente, así que también se incluye.
 */
export default defineConfig({
  entry: { server: "src/server.ts" },
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  target: "node24",
  noExternal: [/.*/],
  splitting: false,
  clean: true,
  sourcemap: false,
  dts: false,
  // Fastify y sus dependencias son CommonJS: necesitan require/__dirname dentro del bundle ESM.
  banner: {
    js: [
      'import { createRequire as __createRequire } from "node:module";',
      'import { fileURLToPath as __fileURLToPath } from "node:url";',
      'import { dirname as __pathDirname } from "node:path";',
      "const require = __createRequire(import.meta.url);",
      "const __filename = __fileURLToPath(import.meta.url);",
      "const __dirname = __pathDirname(__filename);",
    ].join("\n"),
  },
});
