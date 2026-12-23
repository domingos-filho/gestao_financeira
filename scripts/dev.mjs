import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./build-site.mjs";

const varsFile = join(root, ".dev.vars");
const names = ["ADMIN_EMAIL", "ADMIN_PASSWORD", "AUTH_SECRET"];
// Os testes de navegador passam os valores pelo ambiente; no uso normal vem do .dev.vars.
const bindings = names.flatMap((name) => (process.env[name] ? ["--var", `${name}:${process.env[name]}`] : []));
if (!bindings.length && !existsSync(varsFile)) {
  writeFileSync(
    varsFile,
    [
      "# Valores so para este computador. Este arquivo nao vai para o Git.",
      "ADMIN_EMAIL=admin@example.com",
      `ADMIN_PASSWORD=${randomBytes(9).toString("hex")}`,
      `AUTH_SECRET=${randomBytes(32).toString("hex")}`,
      ""
    ].join("\n")
  );
  console.log("Criei .dev.vars com uma senha aleatoria. Abra o arquivo para ver o e-mail e a senha de acesso local.");
}

const port = process.env.PORT ?? "8788";
const child = spawn(
  process.execPath,
  [
    join(root, "node_modules/wrangler/bin/wrangler.js"),
    // Usa o wrangler.jsonc, o mesmo da publicacao. O banco aqui e local.
    "dev",
    "--port", port,
    "--ip", "127.0.0.1",
    ...bindings,
    "--persist-to", process.env.GF_STATE_DIR ?? join(root, ".wrangler/state")
  ],
  { cwd: root, stdio: "inherit", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }
);
child.on("exit", (code) => process.exit(code ?? 0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
