# AGENTS.md

Guia para trabalhar neste repositório: controle financeiro familiar, offline-first, publicado como Cloudflare Worker a partir do GitHub (Workers Builds).

## Regras

- Mantenha o monorepo e os npm workspaces. Não edite `package-lock.json` nem pastas geradas (`dist`, `release`) à mão.
- Regra usada pelo site e pela API mora em `packages/shared`.
- Não enfraqueça autenticação, validação, limites de uso nem a CSP. Mudou uma dessas partes, atualize `apps/api/tests/security.test.ts` e `docs/auditoria-de-seguranca.md`.
- Não reduza metas de cobertura nem apague testes só para passar.
- Preserve o offline-first: gravar no aparelho primeiro, enviar depois.
- SQL sempre com `bind`. Nunca monte comando com valor vindo do pedido.
- Toda rota confere sessão e acesso à carteira no servidor. Esconder botão não é proteção.
- Notificação não leva dados: o aparelho busca o texto com a própria sessão, e o texto não tem valores.
- Nada de segredo, e-mail real ou dado pessoal no código.
- Interface em português, ícones Lucide, padrões de `DESIGN.md`.
- Não envie direto para `main`.

## Mapa

- `apps/web/src/pages`: telas. `components`: peças. `lib`: sessão, sincronização, contas e datas.
- `apps/web/public/_headers` e `_routes.json`: cabeçalhos do site e quais caminhos vão ao Worker.
- `apps/api/src`: `index.ts` (roteador), `routes/`, `session.ts`, `rate-limit.ts`, `crypto.ts`, `schema.ts` (criação das tabelas), `goals.ts` (confere metas depois de cada envio), `web-push.ts` (notificações), `bills.ts` (contas a pagar e lembrete diário, chamado pelo agendador do `wrangler.jsonc`).
- Níveis de meta: `packages/shared/src/goals.ts`, usado pelo site e pela API. Previsão: `apps/web/src/lib/forecast.ts`. Análise de gastos: `apps/web/src/lib/analysis.ts`.
- O service worker é gerado por `apps/web/vite.config.ts`.
- `wrangler.jsonc`: publicação (Worker, arquivos do site e banco D1). `npm run dev` usa o mesmo arquivo.
- `scripts/package-cloudflare.mjs`: gera e confere o zip, alternativa pela Cloudflare Pages.

## Limites que moldam o código

- Plano gratuito: 10 ms de CPU por pedido, 50 consultas por execução, 100 mil linhas gravadas por dia.
- A API é compilada em um único `_worker.js`, usado pelo `wrangler.jsonc` e pelo zip.
- As tabelas são criadas pela API no primeiro acesso. Mudança de esquema entra como novo passo em `schema.ts`; não altere passos já publicados.

## Antes de concluir

```bash
npm run typecheck
npm test
npm run build
npx wrangler deploy --dry-run
npm run test:e2e
```

Mudou variável ou publicação? Atualize `.env.example`, `README.md` e `docs/publicar-na-cloudflare.md`.
