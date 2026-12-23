# Publicar na Cloudflare com o arquivo zip

Tudo cabe no plano gratuito e não pede cartão. Reserve uns 15 minutos.

Os nomes dos menus abaixo podem mudar um pouco, porque a Cloudflare ajusta o painel com frequência.

## 1. Criar o banco

1. Entre em [dash.cloudflare.com](https://dash.cloudflare.com).
2. Abra **Storage & Databases > D1 SQL Database** e clique em **Create database**.
3. Dê o nome `uniconta` e confirme. Não crie tabelas: o app faz isso sozinho.

## 2. Enviar o site

1. Abra **Workers & Pages**, clique em **Create** e escolha **Pages**.
2. Escolha enviar arquivos direto (**Drag and drop your files** ou **Upload assets**).
3. Dê um nome ao projeto. Ele vira o endereço: `nome.pages.dev`.
4. Arraste `uniconta-cloudflare.zip` **sem descompactar** e clique em **Deploy site**.

Ao abrir o endereço, o app mostra "Falta configurar o app" com a lista do que falta. É o esperado neste ponto.

## 3. Ligar o banco e cadastrar os segredos

No projeto, abra **Settings**.

1. Em **Bindings**, clique em **Add > D1 database**. Em **Variable name** escreva `DB` (maiúsculas) e selecione o banco `uniconta`.
2. Em **Variables and Secrets**, adicione os três itens abaixo, todos com o tipo **Secret**:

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

## 4. Enviar o zip de novo

A Cloudflare só aplica esses valores em uma publicação nova. No projeto, abra **Deployments**, clique em **Create deployment**, deixe em **Production** e arraste o mesmo zip.

Pronto. Abra o endereço, entre com o e-mail e a senha que cadastrou, crie a carteira e adicione a família em **Pessoas**.

## Atualizar o app

Gere o zip com `npm run package:cloudflare` e repita o passo 4. Os dados ficam no D1 e não são afetados.

## Instalar no celular

- Android: abra no Chrome, menu **⋮ > Instalar app**.
- iPhone: abra no Safari, **Compartilhar > Adicionar à Tela de Início**.

## Receber avisos de meta no celular

1. Instale o app como acima. **No iPhone isso é obrigatório**, com iOS 16.4 ou mais novo: a Apple só libera notificações para o app na Tela de Início.
2. Abra pelo ícone, entre e vá em **Ajustes > Avisos de meta > Ativar avisos**.
3. Aceite o pedido do aparelho. Repita em cada celular.

Quem faz o lançamento vê o aviso na própria tela; a notificação vai para os outros aparelhos da carteira. Nada precisa ser configurado na Cloudflare.

## Mais proteção (recomendado)

- **Ative a verificação em duas etapas na sua conta Cloudflare.** Quem entra nela alcança o banco e os segredos.
- Com um domínio próprio no projeto, crie em **Security > WAF > Rate limiting rules** a regra gratuita para o caminho `/api/auth/login`, bloqueando por IP. Ela barra o excesso antes de gastar sua cota. Não vale para endereços `pages.dev`.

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
| "Falta configurar o app" depois do passo 4 | Confira os nomes, com maiúsculas, em **Production**, e envie o zip de novo |
| "Muitas tentativas" no login | Espere 15 minutos |
| Esqueci a senha de administrador | Troque `ADMIN_PASSWORD` em Settings e envie o zip de novo |
| Página antiga depois de atualizar | Feche todas as abas do app e abra outra vez |
