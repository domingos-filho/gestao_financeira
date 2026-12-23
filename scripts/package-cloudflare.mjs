import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";
import { buildSite, root } from "./build-site.mjs";

const REQUIRED = ["index.html", "_worker.js", "_routes.json", "_headers", "sw.js", "manifest.json"];
const MAX_FILES = 1000;
const MAX_BYTES = 25 * 1024 * 1024;

const site = buildSite();
const entries = {};
for (const item of readdirSync(site, { recursive: true, withFileTypes: true })) {
  if (!item.isFile()) continue;
  const path = join(item.parentPath, item.name);
  // O zip exige barra normal. O compactador do Windows grava "\" e a Cloudflare nao acha as pastas.
  const name = relative(site, path).replaceAll("\\", "/");
  if (/(^|\/)\.|\.map$/.test(name)) throw new Error(`Arquivo que nao deve ser publicado: ${name}`);
  if (statSync(path).size > MAX_BYTES) throw new Error(`${name} passa de 25 MB, o limite da Cloudflare.`);
  entries[name] = new Uint8Array(readFileSync(path));
}
const names = Object.keys(entries);
const missing = REQUIRED.filter((name) => !names.includes(name));
if (missing.length) throw new Error(`Faltam arquivos no pacote: ${missing.join(", ")}`);
if (names.length > MAX_FILES) throw new Error(`O pacote tem ${names.length} arquivos; o limite e ${MAX_FILES}.`);

const output = join(root, "release", "uniconta-cloudflare.zip");
const zip = zipSync(entries, { level: 9 });
writeFileSync(output, zip);
console.log(`Pacote pronto: ${relative(root, output)} (${names.length} arquivos, ${Math.round(zip.length / 1024)} KB)`);
