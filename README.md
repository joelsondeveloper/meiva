# MEIva

O caixa da loja numa conversa. A MEIva é um app web para o microempreendedor
individual (MEI) do comércio, pensado para o celular: a pessoa escreve do jeito
que fala, como no WhatsApp, e um agente de IA registra, consulta e corrige os
lançamentos de caixa.

> "vendi 3 blusas a 50 no pix" → entrada de R$ 150,00 no Pix
> "paguei 120 de fornecedor" → saída de R$ 120,00
> "a Marta levou 2 blusas fiado" → venda fiado (fica em "a receber", fora do saldo)
> "coloquei 200 de troco no caixa" → caixa inicial (aporte): entra no saldo, mas não é venda
> "quanto a Marta me deve?" → só consulta, não registra nada

Quando falta informação (ex.: "vendi uma saia"), a MEIva pergunta antes de
salvar, e a resposta seguinte ("80") chega com o contexto da conversa. Cada
registro tem um botão **Desfazer**. O topo da tela mostra o saldo do dia; ao
tocar, aparecem o saldo acumulado, quem está devendo e a lista do dia.

Também dá para **falar**: o botão de microfone ao lado do campo grava até 1
minuto, e o que foi dito aparece escrito no campo para a pessoa conferir,
corrigir e tocar em Enviar. Nada é registrado direto do áudio.

## Stack

- [Next.js](https://nextjs.org) 16 (App Router, TypeScript) e Tailwind CSS 4
- [OpenRouter](https://openrouter.ai) via SDK `openai` (modelo de linguagem)
- [Zod](https://zod.dev) (valida a resposta da IA e as entradas da API)
- [Supabase](https://supabase.com) (Postgres)
- [Vitest](https://vitest.dev) (testes)

## Como rodar

Requisitos: Node.js 20 ou superior, npm e git.

```powershell
npm install
Copy-Item .env.example .env.local   # no Linux/macOS: cp .env.example .env.local
```

Preencha o `.env.local` (ele está no `.gitignore` e **nunca** deve ser commitado):

| Variável | Onde obter | Usada em |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | openrouter.ai → Keys | servidor |
| `OPENROUTER_MODEL` | openrouter.ai → Models (id do modelo) | servidor |
| `OPENROUTER_MODEL_TRANSCRICAO` | opcional; padrão `openai/whisper-large-v3-turbo` | servidor (áudio → texto) |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API | servidor, proxy e navegador |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API | login e todos os dados da pessoa (com o RLS valendo) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API | **só servidor** (ignora o RLS): convidados, cota diária e zerar/apagar a própria conta |
| `MEIVA_CONTROLADOR_NOME` / `MEIVA_CONTATO_EMAIL` / `NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA` | você define ([docs/auth/configuracao.md](docs/auth/configuracao.md)) | Termos, Privacidade e links de ajuda. Públicos nas telas |
| `MEIVA_LIMITE_MENSAGENS_DIA` / `MEIVA_LIMITE_AUDIOS_DIA` | opcional; padrão 200 / 30 | cota diária por pessoa |
| `MEIVA_LOGIN_EMAIL` | opcional; padrão desligado | `1` liga a entrada por código no e-mail (precisa de SMTP) |

Rode as migrations de `supabase/migrations/` em ordem no seu projeto Supabase
(SQL Editor ou `supabase db push`). A `0004` só depois que o código com login
estiver no ar (ordem completa e passos do Google em
[docs/auth/configuracao.md](docs/auth/configuracao.md)). A `0005` (funções
extras: perfil, funções ligadas e registro de sugestões) liga os Fiados de quem
já tem fiado e marca as boas-vindas como feitas para quem já anotou algo;
confira com `supabase/tests/habilidades.sql` (roda numa transação e desfaz
tudo no fim). A `0007` (somas no banco: saldo, Resumo, extrato e fiados) é
**obrigatória antes do deploy** do código que a usa; confira com
`supabase/tests/somas.sql`. A `0012` (convite por código e aceite dos termos)
também vem **antes do deploy**; confira com `supabase/tests/convite.sql` e
`supabase/tests/rls.sql`. A `0013` (MEI em dia e Contas do mês: parâmetros
legais por ano, CNPJ opcional, contas e pagamentos) também vem **antes do
deploy**; confira com `supabase/tests/mei-contas.sql`. Os valores legais de cada
ano ficam na tabela `parametros_mei`: cadastre o ano novo em janeiro
([docs/mei/parametros.md](docs/mei/parametros.md)). Depois, suba o app:

```powershell
npm run dev   # http://localhost:3000
```

Na Vercel, cadastre as mesmas variáveis em Project Settings → Environment
Variables (Preview e Production). Cada MEI entra com a própria conta Google, usa
um código de convite (ou já está na tabela `convidados`), aceita os Termos e vê só
o próprio caixa.

## Arquitetura

```
chat (navegador)
  │  POST /api/interpret { mensagens }   (últimas 10)
  ▼
proxy.ts (sessão) ─▶ rate limit ─▶ agente (LLM via OpenRouter, function calling)
                                     │  chama ferramentas; argumentos validados pelo Zod
                                     ▼
                                  ferramentas ─▶ repository ─▶ Supabase (Postgres)
  ◀── { resposta, resumo, lancamentosCriados } ─────────────────────┘
```

- **Chat** (`src/components/chat/`): tela única, mobile-first. A conversa fica
  no `sessionStorage` da aba (últimas 10 mensagens) e vai junto em cada
  envio, para a IA entender respostas curtas. A resposta da IA aparece como
  bolha, com os lançamentos criados logo abaixo; cada um tem sinal (+/−),
  ícone e o seu botão Desfazer.
- **Agente** (`src/lib/agente/`): a IA conversa e chama ferramentas até ter
  uma resposta em texto (no máximo 6 rodadas). Ferramentas:
  `registrar_lancamentos`, `buscar_devedores`, `consultar_resumo`,
  `listar_ultimos`, `desfazer_lancamento`, `corrigir_lancamento` e
  `consultar_movimentacoes` (período, tipo, forma e busca; com o Extrato
  completo ligado, a resposta ganha o botão "Ver no extrato"), entre outras. Os
  argumentos de toda ferramenta passam pelo Zod no servidor: nada é gravado
  sem validação.
- **API** (`src/app/api/`):
  - `POST /api/interpret`: roda o agente e devolve `{ resposta, resumo, lancamentosCriados }`;
  - `GET /api/lancamentos?data=`: lançamentos do dia e resumo;
  - `POST /api/lancamentos/[id]/desfazer`: o botão Desfazer;
  - `GET /api/extrato?periodo=&tipo=&forma=&busca=&antes=`: extrato filtrado, por dia, paginado;
  - `GET /api/extrato/csv?…`: o mesmo, em planilha (`;`, BOM UTF-8);
  - `POST /api/transcrever`: recebe a gravação (multipart, campo `audio`, até
    2 MB) e devolve `{ texto }`. Só transcreve; quem envia é a pessoa.
- **Lançamentos** (`src/lib/lancamentos/`): valores sempre em centavos. Cada
  lançamento tem `tipo` (entra ou sai do caixa) e `natureza` (venda, despesa,
  recebimento de fiado, aporte ou retirada pessoal). Venda fiado não entra no
  saldo e soma em "a receber", por pessoa. O resumo traz o saldo do dia, o
  saldo acumulado e o a receber. O "dia" é o de Brasília.
- **Desfazer é soft delete**: a linha fica no banco com `anulado_em`
  preenchido e deixa de contar em tudo. Nada é apagado de verdade.
- **Seus dados** (menu Mais): "Começar do zero" (`POST /api/conta/zerar`,
  função `zerar_dados_da_conta` da migration `0006`, que preserva o
  `uso_diario` para não renovar a cota do dia) e "Apagar minha conta"
  (`POST /api/conta/apagar`) são os únicos caminhos que apagam de verdade. As
  duas rotas agem só sobre a conta da sessão. `GET /api/conta` conta o que
  será apagado e `GET /api/conta/csv` baixa tudo. Texto para a pessoa: `/privacidade`
  (como mudar: [docs/privacidade.md](docs/privacidade.md)).
- **Supabase** (`src/lib/supabase/`, `supabase/migrations/`): Postgres com
  RLS. Os lançamentos são lidos e gravados com o login da pessoa (cliente
  `@supabase/ssr` com os cookies da sessão), então o banco só devolve as
  linhas dela (`user_id = auth.uid()`). A service role fica só para a lista de
  convidados, a cota diária e para zerar ou apagar a própria conta.
- **Acesso** (`src/proxy.ts`, `src/lib/auth/`): login por conta (Google; código
  por e-mail atrás de `MEIVA_LOGIN_EMAIL`). Três portas, nesta ordem: **sessão**,
  **convite** (e-mail em `convidados`, pelo código de `/convite` ou pelo link
  `/c/<CODIGO>` do QR) e **aceite** da versão atual dos Termos. Rotas públicas por
  lista exata (`rotas.ts`); sem sessão, API 401 e página `/entrar`; sem convite ou
  aceite, API 403 e página `/convite` ou `/aceite`. Toda rota e página confere as
  três de novo (`contextoDaRequisicao`), e o banco exige sessão e convite (RLS).
- **Entrada** (`src/app/page.tsx`, `src/components/entrada/`): página inicial
  pública, abertura com o cursor da marca só no primeiro acesso do aparelho e
  aviso para quem abriu dentro do WhatsApp ou do Instagram (`src/lib/navegador.ts`).
- **Funções extras** (`src/lib/habilidades/`): telas que começam escondidas
  (hoje, Fiados). O catálogo diz quais existem e quais estão prontas; as regras
  de sugestão são funções puras (`regras.ts`, com testes): no máximo uma
  sugestão por resposta, duas ignoradas seguidas pausam até o fim do dia
  (Brasília), uma recusa só volta com motivo concreto dentro de 30 dias, a
  segunda bloqueia por 60 dias, e pedido explícito sempre liga. A cada mensagem
  o agente recebe um bloco com o estado de cada função. Tabelas
  `perfil_usuario`, `habilidades_usuario` e `sugestoes_log`, com RLS por dono.
- **Limites** (`src/lib/rate-limit.ts`, `src/lib/cotas.ts`): por pessoa, não
  por IP. Curtos, em memória (60 mensagens ou áudios e 30 ações a cada 10 min);
  diários, no banco (`MEIVA_LIMITE_MENSAGENS_DIA=200`,
  `MEIVA_LIMITE_AUDIOS_DIA=30`, zeram à meia-noite de Brasília).

### Áudio e privacidade (LGPD)

- **O áudio não é guardado em lugar nenhum.** A gravação vai do navegador para
  `POST /api/transcrever`, fica só na memória do servidor durante a requisição,
  é enviada ao OpenRouter (modelo `openai/whisper-large-v3-turbo`) só para
  virar texto e é descartada. Não vai para disco, banco, storage nem log; os
  logs de erro registram só a mensagem do erro, nunca o áudio ou o texto.
- O texto transcrito também não é salvo pela rota: ele volta para o campo da
  tela. Só vira registro se a pessoa tocar em Enviar (aí segue o caminho normal
  do chat).
- O provedor de transcrição recebe o áudio para processar. Confira a política
  de retenção do OpenRouter e do provedor do modelo antes de ir para produção
  com clientes reais, e cite isso na política de privacidade do app.
- No primeiro toque, uma folha explica o pedido antes de o navegador perguntar.
- O microfone só liga depois que a pessoa toca no botão e permite no
  navegador, e é desligado assim que a gravação termina.
- Para comparar modelos com gravações reais: `npm run comparar-audio` (os
  áudios ficam em `audios-teste/`, fora do git).

### Cores e acessibilidade

O design system (paleta, tipografia, movimento e textos) está em
[docs/design-system.md](docs/design-system.md), com screenshots em
`docs/screenshots/`.

Todas as cores são design tokens em `src/app/globals.css` (`--cor-fundo`,
`--cor-texto`, `--cor-primaria`, `--cor-acento`, `--cor-entrada`...). Para
trocar a paleta da marca, mude só esse arquivo e rode `npm test`: o teste
confere o contraste (texto principal 7:1, demais textos 4.5:1) e barra cor fixa
nos componentes. A única cópia fora dele é o `theme-color` em
`src/app/layout.tsx` (o teste avisa se divergir).

Regras de interface: corpo de 18px com entrelinha 1.55, áreas de toque de
48px ou mais, foco visível e nada só pela cor. Cada registro tem sinal (+/−) e
ícone próprio (entrada, saída, fiado, caixa inicial e retirada pessoal); o
fiado não tem sinal, e sim o selo "a receber".

Para ver as telas com dados fictícios em desenvolvimento, rode o dev com
`MEIVA_DADOS_DEMO=1` (ou um cenário: `varias`, `so-pix`, `sem-entradas`, ou
`novo` para uma conta que acabou de entrar, com as boas-vindas): as páginas e
as rotas passam a usar repositórios em memória, que valem até reiniciar o
servidor. Com
`NODE_ENV=production` ou `VERCEL_ENV=production` a variável é ignorada.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | servidor de desenvolvimento |
| `npm run build` | build de produção |
| `npm start` | sobe o build de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | gera os tipos de rota (`next typegen`) e roda `tsc --noEmit` |
| `npm test` | testes (Vitest, uma vez) |
| `npm run test:watch` | testes em modo watch |
| `npm run comparar-audio -- <modelo> ...` | transcreve as gravações de `audios-teste/` com modelos do OpenRouter e compara acerto, latência e custo (precisa de `ffmpeg`; gasta créditos) |
| `npm run comparar -- <modelo> ...` | roda os cenários multi-turno de `tests/fixtures/cenarios.ts` no agente com modelos do OpenRouter (`RODADAS=N` repete; usa o `.env.local` e gasta créditos) |

## Testes

```powershell
npm test
```

Os testes não usam rede nem o `.env.local`: o modelo e o Supabase são
substituídos por dados falsos (mocks) ou por um repositório em memória. Eles
cobrem o agente e as ferramentas, as rotas da API (incluindo limites, login,
contas separadas e Desfazer), a transcrição de áudio (com o serviço simulado) e os erros do microfone, o saldo e o a receber, datas no fuso de Brasília, formatação em
reais, o histórico da conversa no `sessionStorage`, o sinal e o ícone de cada
registro, as mensagens de erro e os design tokens (contraste e cores fixas).

Para testar o agente com um modelo de verdade, use `npm run comparar`.

## Estrutura de pastas

```
src/
├── proxy.ts                       # rotas públicas exatas; o resto exige sessão, convite e aceite
├── app/
│   ├── api/interpret/route.ts     # POST: agente (com rate limit)
│   ├── api/lancamentos/route.ts   # GET: lançamentos e resumo do dia
│   ├── api/lancamentos/[id]/desfazer/route.ts   # POST: Desfazer (soft delete)
│   ├── api/transcrever/route.ts   # POST: áudio → texto (não guarda o áudio)
│   ├── layout.tsx                 # fonte, metadados, theme-color e navegação
│   ├── page.tsx                   # página inicial pública
│   ├── c/[codigo]/route.ts        # GET: link do QR (guarda o código do convite)
│   ├── convite/, aceite/          # o que falta antes de usar: código e Termos
│   ├── termos/, privacidade/      # textos legais públicos
│   ├── conversa/page.tsx          # Conversa (chat com o agente)
│   ├── resumo/page.tsx            # Resumo: caixa, entrou e saiu, fiados, últimas anotações
│   ├── extrato/page.tsx           # Extrato completo: filtros na URL, lista por dia, CSV (função extra)
│   ├── extrato/imprimir/page.tsx  # versão limpa para imprimir ou salvar PDF
│   ├── api/extrato, api/extrato/csv  # GET: extrato filtrado e planilha
│   ├── fiados/page.tsx            # Fiados: quem deve, por pessoa, e Registrar pagamento (função extra)
│   ├── ferramentas/page.tsx       # Mais ferramentas: funções, sugestões, marcos e Sair
│   ├── api/perfil, api/boas-vindas, api/habilidades/[id], api/sugestoes, api/preferencias
│   ├── not-found.tsx, error.tsx, global-error.tsx
│   └── globals.css                # design tokens e base de acessibilidade
├── components/
│   ├── chat/                      # conversa, bolhas, boas-vindas, painel Caixa e microfone
│   ├── entrada/, legal/           # página inicial, abertura, aviso do navegador embutido, textos legais
│   ├── navegacao/                 # barra de abas (celular) e barra lateral (computador)
│   ├── lancamento/linha.tsx       # linha de lançamento com ícone, sinal e selo "a receber"
│   └── pagina.tsx, marca.tsx, icones.tsx
└── lib/
    ├── agente/                    # agente, prompt, ferramentas e repositório em memória
    ├── chat/                      # chamadas da API, histórico, categoria e regras da gravação
    ├── extrato/                   # filtros (URL), agrupamento por dia, paginação, totais e CSV
    ├── dados/                     # repositório das páginas Resumo/Fiados e períodos
    ├── habilidades/               # funções extras: catálogo, regras de sugestão, boas-vindas, marcos
    ├── interpreter/               # schemas Zod (e o interpretador antigo, ainda não removido)
    ├── lancamentos/               # repository Supabase, saldo, resumo, pessoa e tipos
    ├── llm/openrouter.ts          # cliente OpenAI apontando para o OpenRouter
    ├── transcricao/               # áudio → texto (Whisper via OpenRouter) e limpeza da saída
    ├── supabase/                  # clientes do servidor e do navegador
    ├── rate-limit.ts
    └── datas.ts, formatacao.ts
supabase/migrations/               # 0001: tabela lancamentos · 0002: natureza, pessoa e anulado_em · 0003/0004: contas · 0005: funções extras · … · 0012: convite por código e aceites · 0013: MEI e contas do mês
supabase/tests/                    # testes de RLS em SQL (transação com rollback)
scripts/comparar-modelos.ts, scripts/comparar-transcricao.ts
tests/                             # Vitest (fixtures/ tem os cenários do agente)
```

Convenção: código genérico em inglês (`interpret`, `getSupabaseServerClient`),
termos de domínio em português (`lancamento`, `entrada`, `saida`, `fiado`).
