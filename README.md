# UniConta

Controle de gastos do casal ou da família. Funciona sem internet, sincroniza entre aparelhos e roda inteiro na Cloudflare.

- **Início**: quanto sobra no mês, já descontando o que ainda vai sair.
- **Lançamentos**: gastos e receitas, com contas fixas e compras parceladas.
- **Próximos**: previsão dos próximos seis meses.
- **Pagamentos**: cada gasto diz se foi pago e quando. O Início mostra o que falta e o que atrasou, e o celular lembra todo dia às 8h.
- **Análise**: total por mês, para onde foi o dinheiro, o que mudou em relação ao mês anterior e os maiores gastos.
- **Metas**: um limite por tipo de gasto, com aviso em 80%, quando as contas marcadas vão fazer passar e quando passar.

## Publicar

O site e a API são um único Cloudflare Worker, configurado em `wrangler.jsonc`. Com o repositório ligado à Cloudflare, cada envio para a `main` publica sozinho. O passo a passo, do banco ao primeiro acesso, está em [docs/publicar-na-cloudflare.md](docs/publicar-na-cloudflare.md).

## Rodar no computador

Requer Node.js 22 ou mais novo.

```bash
npm install
npm run dev
```

Abra `http://localhost:8788`. Na primeira vez o comando cria `.dev.vars`, com o e-mail e uma senha aleatória para o acesso local. Para editar a interface com recarga automática, deixe esse comando aberto e rode `npm run dev:web` em outro terminal.

## Como é feito

| Pasta | O que tem |
| --- | --- |
| `apps/web` | Site: React, Vite, Tailwind, Dexie (banco do navegador) |
| `apps/api` | API: um Cloudflare Worker com Hono e banco D1 |
| `packages/shared` | Regras, tipos e validações usados pelos dois |
| `scripts` | Execução local e geração do zip (alternativa) |
| `tests/e2e` | Testes em navegador real, contra o mesmo Worker que é publicado |

- O lançamento é gravado primeiro no aparelho e entra em uma fila. A fila sobe quando há internet.
- A API cria as tabelas sozinha no primeiro acesso.
- A sessão fica em um cookie que o código da página não consegue ler.

## Testes

```bash
npm run typecheck
npm test
npm run test:coverage
npm run test:e2e:install   # só na primeira vez
npm run test:e2e           # precisa de npm run build antes
```

Para usar um Chromium já instalado, informe o caminho em `PLAYWRIGHT_CHROMIUM_PATH`.

## Documentos

- [Publicar na Cloudflare](docs/publicar-na-cloudflare.md)
- [Auditoria de segurança](docs/auditoria-de-seguranca.md)
- [Decisões de design](DESIGN.md)
