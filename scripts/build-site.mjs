import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const site = join(root, "release", "site");

/** Junta o site e a API na pasta que a Cloudflare Pages publica. */
export function buildSite() {
  const web = join(root, "apps/web/dist");
  const worker = join(root, "apps/api/dist/_worker.js");
  for (const path of [web, worker]) {
    if (!existsSync(path)) throw new Error(`Falta ${path}. Rode "npm run build" antes.`);
  }
  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  cpSync(web, site, { recursive: true });
  cpSync(worker, join(site, "_worker.js"));
  return site;
}
