import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// A Cloudflare Pages executa um unico arquivo: _worker.js na raiz do zip.
await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/_worker.js",
  // Usa o fonte ESM do pacote compartilhado para o esbuild descartar o que nao e usado do zod.
  alias: { "@gf/shared": fileURLToPath(new URL("../../packages/shared/src/index.ts", import.meta.url)) },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  target: "es2022",
  minify: true,
  legalComments: "none"
});
