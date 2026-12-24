# Auditoria de segurança

Referências: OWASP Top 10:2025 e OWASP API Security Top 10:2023. A auditoria leu o código da versão anterior (NestJS, PostgreSQL e Next.js). O servidor que estava no ar não foi testado.

## O que foi encontrado na versão anterior

### Crítico

| Problema | Consequência | Agora |
| --- | --- | --- |
| O token de renovação era guardado com bcrypt, que ignora tudo depois de 72 bytes | Tokens antigos ou revogados continuavam valendo; sair da conta não encerrava o acesso | Sessão com código aleatório, guardado como SHA-256 e apagado ao sair |
| A sincronização gravava por identificador sem conferir de qual carteira era o registro | Quem tivesse conta e conhecesse um identificador podia alterar lançamentos de outra família | Toda gravação exige que o registro seja da carteira da pessoa |
| Next.js 14.2.33 e outras bibliotecas com falhas publicadas | `npm audit`: 52 avisos, 4 críticos | 0 avisos; Next.js e NestJS saíram |

### Alto

| Problema | Agora |
| --- | --- |
| Limite de tentativas configurado para 60 milésimos de segundo em vez de 60 segundos: na prática, não havia | Limites descritos abaixo |
| Segredos padrão escritos no código, válidos até em produção | Sem os segredos o app não funciona e diz o que falta |
| Token de acesso no `localStorage`, ao alcance de qualquer script na página | Cookie `HttpOnly`, `Secure`, `SameSite=Strict` |
| Trocar a senha não encerrava as sessões abertas | Encerra todas as outras |
| Pessoa removida seguia com acesso até o token vencer | Acesso conferido no banco a cada pedido |

### Médio

- Respostas diferentes para e-mail existente e inexistente. Agora são iguais, inclusive no tempo de cálculo da senha.
- E-mail do administrador dentro do código e entregue a visitantes. Removido do código. **Ele continua no histórico do Git.**
- Nenhum cabeçalho de segurança. Agora há CSP restrita, proteção contra uso em iframe e HSTS.
- Mensagens internas do banco enviadas ao navegador. Agora a resposta é genérica.
- Sincronização sem limite de tamanho. Agora há limite para corpo, quantidade e cada campo.
- Dados financeiros permaneciam no aparelho depois de sair. Agora são apagados.

### Falhas que afetavam os dados

- Um único lançamento inválido travava a sincronização para sempre.
- Dois aparelhos podiam criar a mesma despesa mensal duas vezes.
- Digitar `1.234` gravava R$ 1,23.
- Excluir uma pessoa apagava histórico de sincronização das outras.
- Baixar dados sobrescrevia edições ainda não enviadas.

## Defesas por tipo de ataque

| Ataque | Defesa |
| --- | --- |
| Sobrecarga | 300 pedidos por minuto por IP e 240 por pessoa; corpo de até 256 KB; respostas paginadas. A Cloudflare absorve ataques de rede antes de chegar ao app |
| Adivinhar senha | Em 15 minutos: 5 tentativas por par IP e conta, 30 por IP, 50 por conta e 200 no total |
| Bloquear o dono de propósito | Aparelhos que já entraram têm contagem separada |
| Senhas vazadas de outros sites | Limites acima e senha mínima de 10 caracteres (12 para quem administra) |
| Roubo do banco | Senhas com PBKDF2 mais um segredo que não fica no banco; sessões só como resumo SHA-256 |
| Injeção de SQL | Todos os valores vão por parâmetro, nunca no texto do comando |
| Script malicioso (XSS) | React escapa os textos; a CSP só aceita scripts do próprio site; sessão fora do alcance de scripts |
| Pedido forjado por outro site (CSRF) | Cookie `SameSite=Strict`, conferência de origem e exigência de JSON |
| Acesso a dados de outra família | Permissão conferida no servidor em cada rota; carteira alheia responde "não encontrada" |
| Usar o servidor para atacar outros (SSRF), pelo endereço de notificação | Só aceita HTTPS nos serviços do Google, Apple, Mozilla e Microsoft; não segue redirecionamento |
| Ler os gastos pelas notificações | O Google e a Apple recebem só um toque vazio. O aparelho busca o texto com a própria sessão, e o texto não mostra valores |
| Continuar recebendo avisos depois de perder o acesso | A inscrição está presa à sessão: sair, trocar a senha ou ser removido a apaga |
| Roubo da chave que assina notificações | Guardada no banco cifrada (AES-GCM) com uma chave derivada de `AUTH_SECRET` |
| Ganhar permissão enviando campos extras | Só campos conhecidos são aceitos |

`apps/api/tests/security.test.ts` simula esses ataques contra o Worker compilado, com um banco D1 local.

## O que ainda depende de escolha ou cuidado

1. **PBKDF2 com 50 mil repetições.** O recomendado pela OWASP é 600 mil. O plano gratuito dá 10 ms de processamento por pedido e 50 mil já usa cerca de 7,5 ms. O segredo `AUTH_SECRET`, que não fica no banco, compensa: só com o banco, não dá para testar senhas. No plano pago, aumente `PBKDF2_ITERATIONS` em `apps/api/src/crypto.ts`. As senhas antigas continuam funcionando e passam ao valor novo quando forem trocadas.
2. **Não há verificação em duas etapas no app.** Use uma senha exclusiva.
3. **A contagem por minuto fica na memória de cada servidor da Cloudflare.** Um ataque vindo de muitos lugares pode passar dela e gastar a cota diária. Os limites de login ficam no banco e valem para todos. A regra de WAF, com domínio próprio, cobre o restante.
4. **O texto da notificação mostra o nome do tipo de gasto ou da conta** ("Mercado passou da meta", "Aluguel vence hoje") na tela bloqueada, sem valores. Quem não quiser pode ocultar prévias nos ajustes do celular.
5. **Os dados ficam sem criptografia no aparelho** enquanto a pessoa está conectada, porque o app precisa abrir sem internet. Use bloqueio de tela.
6. **Segredos antigos.** Se a versão anterior esteve no ar, troque as senhas usadas nela e desligue aquele servidor.
