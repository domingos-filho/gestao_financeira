# Design do UniConta

## Ideia

Simples e preciso. A tela é neutra, e o **azul** é a única cor de ação: botão principal, item ativo do menu e barra selecionada. Verde, âmbar e vermelho só informam (entrou, perto da meta, passou). Se algo é azul, dá para tocar ou está selecionado.

## Cores

Os valores ficam em `apps/web/src/index.css`, para claro e escuro. Use os nomes do Tailwind, nunca hexadecimais nas telas.

| Uso | Nome |
| --- | --- |
| Fundo, painel, faixa, peça elevada | `ground`, `sheet`, `well`, `raised` |
| Texto | `ink`, `muted` |
| Linha e contorno de campo | `line`, `control` |
| Ação e seleção | `action`, `action-ink`, `action-soft` |
| Dinheiro que entra | `income` |
| Perto da meta | `warn`, `warn-soft`, `bar-warn` |
| Passou da meta, erro, exclusão | `danger`, `danger-soft`, `bar-over` |

- Gasto usa a cor normal do texto, com sinal de menos. Gastar não é erro.
- Cor nunca é a única pista: receita tem sinal de mais, aviso de meta tem ícone e frase, categoria tem ícone e nome.
- Texto tem contraste mínimo de 4,5:1 nos dois temas.
- A cor da categoria aparece no ícone e em um fundo leve (`category-tile`), que se ajusta sozinho a cada tema.

## Claro e escuro

- O escuro não é o claro invertido. O fundo é quase preto, o que está mais perto de quem lê é mais claro, e as cores têm menos saturação.
- Três opções: automático (acompanha o aparelho, inclusive com o app aberto), claro e escuro. O botão no topo inverte na hora; se o resultado for igual ao do aparelho, volta ao automático.
- `public/theme.js` aplica o tema antes de a página aparecer, para não piscar branco.
- A barra de status do celular segue o fundo. Mudou `--ground`, mude também em `theme.js`, `lib/theme.ts` e `index.html`.
- As margens respeitam o recorte da câmera e a barra inferior do iPhone (`env(safe-area-inset-*)`).

## Texto

Uma família só: Figtree, servida pelo próprio site. Números sempre com largura fixa, para as colunas alinharem. Tamanhos de `xs` a `2xl` (este só para o número principal do Início); hierarquia por tamanho e peso.

Escreva como quem conversa: "Entrou", "Saiu", "Vai sair". Botão diz o que faz ("Criar carteira"). Tela vazia ensina o próximo passo. Erro diz como resolver.

## Estrutura

- Listas e linhas antes de cartões. Nunca cartão dentro de cartão.
- Formulários abrem em um painel lateral; no celular, em tela cheia.
- Computador: menu lateral. Celular: barra inferior com o botão de lançar no centro.
- Alvos de toque com 44 px nas ações principais.
- Quatro telas no menu: Início, Lançamentos, Próximos e Metas. A Análise abre pelo Início e por Lançamentos (no computador, também pelo menu). Algo novo precisa caber em uma delas ou em Ajustes.
- Análise responde três perguntas: quanto, para onde e o que mudou. No máximo quatro frases, todas calculadas com os lançamentos, sem julgar. Mês em andamento se compara com o mesmo período do anterior.
- Lançar pede o mínimo: valor e categoria. O resto tem um padrão: compra com data até hoje entra como paga; conta fixa, parcela e data futura entram como a pagar.
- Marcar como pago é um toque na própria linha, com "Desfazer". Outra data de pagamento fica dentro do lançamento. No celular, o valor dessas linhas desce para a segunda linha, para o nome da conta caber.
- Descrição sugere o que a família já escreveu. A lista se forma sozinha, e o X de cada item exclui dali sem mexer nos lançamentos.
- Barra de gráfico sempre com o valor escrito.

## Evitar

Degradês, vidro fosco, rótulos em maiúsculas acima de títulos, grade de cartões iguais, faixa colorida na borda, emoji como ícone, animação ao abrir a página.

## Técnica

A CSP proíbe scripts e estilos embutidos no HTML. Bibliotecas que injetam `<style>` não funcionam; por isso os diálogos usam `<dialog>` nativo e as barras são elementos comuns.
