import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

/** Gera sw.js com a lista exata de arquivos do build, para o app abrir sem internet. */
function offlineShell(): Plugin {
  return {
    name: "uniconta-offline-shell",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = [
        "/",
        "/theme.js",
        "/manifest.json",
        ...readdirSync(path("./public/icons")).map((name) => `/icons/${name}`),
        // Fontes latin-ext ficam de fora: portugues nao usa, e o navegador baixa se um dia precisar.
        ...Object.keys(bundle)
          .filter((name) => name.startsWith("assets/") && !name.includes("latin-ext"))
          .map((name) => `/${name}`)
      ];
      const hash = createHash("sha256");
      for (const item of Object.values(bundle)) hash.update(item.type === "chunk" ? item.code : item.source);
      const version = hash.digest("hex").slice(0, 12);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const CACHE = "uniconta-${version}";
const FILES = ${JSON.stringify(files)};
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("uniconta-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});
// O toque chega vazio. O texto vem do proprio servidor, com a sessao deste aparelho.
self.addEventListener("push", (event) => {
  event.waitUntil(
    fetch("/api/push/message", { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("no message"))))
      .catch(() => ({ body: "Abra o app para ver o aviso.", url: "/" }))
      .then(({ body, url, tag = "metas" }) => self.registration.showNotification("UniConta", { body, tag, renotify: true, icon: "/icons/icon-192.png", data: { url } }))
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data.url;
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((windows) => {
      const open = windows[0];
      return open ? open.focus().then(() => open.navigate(url)) : self.clients.openWindow(url);
    })
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Dados financeiros nunca entram neste cache: /api vai sempre direto para a rede.
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/")));
    return;
  }
  event.respondWith(caches.match(event.request).then((hit) => hit || fetch(event.request)));
});
`
      });
    }
  };
}

const apiTarget = "http://localhost:8788";

export default defineConfig({
  plugins: [react(), offlineShell()],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: { "@": path("./src"), "@gf/shared": path("../../packages/shared/src/index.ts") }
  },
  build: { target: "es2022", modulePreload: { polyfill: false }, assetsInlineLimit: 0 },
  server: {
    port: 5173,
    // A API exige que a origem seja a dela propria; so o servidor de desenvolvimento reescreve isso.
    proxy: { "/api": { target: apiTarget, changeOrigin: true, headers: { origin: apiTarget } } }
  }
});
