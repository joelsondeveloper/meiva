# MEIva: produto

<!-- impeccable:product-schema 1 -->

## Platform

web

## O que é

Um app web em que o microempreendedor individual (MEI) controla o caixa conversando em linguagem natural: "vendi 50 reais de pudim", "paguei 30 de luz", "vendi 40 fiado pra Marta". Um agente de IA anota, consulta e corrige.

## Para quem

Donas e donos de negócios pequenos (barraca, loja de roupa, delivery, fábrica pequena), quase sempre no celular, muitas vezes no meio do atendimento. Muitos têm pouca familiaridade com tecnologia, e parte do público é idosa. Os mais jovens também precisam se sentir em casa.

## Posicionamento

O MEI anota o caixa escrevendo do jeito que fala, numa conversa dentro do app, sem formulário nem planilha: um agente anota, consulta e corrige.

O WhatsApp é um canal futuro para o mesmo agente, mas ainda não existe; o chat no app continua mesmo depois dele. **A interface não imita o WhatsApp** (nem cores, nem bolhas verdes, nem padrões de mensageiro copiados).

## O trabalho de cada tela

| Página | Endereço | A pessoa vem para… |
| --- | --- | --- |
| Página inicial | `/` | dizer em uma tela o que a MEIva faz e entrar com o Google; quem já entrou vai direto para a Conversa |
| Convite | `/convite` | digitar o código do convite (quem veio pelo QR não vê) |
| Antes de começar | `/aceite` | resumo honesto do que o app guarda e aceite dos Termos |
| Termos e Privacidade | `/termos`, `/privacidade` | textos completos, públicos |
| Conversa | `/conversa` | registrar venda, gasto, fiado e recebimento; ver, anular e corrigir o que foi anotado hoje |
| Resumo | `/resumo` | ver quanto tem no caixa, o que entrou e o que saiu |
| Extrato completo | `/extrato` | ver tudo o que entrou e saiu, dia por dia, com busca e filtros, e levar para fora (planilha ou PDF) (função extra: entra pelo Resumo) |
| Fiados | `/fiados` | ver quem deve, quanto, e registrar um pagamento (função extra: aparece quando ligada) |
| Mais ferramentas | `/ferramentas` | ligar e desligar funções, ligar ou desligar as sugestões, rever os primeiros passos e sair |

## Contexto de uso

- Celular na mão, muitas vezes uma mão só, luz do dia ou balcão escuro; anotações curtas e frequentes ao longo do dia.
- No computador, uma consulta mais calma do caixa e dos fiados.
- Next.js 16 (App Router, cacheComponents), TypeScript, Tailwind só com tokens de `src/app/globals.css`, Supabase, Vercel.

## Teste da primeira vez

Alguém que nunca viu o app precisa achar em até 5 segundos:
1. **onde registrar uma venda:** a Conversa abre direto no campo, com três frases de exemplo;
2. **o saldo:** "Hoje R$ …" no topo da Conversa (celular), o painel "Caixa de hoje" (computador) e a aba Resumo;
3. **quem deve:** a aba Fiados, com ícone e nome, para quem vende fiado (ligada nas boas-vindas, numa sugestão ou no Mais).

## Compromissos de marca

- Nome **MEIva**; "MEI" negrito + "va" normal, com o I desenhado como cursor de texto em âmbar; ícone e favicon: o M com o cursor sublinhado ([guia da marca](docs/marca/guia.md)).
- Adjetivos: **parceira, clara, confiável**. Simples não é infantil; moderno não é cheio de efeito.
- Textos em pt-BR, frases curtas, voz ativa, palavras do dia a dia ("venda", "gasto", "fiado", "recebimento"). Erros dizem o que fazer, sem pedir desculpa. Estado vazio convida à ação.

## Evidências disponíveis

- Não há usuários reais, depoimentos nem números de uso. **Nunca inventar** cliente, depoimento, métrica ou selo.
- Dados fictícios de uma doceria (`MEIVA_DADOS_DEMO=1`, só fora de produção) servem para screenshots; nunca usar dados reais.
- Screenshots em `docs/screenshots/`.

## Funções extras

O app começa só com o núcleo (Conversa, saldo, extrato de hoje, Resumo). O resto são funções que a pessoa liga quando precisa: nas boas-vindas, aceitando uma sugestão da MEIva, pedindo no chat ou no menu Mais. A MEIva sugere com moderação (no máximo uma por resposta; duas sugestões ignoradas seguidas pausam até o fim do dia; dois "agora não" bloqueiam por 60 dias) e nunca liga nada sozinha. Pedido explícito sempre liga. Desligar só esconde: nenhum dado é apagado.

## Princípios do produto

1. Um objetivo principal por tela; o resto fica quieto.
2. A pessoa nunca precisa entender de finanças: palavras do balcão, não do contador.
3. Nada acontece no caixa sem a pessoa ver e poder desfazer.
4. Fiado não é dinheiro no caixa até ser pago.
5. Também é peça de portfólio: precisa ser bonito e bem feito mesmo que o negócio não vá para a frente.
6. **Convenção conhecida antes de invenção.** Onde o público já domina a interação, siga o padrão de mercado em comportamento e posição, sem copiar a identidade visual de ninguém: no chat, botão de microfone/enviar no mesmo lugar, separador de data ("Hoje"), tocar para ver ações; no extrato de banco, saldo grande, lista por dia, sinais + e −. Invente só onde a MEIva é própria: o comprovante, a conta em aberto (fiado), a paleta e o tom. Detalhes em [docs/design-system.md](docs/design-system.md#convenção-conhecida-antes-de-invenção).

## Acessibilidade e inclusão

- Corpo de 18px ou mais, entrelinha 1.5 ou mais.
- Contraste 7:1 no texto principal, 4.5:1 nos demais (conferido em `tests/tema.test.ts`).
- Alvos de toque de 48px ou mais; foco sempre visível.
- Nunca só cor: sempre ícone, sinal ou texto.
- `prefers-reduced-motion` respeitado; zoom do navegador liberado.

Detalhes visuais: [DESIGN.md](DESIGN.md) e [docs/design-system.md](docs/design-system.md).
