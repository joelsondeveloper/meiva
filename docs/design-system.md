# Design system da MEIva

Fonte da verdade das cores: `src/app/globals.css`. Este documento explica o porquê e as regras de uso.

## Marca

- **Adjetivos:** parceira, clara, confiável.
- **Equilíbrio:** fácil o bastante para uma pessoa idosa ou iniciante usar sem pedir ajuda, com um toque moderno que não afaste os mais jovens. Simples não é infantil; moderno não é cheio de efeito.
- **Logo (aprovado em 27/11/2026):** o nome "MEIva" com "MEI" negrito e "va" normal, e o **I desenhado como cursor de texto** (serifas retas e curtas) em âmbar. Ícone: o M claro com o traço âmbar do cursor sublinhado, sobre petróleo. As letras são desenhos, não texto digitado. Frase da marca: "O caixa do seu negócio numa conversa." Regras, arquivos, respiro e tamanho mínimo: [docs/marca/guia.md](marca/guia.md). No app: `<Marca>` (`src/components/marca.tsx`, cores `--cor-marca` e `--cor-marca-cursor`) na lateral (24px de altura) e no topo do celular (20px); favicon, ícone e apple-icon em `src/app/`, manifesto em `src/app/manifest.ts`, ícones 192/512 e `og-image.png` em `public/`. O proxy libera só esses arquivos sem login (`ARQUIVOS_PUBLICOS` em `src/proxy.ts`).

## Convenção conhecida antes de invenção

Para interações que o público já domina, a MEIva segue o padrão de mercado em **comportamento e posição**, sem copiar a identidade visual de ninguém (cores, ícones, formas e textos continuam os deste documento). Quem tem pouca familiaridade com tecnologia aprende uma vez, no app que já usa, e reconhece aqui.

| De onde vem | O que seguimos | Como aparece na MEIva |
| --- | --- | --- |
| Apps de conversa | Um botão só no fim do campo, que é microfone com o campo vazio e enviar com texto | Botão redondo de 48px à direita do campo |
| Apps de conversa | Separador de data no meio da lista | Etiqueta "Hoje" entre dois traços, em cima do extrato |
| Apps de conversa e de banco | Tocar no item para ver o que dá para fazer com ele | Toque na linha (ou no "⋯", para quem não conhece o toque) abre a folha de ações |
| Extrato de banco | Saldo em destaque, lista por dia, + e − na frente do valor, a hora em cada linha | "Saldo hoje" no topo, extrato do dia do mais antigo para o mais novo, "Saldo do dia" no fim |
| Apps de e-mail e de banco | Aviso curto embaixo com "Desfazer" depois de uma ação | "Lançamento anulado. Desfazer" por 8 s, logo acima do campo |
| Sistema do celular | Folha de ações que sobe de baixo; no computador, janela no meio | `<dialog>` modal nativo |

**Onde a MEIva inventa:** o comprovante da anotação, a conta em aberto (fiado, em azul e fora do saldo, com o selo "a receber"), a paleta petróleo e âmbar, e o tom de balcão dos textos. Antes de inventar uma interação nova, a pergunta é: o público já tem um jeito de fazer isso em outro app que usa todo dia?

## Cores (paleta A, "Petróleo e Âmbar")

| Token | Claro | Escuro | Papel |
| --- | --- | --- | --- |
| `fundo` | `#f2f4f2` | `#131a19` | fundo da página: "papel de caixa", off-white frio puxado para o petróleo |
| `superficie` | `#fdfdfb` | `#1b2422` | comprovante, barras, campos |
| `texto` | `#1b2422` | `#edf0ee` | texto principal (14,6:1 e 15,4:1), quase preto e esverdeado, não `#000` |
| `texto-suave` | `#4a5552` | `#a9b4b0` | legendas e apoio (7,1:1 e 8,3:1) |
| `primaria` | `#0d5c57` | `#5cc2b7` | **petróleo**: marca, navegação, aba ativa, links, bolha do usuário |
| `heroi` / `sobre-heroi` | `#0d5c57` / `#ffffff` | `#0f3f3b` / `#edf0ee` | bloco "Dinheiro no caixa" do Resumo (7,8:1 e 10,2:1) |
| `acento` | `#f2b134` | `#f2b134` | **âmbar**: botão principal de cada tela, com texto escuro (8,4:1); na marca, o I do nome e o traço do ícone (ver abaixo) |
| `entrada` | `#1d7343` | `#63c98d` | dinheiro que entrou |
| `saida` | `#b0382a` | `#f2907f` | dinheiro que saiu (tijolo suave, não vermelho de alarme) |
| `fiado` | `#2d5b9a` | `#8fb5ee` | a receber; azul, para não competir com o âmbar do botão |
| `veu` | `#0c1514` | `#000000` | véu atrás da folha de ações, sempre com opacidade (`bg-veu/50`); não é cor de texto |

Também existem as variações `-forte` (hover), `-suave` (fundos de ícone e de blocos), `borda`, `borda-forte` (3:1, contorno de campo), `foco` e `erro`.

**Por que estas cores.** Em finanças, o verde-azulado passa calma e estabilidade sem cair no azul de banco genérico. O âmbar é quente e chama a ação sem a urgência do vermelho. As cores de entrada, saída e fiado são separadas da marca: assim, "verde" significa sempre "entrou dinheiro".

**Regras.**
- Uma cor nunca vem sozinha: sempre com ícone, sinal (+/−) ou texto.
- O âmbar aparece em três lugares e só neles: o **botão principal** (um por tela), o **I do nome** e o **traço do ícone**. Nada de âmbar decorativo.
- Na marca, o tom do âmbar muda com o fundo para manter o contraste: **âmbar-tinta `#8f5d00`** no claro (5,1:1), **âmbar-claro `#f5c04f`** sobre petróleo (4,7:1), **âmbar `#f2b134`** no escuro (9,3:1). Essas duas variações são só da marca, não do botão.
- O fiado não tem sinal "+": ele ainda não entrou no caixa. Ganha o selo "a receber".
- O texto principal tem 7:1 ou mais, e os demais textos 4,5:1 ou mais, nos dois temas. `tests/tema.test.ts` confere isso.
- Sem gradiente, sem sombra decorativa, sem brilho.

## Tipografia

- **Texto:** [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/), do Braille Institute, desenhada para baixa visão (I, l e 1 diferentes). Pesos 400 e 700.
- **Valores em reais:** [Lexend](https://fonts.google.com/specimen/Lexend), pesos 400 e 700, só nos números de dinheiro (`<Valor>`, `--fonte-valor`). Escolhida pelo dono do produto em 26/11/2026 para testar com pessoas reais: o zero sem corte é mais familiar que o zero cortado da Atkinson.
- **Números dentro de frases** ("50 reais", "30 de luz", nos chips de exemplo, nas mensagens e nas descrições do comprovante): também na Lexend, sem o zero cortado, pelo componente `<TextoComNumeros>` (classe `numero`). O resto da frase continua na Atkinson.
- **Algarismos:** a Lexend servida pelo Google Fonts **não tem algarismos tabulares** (features: `ccmp dnom frac liga locl numr`; medido: "1111" = 89,8px e "8888" = 95,8px em 40px). A classe `valor` mantém `tabular-nums` para o caso de voltar à Atkinson. Na prática, valores alinhados à direita com centavos iguais alinham pela vírgula; só a parte inteira varia de largura.
- **Escala em rem.** O tamanho da raiz é `calc(100% × --escala-texto)` (`globals.css`); `--escala-texto` vale 1 por padrão. Todo tamanho de letra, espaçamento e alvo de toque está em rem, então trocar a escala (os presets de tamanho de letra da próxima tela de configurações) aumenta ou diminui tudo junto. Os 100% respeitam o tamanho de letra escolhido no navegador. Media queries em rem não mudam com a escala.
- **Escala** (na escala 1; o corpo nunca fica abaixo de 18px e nada fica abaixo de 16px):

| Classe | Antes (26/11) | Agora (27/11) | Uso |
| --- | --- | --- | --- |
| `text-base` | 18px / 1.55 | 18px / 1.55 | corpo, legendas, campo, chips de exemplo |
| `text-lg` | 20px / 1.5 | 20px / 1.5 | botões, rótulos de destaque |
| `text-xl` | 22px / 1.45 | 22px / 1.45 | títulos de bloco |
| `text-2xl` | 26px / 1.4 | 24px / 1.35 | nome da pessoa no Fiados, marca no celular |
| `text-3xl` | 32px / 1.25 | 28px / 1.25 | título da página (celular e computador), valor do "Caixa de hoje" |
| `text-4xl` | 40px / 1.2 | 34px / 1.2 | valores secundários do Resumo |
| `text-5xl` | 48px / 1.15 | 42px / 1.15 | o número principal da tela (48px no Resumo do computador) |

**Por que reduzir (27/11/2026).** No celular, o título de 32px, o saldo de 40px no painel e os chips de 20px com 56px de altura competiam com a conversa, que é o que importa. Os degraus de cima desceram; o corpo continua em 18px. Outras reduções: chips de exemplo em `text-base`, 48px de altura e 8px entre eles; título da página em `text-3xl` também no computador (antes `text-4xl`); descrição da página em `text-base`; cabeçalhos com menos respiro em cima e embaixo. Comparação em `docs/screenshots/escala/` (antes × depois, 320/360/390 e 1280px, claro e escuro).

Pisos que continuam valendo: corpo e campos ≥ 16px, entrelinha do corpo ≥ 1.5, contraste ≥ 4.5:1 (`tests/tema.test.ts`), alvos de toque ≥ 44px (48px nas ações principais).

- Frases em caixa normal. Nada de CAIXA ALTA, eyebrow acima de título ou palavra destacada no meio do título.

## Layout

- **Abas:** Conversa, Resumo, as funções que a pessoa ligou (Fiados, ...) e **Mais**, sempre nessa ordem fixa (`ORDEM_DAS_ABAS` em `src/lib/habilidades/catalogo.ts`). Uma aba ligada entra sempre no mesmo lugar e nunca troca de posição; "Mais" é sempre a última. Uma aba que acabou de aparecer ganha o selo **Novo** (petróleo cheio, nunca âmbar; 16px, negrito, `rounded-selo`) até a pessoa abrir uma vez; o leitor de tela ouve "(novo)".
- **Celular:** uma coluna, barra de abas fixa embaixo, com ícone e rótulo sempre visíveis. A aba atual muda de **cor e forma** (pílula preenchida + negrito). Com o teclado aberto, a barra sai.
- **Computador (≥ 1024px):** barra lateral à esquerda com a marca no topo, as mesmas abas e "Mais" separado no pé. O conteúdo vai até 1200px, alinhado à esquerda. Na Conversa, o painel "Caixa de hoje" fica ao lado.
- **Cada página:** título grande, uma frase dizendo para que serve e no máximo um botão principal.
- **Ousadia num lugar só por tela:** na Conversa, o comprovante; no Resumo, o bloco petróleo cheio com "Dinheiro no caixa"; nos Fiados, o bloco com a faixa azul da conta em aberto. O resto fica quieto.
- **Hierarquia sem cartões iguais:** um bloco de destaque por tela; listas são linhas com divisória direto no fundo.
- **Fiados no computador:** sem ninguém escolhido, o detalhe abre na maior dívida.
- **Alvos de toque:** 48px ou mais (`min-h-12`); botões principais com 56px (`min-h-14`), exceto o botão redondo do campo de escrita (48px, ao lado de um campo de 48px).

## Campo de escrita (Conversa)

- **Campo arredondado** (`rounded-[1.5rem]`), multilinha: começa com 1 linha (48px, a altura do botão), cresce até 4 linhas e depois rola por dentro. Fonte de 18px (nunca abaixo de 16px, senão o iOS dá zoom ao focar).
- **Um botão só**, redondo, de 48px, sempre no mesmo lugar:

| Estado | Botão | Rótulo (aria-label) |
| --- | --- | --- |
| Campo vazio | microfone, contorno petróleo | "Gravar áudio" |
| Com texto | enviar, âmbar cheio (o botão principal da tela) | "Enviar mensagem" |
| Gravando | quadrado + "Parar", petróleo cheio (o "Parar" escrito some abaixo de 360px) | "Parar gravação" |

- Nunca fica "desabilitado apagado": vazio ele já é o microfone. Enquanto espera (permissão, transcrição, resposta), mantém a cor e avisa com `aria-busy` e o cursor de espera.
- **Gravando:** o campo mostra "Gravando… 0:12" no lugar do texto (ponto pulsando + texto) e, nos últimos 10 s, "Termina sozinho em X s". O texto já escrito não se perde.
- **Erros do microfone** e o pedido de permissão aparecem logo acima do campo.
- **Enter:** no computador envia (Shift+Enter quebra a linha); no celular (`pointer: coarse`) Enter quebra a linha e o envio é só pelo botão.
- **Teclado aberto** (campo com foco, no celular): a barra de abas sai e o campo passa a respeitar `env(safe-area-inset-bottom)` sozinho (`--folga-campo`).
- Sem verde de mensageiro e sem rabinho de balão: só os tokens deste documento.

## Cobrar pelo WhatsApp (Fiados)

- Na conta de cada pessoa, abaixo de "Registrar pagamento", só quando falta receber mais de R$ 0,00. Botão secundário (contorno), 56px, ícone genérico de mensagem + "Cobrar pelo WhatsApp". Sem logo e sem o verde do WhatsApp: o nome aparece só no texto.
- Abre uma folha (`<dialog>` modal): no celular sobe de baixo; a partir de 640px fica no centro. Esc, "Fechar" e toque no fundo fecham e o foco volta ao botão.
- Dentro: a mensagem pronta numa caixa editável (3 a 6 linhas, depois rola), "Sua chave Pix (opcional)" e três ações. "Abrir WhatsApp" é petróleo cheio (o âmbar continua sendo só o "Registrar pagamento" da tela); "Copiar texto" e "Fechar" têm contorno.
- O texto sai de `src/lib/fiados/cobranca.ts` (função pura, com testes). O link é `https://wa.me/?text=…` sem número: a pessoa escolhe o contato no WhatsApp. Nada é gravado, nenhum telefone é guardado; a chave Pix fica só no `localStorage` do aparelho.
- Screenshots em `docs/screenshots/cobrar-whatsapp/`.

## Extrato de hoje e ações (Conversa)

- **Quando aparece:** se houver anotações hoje (mesmo anuladas), a Conversa mostra o extrato do dia em cima, antes das mensagens da conversa. Sem nada hoje e sem conversa, ficam as boas-vindas com os exemplos.
- **Linha:** ícone da categoria, o que foi (negrito), "hora · como" (`08:12 · Venda no Pix`), e à direita o valor com sinal + ou − na cor da categoria. Fiado em azul, sem sinal, com o selo "a receber" (fora do saldo). Embaixo do valor, o botão "⋯" (48×48px, `aria-label="Ações: pudim, R$ 50,00, às 08:12"`). Ele fica embaixo, e não numa coluna à direita, para a descrição não espremer em 320px. No fim: "Saldo do dia".
- **Toque:** a linha inteira abre a folha de ações; o "⋯" faz o mesmo e é o caminho para teclado e leitor de tela.
- **Folha de ações:** título com a hora ("Anotado às 08:12"), a linha em destaque e dois botões de 56px: **Corrigir** (lápis) e **Anular** (círculo cortado, em tijolo). Fecha com Esc, com o X ou tocando fora, e devolve o foco a quem abriu.
- **Anular:** pede confirmação ("Anular esta anotação?", com o que muda no caixa e nos fiados) e um botão cheio em tijolo "Sim, anular". Depois, o aviso "Lançamento anulado." com **Desfazer**, por 8 s (o tempo para enquanto o dedo, o mouse ou o foco estão nele), anunciado por `aria-live`.
- **Anulado:** fica na lista, riscado e em cinza, com a etiqueta "Anulado" (selo de contorno) e o botão **Restaurar**. Não conta no saldo, no "dinheiro no caixa" nem nos fiados.
- **Corrigir:** formulário com valor (com "R$" na frente, teclado numérico, aceita "49,90", "49.90" e "1.234,56"), "O que foi" e a forma de pagamento em botões (nada de menu suspenso), já preenchidos. Para venda fiado e pagamento de fiado, aparece a pessoa. Salvar anula o antigo e cria o novo (o antigo continua na lista, riscado); o aviso "Lançamento corrigido." tem **Desfazer**.
- **Palavra "lançamento":** a regra de Textos evita "lançamento" na tela, mas os avisos "Lançamento anulado/corrigido/restaurado" usam a palavra por pedido do dono do produto (29/11/2026). No resto (títulos, erros) a tela diz "anotação".

## Extrato completo (`/extrato`, função extra)

Segue o extrato de banco: saldo grande no topo, lista por dia, + e − na frente do valor, filtros em cima da lista.

- **Sem aba própria:** cinco abas não cabem em 320px. Entra-se pelo Resumo ("Ver todas as movimentações"), por um botão que a MEIva manda no chat ("Ver no extrato") ou pelo endereço. Em `/extrato` a aba Resumo fica marcada. Desligado, o Resumo mostra um convite discreto ("Quer ver tudo, dia por dia, com busca e filtros?" e o link "Ligar o Extrato completo").
- **Topo:** "Dinheiro no caixa agora" (saldo acumulado, o mesmo do Resumo).
- **Filtros em botões grandes** (48px, `aria-pressed`, ✓ quando escolhido, nunca só cor), sem menu suspenso: Período (Hoje, 7 dias, Este mês, Mês passado, Escolher datas), Tipo (Tudo, Entrou, Saiu) e Forma (Pix, Dinheiro, Cartão, Fiado, Sem forma; pode marcar mais de uma). O padrão é "Este mês". O estado fica na URL (voltar do navegador, link da MEIva e "abrir de novo" dão na mesma tela). "Limpar filtros" aparece quando há algum filtro.
- **Celular:** a busca fica sempre à vista; Período, Tipo e Forma ficam atrás do botão **Filtros** (`aria-expanded`, "(2 marcados)"), com uma linha que diz o que está valendo ("Este mês · Tudo · Todas as formas"). Assim a lista aparece logo, como nos apps de banco. No computador os filtros ficam abertos numa coluna à esquerda.
- **Totais do período:** quantas anotações, Entrou, Saiu, Saldo do período e, à parte, "Vendido fiado … a receber" (fora do saldo).
- **Lista:** cabeçalho por dia com a data por extenso ("Quinta-feira, 3 de dezembro de 2026") e o saldo do dia; as linhas e a folha de ações são as mesmas do extrato de hoje (Corrigir, Anular, Restaurar, Desfazer). Do mais novo para o mais antigo. "Carregar mais" traz os dias seguintes (dias inteiros, nunca corta um dia ao meio). Fim: "Isso é tudo neste período."
- **Vazio:** com filtro, "Nada encontrado com esses filtros" e Limpar filtros; sem filtro, "Nada anotado neste período" e "Ir para a Conversa".
- **Levar para fora:** "Baixar planilha (CSV)" (separador `;`, BOM para o Excel ler os acentos, valores com vírgula, anuladas com a Situação) e "Imprimir ou salvar PDF" (`/extrato/imprimir`: página limpa, sem abas nem botões, com os mesmos filtros; o botão âmbar chama a impressão do navegador).
- Screenshots em `docs/screenshots/extrato/`.

## Funções extras, boas-vindas e menu Mais

Algumas telas são **funções extras** (no código, "habilidades"; na tela, nunca "módulo", "skill", "feature" nem "habilidade"): começam escondidas e a pessoa liga quando precisa. A primeira é **Fiados**. O núcleo (Conversa, saldo, extrato de hoje, Resumo) nunca desliga. Desligar só esconde a tela: os dados ficam e as regras de dinheiro não mudam.

- **Boas-vindas (primeiro acesso, na Conversa):** mensagens fixas do app, no mesmo visual da conversa (MEIva sem bolha, a pessoa com bolha), um passo por vez: apresentação [Entendi] → "Como você se chama?" (campo de baixo) → "O que você vende?" [Roupas] [Comida] [Outra coisa] ou o campo → "Você costuma vender fiado?" [Sim] [Às vezes] [Não] → convite para testar com um exemplo tocável. Sim/Às vezes ligam os Fiados e a frase diz onde a aba apareceu ("aqui embaixo" no celular, "na barra da esquerda" no computador). **Pular** no topo, sempre. Retoma do passo onde parou (o passo fica no banco) e nunca repete o que já foi respondido. Termina na primeira anotação ou no Pular.
- **Cartão de sugestão (no chat):** quando a conversa mostra uma necessidade, a MEIva pergunta numa frase e embaixo vem um cartão com o nome da função, o que ela faz e [Sim, quero] (petróleo cheio) [Agora não] (contorno). Nunca liga sozinha. Depois da resposta, os botões dão lugar a "Você ligou Fiados." ou "Você respondeu: agora não.". No máximo um cartão por resposta.
- **Cartão de funções ("o que mais você faz?"):** todas as funções prontas, cada uma com Ligada/Desligada (ícone + texto, nunca só cor) e o botão Ligar ou Desligar. Não é sugestão: aparece mesmo com as sugestões desligadas.
- **Desligar pede confirmação ali mesmo:** "Vou esconder os Fiados. Os registros ficam guardados." [Sim, esconder] [Cancelar]. O foco vai para a frase e volta ao botão depois.
- **Rota de função desligada** (ex.: `/fiados`): não quebra. Bloco com "Os Fiados estão desligados", o que a função faz, "Nada foi apagado" e o botão principal da tela, âmbar: **Ligar**.
- **Marcos (Primeiros passos):** cartão discreto no topo da Conversa, só depois das boas-vindas: três passos que se marcam sozinhos (anotar uma venda, anotar um gasto, perguntar sobre o caixa), com "1 de 3", ícone de feito/falta (nunca só cor) e "Esconder". Completo: uma frase simples e "Fechar". Sem confete, pontos ou medalhas. Quem já usava o app antes começa com o cartão escondido.
- **Mais ferramentas (`/ferramentas`):** Funções (lista com Ligar/Desligar), **Sugestões da MEIva** (interruptor `role="switch"` com o estado escrito ao lado: "Ligadas"/"Desligadas"), Seus primeiros passos ("Ver meus marcos" mostra o cartão de novo e leva à Conversa) e Sair.
- Screenshots em `docs/screenshots/habilidades/` (320, 390 e 1280px, claro e escuro).

## Antes de usar: página inicial, convite e aceite

A entrada é curta: página inicial → Google → (convite) → aceite → conversa. Sem carrossel e sem pedir permissão de nada aqui.

- **Página inicial (`/`, pública):** uma tela só. Ícone do app **em cima** do nome (nunca lado a lado: guia da marca), a frase da marca como título, três linhas com ícone, o selo "Grátis durante o teste", "Entrar com Google" em âmbar, "Precisa de ajuda? Fale no WhatsApp" e, no rodapé, Termos e Privacidade. No computador, a apresentação fica à esquerda e a entrada num bloco à direita. Com sessão, o servidor manda direto para a Conversa.
- **Dentro do WhatsApp, Instagram etc.:** antes do botão do Google, o bloco "Para entrar, abra no navegador" com dois passos, o desenho dos três pontinhos como a pessoa vê no celular dela (em pé no Android, deitados no iPhone) e "Copiar link". Aí o âmbar é do "Copiar link", e o Google fica neutro. Se a cópia falhar, o link aparece num campo, já selecionado.
- **Abertura:** o ícone grande sobre petróleo, com o traço piscando. Só no primeiro acesso do aparelho; ver Movimento.
- **Convite (`/convite`):** título "Digite o código do convite", campo de 64px com letras de 24px em negrito e maiúsculas, que aceita colar o código ou o link inteiro. Erro em caixa com `role="alert"`, ligado ao campo, e o texto digitado continua lá. Embaixo, "Não tenho código: fale comigo no WhatsApp" e a conta que entrou, com Sair (quem entrou com a conta errada precisa de saída).
- **Aceite (`/aceite`):** "Antes de começar", cinco itens com ícone, os links dos textos completos e a caixa **sempre desmarcada**, com a linha inteira tocável. "Continuar" fica sem cor até marcar, mas continua alcançável (`aria-disabled`), com "Marque a caixa acima para continuar." embaixo; tocar nele antes da hora leva o foco para a caixa. Ler os textos e voltar mantém a caixa como estava. Quando a versão muda, o título vira "Os termos mudaram" e "O que mudou" vem primeiro.
- **Termos e Privacidade:** uma coluna de leitura (até 672px), versão e data no topo, "Voltar" em cima e embaixo, que leva para a tela de onde a pessoa veio.
- Screenshots em `docs/screenshots/entrada/` (320, 390 e 1280px, claro e escuro).

## Microfone e instalar: pedir na hora certa

Nenhuma permissão é pedida ao abrir o app. Cada pedido vem depois de um toque, com a explicação antes.

- **Folha "Usar o microfone":** no primeiro toque no microfone do aparelho, antes do pedido do sistema, com [Continuar] (âmbar) e [Agora não]. Uma vez só por aparelho, qualquer que seja a resposta. Não aparece se a permissão já foi dada ou negada, porque aí o sistema não pergunta.
- **Microfone negado ou não encontrado:** uma frase acima do campo, "Você também pode escrever", e o link "Como liberar o microfone", que abre o passo a passo do aparelho da pessoa (Android, iPhone ou computador).
- **Cartão "Quer a MEIva na tela inicial?":** no fim da conversa, só no celular e só depois da primeira venda anotada. Espera se houver outra pergunta na tela. Depois da resposta, uma frase fica no lugar dos botões. Volta no máximo uma vez, 3 dias depois. Ver o passo a passo conta como resposta.
- **Mais > "Colocar na tela inicial":** sempre lá, menos quando a MEIva foi aberta pelo ícone. No Android, "Instalar" quando o navegador oferece o pedido; senão, e no iPhone, "Ver como".
- **Passo a passo:** um toque por linha, com o desenho do botão que a pessoa vai procurar. Os nomes dos menus mudam com as versões: confira de tempos em tempos.
- **Notificações:** ainda não são pedidas. Plano em [notificacoes.md](notificacoes.md).
- Folhas novas usam `<Folha>` (`src/components/folha.tsx`).
- Screenshots em `docs/screenshots/permissoes-instalar/`.

## Entrar e sair

- **Para que serve agora:** quem saiu, quem teve erro no Google e quem abriu uma página sem estar logado. Quem chega pela primeira vez entra pela página inicial. Também mostra o aviso do navegador embutido, a ajuda e os textos legais.

- **Tela `/entrar`:** uma coluna estreita no meio (até 448px), a marca em cima (32px de altura), a frase da marca e um bloco de superfície com o formulário. Sem barra de abas.
- **No beta (só Google):** título "Entrar", uma frase, e "Continuar com Google" como **botão principal da tela** (âmbar, 56px), com um "G" em traço na cor do texto (sem as cores da marca Google). Embaixo, "A MEIva está em teste: para usar, você precisa de um código de convite."
- **Com o código por e-mail ligado (`MEIVA_LOGIN_EMAIL`):** primeiro passo com "Seu e-mail" (`type=email`, `inputmode=email`, `autocomplete=email`) e "Receber código" em âmbar; "ou" entre dois traços; "Continuar com Google" com contorno, neutro. Segundo passo: "Digite o código", o e-mail em negrito, um campo só para os 6 números (`inputmode=numeric`, `autocomplete="one-time-code"`, aceita colar com espaço ou texto junto, entra sozinho ao completar 6), "Entrar" em âmbar, "Pedir outro código" com espera de 60 s visível ("Pedir outro código em 0:42") e "Trocar o e-mail".
- **Mensagens:** "Enviamos um código de 6 dígitos para seu e-mail." · "Código errado ou vencido. Peça um novo." · "Este e-mail ainda não foi liberado para o teste." (igual para qualquer e-mail fora da lista) · "Muitas tentativas seguidas. Espere um minuto e tente de novo." Erros em caixa com borda de erro e `role="alert"`; ao trocar de passo, o foco vai para o campo do código ou para o título.
- **Sair:** no fim da tela **Mais ferramentas** (`/ferramentas`), com ícone de porta e a palavra "Sair", 48px. Saiu do topo do Resumo e dos Fiados e do pé da barra lateral: um lugar só, igual no celular e no computador. Sair limpa a conversa da aba e a chave Pix do aparelho.
- Screenshots em `docs/screenshots/login/`.

## Movimento

O movimento só aparece em resposta a uma ação da pessoa e dura pouco.

| O quê | Anima? | Como |
| --- | --- | --- |
| Abertura (primeiro acesso do aparelho) | sim | o traço do ícone pisca como o cursor do sistema: 530ms aceso, 530ms apagado, sem transição. Sai em 150ms assim que a página está pronta; o teto de 1 s é do CSS e vale mesmo sem JavaScript. Com reduced-motion, ou sem localStorage, não aparece |
| Mensagem entrando | sim | aparece e sobe 6px, 180ms, ease-out forte (`animate-entrar`) |
| Lançamento entrando (comprovante) | sim | as linhas entram uma depois da outra, 50ms entre elas |
| Desfazer | sim | a linha fica cinza e riscada, transição de cor de 200ms |
| Folha de ações | sim | sobe 24px e aparece, 200ms, ease-out forte (`animate-subir-folha`); só aparece com reduced-motion |
| Aviso "Desfazer" | sim | entra como as mensagens (`animate-entrar`); some sozinho depois de 8 s, sem animação de saída |
| Apertar botão | sim | `scale(0.97–0.99)` por 150ms |
| Trocar de aba | só o traço | a página troca na hora; o traço da aba cresce em 200ms |
| Abrir pessoa no Fiados | sim | o detalhe entra com `animate-entrar` |
| Abrir a folha "Cobrar pelo WhatsApp" | sim | o conteúdo entra com `animate-entrar`; só fade com reduced-motion |
| Trocar período no Resumo | sim | as barras mudam de escala (transform) em 250ms, ease-in-out |
| Esperando resposta | sim | três pontos pulsando (trabalho em andamento) |
| Gravando áudio | sim | ponto pulsando devagar (opacidade, 1,2s) ao lado de "Gravando 0:07"; parado com reduced-motion |
| Botão do campo (microfone ↔ enviar ↔ parar) | sim | cor e ícone trocam em 150ms ease-out (fade + escala de 0.8 para 1); só fade e cor com reduced-motion |
| Qualquer coisa decorativa ou contínua | não | — |

`prefers-reduced-motion: reduce`: sai o que desloca ou escala (subir, apertar, barras, traço da aba); ficam fade e troca de cor, que mostram o que mudou (`globals.css`).

O traço do ícone piscando na abertura é a animação da marca. Pintar de âmbar o cursor do campo vazio (`caret-color`) segue só como proposta, no [guia da marca](marca/guia.md#animação-do-cursor).

## Textos

- Português do Brasil, frases curtas, voz ativa.
- Palavras do dia a dia: **venda, gasto, fiado, recebimento, caixa inicial, retirada pessoal**. Nunca "lançamento", "natureza" ou "despesa" na tela.
- Erros dizem o que aconteceu e o que fazer, sem pedir desculpa.
- Estado vazio é um convite ("Ninguém está devendo. Que bom!").

## Revisão com o UI/UX Pro Max (26/11/2026)

Comparação da identidade atual com o que a base do UI/UX Pro Max recomenda para "finanças de pequeno negócio, acessível, público idoso". Aprovado com a direção B em 26/11/2026 e aplicado na branch `feat/ui-refino`.

### O que a base recomenda e o que fazemos com isso

| Tema | Recomendação da base | MEIva hoje | Decisão |
| --- | --- | --- | --- |
| Estilo | "Accessible & Ethical": contraste alto, texto 16px+, foco de 3–4px, reduced-motion | Corpo 18px, texto principal 7:1, foco de 3px | **Fica.** Já passamos do mínimo recomendado. |
| Tipografia | Atkinson Hyperlegible para títulos e corpo | Atkinson Hyperlegible **Next** (mais pesos, algarismos tabulares) | **Fica.** É exatamente a recomendação, numa versão mais nova. |
| Cor de marca | Azul de confiança (`#0369A1`) ou marinho de banco (`#0F172A`) | Petróleo `#0d5c57` | **Fica o petróleo.** O azul da base é o de qualquer banco, e o azul já tem papel aqui (fiado). O petróleo dá 7,2:1 sobre o fundo (o azul sugerido dá ~5,9:1) e continua "calmo + estável" sem ser genérico. |
| CTA | Uma cor de destaque só no CTA (a base sugere verde `#16A34A`) | Âmbar só no botão principal | **Fica o âmbar.** Verde aqui significa "entrou dinheiro"; usar verde no botão misturaria os significados. Âmbar com texto escuro dá 8,4:1. |
| Estilo de app de finanças pessoais | Glassmorphism + modo escuro OLED | Superfícies chapadas, sem sombra | **Rejeitado.** Vidro e desfoque baixam o contraste e confundem quem enxerga pouco. |
| Ícones | Uma família, um traço, tamanhos por token, ícone decorativo com `aria-hidden` | Ícones próprios em traço, 20 e 24px | **Ajustar:** fixar dois tamanhos (`size-5` em linha, `size-6` na navegação) e um traço de 2px. |
| Toque | Retorno ao toque em 80–150ms sem mexer no layout | `scale(0.97–0.99)` em 150ms | **Fica.** |

### Ajustes pontuais propostos

1. **Fundo um pouco mais frio.** `#f6f5f1` → `#f2f4f2` (claro). O creme quente é o fundo mais repetido em telas geradas por IA; puxar um fio de verde-petróleo casa o fundo com a marca. Contraste conferido: texto 14,4:1; texto-suave 7,0:1; petróleo 7,1:1; entrada 5,3:1; saída 5,5:1; fiado 6,2:1.
2. **Valor em reais com hierarquia.** No número grande, o "R$" fica menor e em peso normal, alinhado pela base; os centavos continuam do mesmo tamanho (ninguém precisa adivinhar o valor).
3. **Linhas sem o círculo pastel.** O ícone em círculo colorido é o padrão de qualquer app de finanças. Proposta: ícone direto na cor da categoria, alinhado ao texto, e o valor com sinal. Menos ruído, mesma informação (ícone + sinal + texto).
4. **Raios por hierarquia, não um raio para tudo.** Bloco principal 24px, blocos de apoio 16px, controles 14px, selo 8px.
5. **Menos cartão.** Listas (Últimas anotações, histórico do fiado) viram linhas com divisória direto no fundo; contorno só onde agrupa algo que a pessoa usa junto.
6. **Comprovante da anotação.** A resposta do agente que anota algo ganha um rodapé "Caixa de hoje agora: R$ …", mostrando o efeito no saldo (ver o plano em `docs/reformulacao.md`).

### Zero cortado nos valores

A Atkinson Hyperlegible Next desenha o zero cortado, e a versão do Google Fonts não traz um zero alternativo (só `ccmp frac locl pnum tnum`). Decisão de 26/11/2026: **Lexend só nos valores em reais**, via `--fonte-valor` (`globals.css`) e `next/font` (`layout.tsx`). Comparação em `docs/direcoes/zero.png`. Para voltar ao zero cortado, basta `--fonte-valor: var(--font-sans)`. `tests/tema.test.ts` confere a ligação.

Conferido em 320, 390 e 1280px (claro e escuro): nenhum valor estoura nem corta (script do Playwright mede a largura da página e de cada `.valor`).

### Fonte sem pulo

O `next/font` não gera a fonte de reserva com medidas para a Atkinson Next. Ela foi declarada à mão (`Atkinson Reserva Arial` e `Atkinson Reserva Roboto`), com `size-adjust` medido no texto do app e `ascent/descent-override` tirados da fonte (984/316). A altura de linha da reserva fica igual à da Atkinson (conferido no navegador: 130px contra 112px do Arial puro, em 100px).
