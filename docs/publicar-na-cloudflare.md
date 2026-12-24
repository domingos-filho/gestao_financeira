# Publicar na Cloudflare pelo GitHub

Tudo cabe no plano gratuito e não pede cartão. Reserve uns 15 minutos. Depois disso, cada envio para a `main` publica sozinho.

Os nomes dos menus abaixo podem mudar um pouco, porque a Cloudflare ajusta o painel com frequência.

## 1. Criar o banco

1. Entre em [dash.cloudflare.com](https://dash.cloudflare.com).
2. Abra **Storage & Databases > D1 SQL Database** e clique em **Create database**.
3. Dê o nome `uniconta` e confirme. Não crie tabelas: o app faz isso sozinho.
4. Copie o **Database ID** do banco.

## 2. Ajustar o `wrangler.jsonc`

1. Em `database_id`, cole o ID copiado. Ele não é segredo: sem acesso à sua conta, não abre o banco.
2. Em `name`, use o mesmo nome do Worker no painel.
3. Envie a mudança para a `main`.

O banco precisa estar neste arquivo. Uma ligação feita só pelo painel some na publicação seguinte.

## 3. Ligar o repositório

Em **Workers & Pages**, clique em **Create**, escolha importar um repositório do GitHub e use:

| Campo | Valor |
| --- | --- |
| Branch de produção | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Root directory | vazio (raiz do repositório) |

Se o projeto já existe, confira esses valores em **Settings > Build**.

Ao abrir o endereço, o app mostra "Falta configurar o app" com a lista do que falta. É o esperado neste ponto.

## 4. Cadastrar os segredos

No Worker, abra **Settings > Variables and Secrets** e adicione os três itens abaixo, todos com o tipo **Secret**. Não use as variáveis da área de **Build**: elas não chegam ao app.

| Nome | Valor |
| --- | --- |
| `ADMIN_EMAIL` | Seu e-mail de acesso |
| `ADMIN_PASSWORD` | Uma senha com 12 caracteres ou mais, que você não usa em outro lugar |
| `AUTH_SECRET` | Texto aleatório com 32 caracteres ou mais |

Para gerar o `AUTH_SECRET` no Windows, rode no PowerShell:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

Ou use o gerador do seu gerenciador de senhas, com 40 caracteres.

Guarde o `AUTH_SECRET`. Se ele mudar, as senhas das outras pessoas param de funcionar e você precisará definir novas em **Pessoas**. Os avisos no celular também precisam ser ativados de novo.

Salve e publique a alteração. Pronto: abra o endereço, entre com o e-mail e a senha que cadastrou, crie a carteira e adicione a família em **Pessoas**. Os segredos continuam valendo nas próximas publicações.

## Atualizar o app

Envie a mudança para a `main`. Os dados ficam no D1 e não são afetados.

Se as publicações de outras branches estiverem ligadas em **Settings > Build**, as prévias usam o mesmo banco da família. Desligue se não precisar delas.

## Alternativa: zip pela Cloudflare Pages

`npm run package:cloudflare` gera `release/uniconta-cloudflare.zip`, para arrastar em um projeto **Pages**. Nesse caso, ligue o banco em **Settings > Bindings** com o nome `DB`, cadastre os mesmos segredos e envie o zip outra vez. A Pages não tem agendador: por ela, o lembrete diário das contas não funciona.

## Instalar no celular

- Android: abra no Chrome, menu **⋮ > Instalar app**.
- iPhone: abra no Safari, **Compartilhar > Adicionar à Tela de Início**.

## Receber avisos no celular

1. Instale o app como acima. **No iPhone isso é obrigatório**, com iOS 16.4 ou mais novo: a Apple só libera notificações para o app na Tela de Início.
2. Abra pelo ícone, entre e vá em **Ajustes > Avisos > Ativar avisos**.
3. Aceite o pedido do aparelho. Repita em cada celular.

Quem faz o lançamento vê o aviso na própria tela; a notificação vai para os outros aparelhos da carteira. Contas que vencem hoje ou amanhã e contas atrasadas geram um lembrete por dia, às 8h de Brasília, até alguém marcar como pagas. O horário está em `triggers`, no `wrangler.jsonc` (em UTC). Nada precisa ser configurado na Cloudflare.

## Mais proteção (recomendado)

- **Ative a verificação em duas etapas na sua conta Cloudflare.** Quem entra nela alcança o banco e os segredos.
- Com um domínio próprio no projeto, crie em **Security > WAF > Rate limiting rules** a regra gratuita para o caminho `/api/auth/login`, bloqueando por IP. Ela barra o excesso antes de gastar sua cota. Não vale para endereços `workers.dev`.

## Limites do plano gratuito

| Recurso | Por dia |
| --- | --- |
| Pedidos à API | 100 mil |
| Linhas lidas no banco | 5 milhões |
| Linhas gravadas no banco | 100 mil |

O banco guarda até 500 MB. Uma família usa uma fração pequena disso. Se um limite estourar, a API para até as 21h (horário de Brasília), quando a contagem recomeça. O app continua abrindo e guardando lançamentos no aparelho nesse meio tempo.

## Recuperar dados

O D1 guarda os últimos 7 dias no plano gratuito (**Time Travel**), com restauração pela linha de comando:

```bash
npx wrangler login
npx wrangler d1 time-travel restore uniconta --timestamp=2026-01-31T12:00:00Z
```

Para uma cópia própria, rode de tempos em tempos `npx wrangler d1 export uniconta --remote --output=copia.sql` e guarde o arquivo em local seguro: ele contém os dados da família.

## Se algo der errado

| O que aparece | O que fazer |
| --- | --- |
| "Falta configurar o app" depois do passo 4 | Confira os nomes, com maiúsculas, e se estão no Worker, não na área de Build. Se faltar `DB`, confira o `wrangler.jsonc` |
| O build falha citando o banco ou `database_id` | Confira se o ID em `wrangler.jsonc` é o do banco `uniconta` |
| "Muitas tentativas" no login | Espere 15 minutos |
| Esqueci a senha de administrador | Troque `ADMIN_PASSWORD` em Settings e publique a alteração |
| Página antiga depois de atualizar | Feche todas as abas do app e abra outra vez |
