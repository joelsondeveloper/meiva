# Termos, privacidade e aceite

Os textos públicos ficam no código, para o que a pessoa lê ser sempre o que foi
publicado junto com o app:

| O quê | Onde |
| --- | --- |
| Termos de uso | `src/app/termos/page.tsx` → `/termos` |
| Política de Privacidade | `src/app/privacidade/page.tsx` → `/privacidade` |
| Resumo e caixa de aceite | `src/app/aceite/` → `/aceite` |
| Versão e data de cada texto | `src/lib/legal/versoes.ts` |
| Quem aceitou o quê, e quando | tabela `public.aceites` (migração 0012) |

Nome do responsável, e-mail e WhatsApp vêm de variáveis de ambiente
([auth/configuracao.md](auth/configuracao.md), parte 4). Sem elas, o item some
da página em produção e aparece como "Falta preencher…" no `npm run dev`.
**Preencha as três antes de divulgar o app:** sem um canal de contato, a
política não cumpre o art. 9º da LGPD.

## Mudar um texto

1. Edite a página.
2. Mudou o sentido (dado novo, empresa nova, regra nova)? Em
   `src/lib/legal/versoes.ts`, troque `versao` e `data` e escreva em `mudancas`
   o que mudou, em frases curtas.
3. No próximo acesso, todo mundo vê a tela de aceite de novo, com "O que
   mudou", e só volta a usar o app depois de aceitar.

Correção de digitação não muda a versão.

## Antes de divulgar: revisão

Os dois textos são um ponto de partida honesto sobre o que o app faz hoje. **Não
passaram por advogado.** Cada ponto que precisa de revisão está marcado no código
com `REVISAR (advogado)` (não aparece na página):

- enquadramento como agente de tratamento de pequeno porte;
- bases legais, e a guarda do registro de aceite;
- transferência internacional: qual mecanismo vale para cada empresa;
- prazos de cópias de segurança e de registros técnicos;
- papéis no tratamento do nome dos clientes do fiado;
- limite de responsabilidade, encerramento e foro, nos Termos.

E para conferir nos painéis, porque o texto depende disso:

- **Supabase → Project Settings → General → Region:** em que país fica o banco.
  O texto diz "outros países"; melhor dizer qual.
- **Supabase → plano:** por quantos dias ficam as cópias de segurança (o texto
  diz até 30).
- **OpenRouter → Settings → Privacy:** bloquear fornecedores que treinam com os
  dados. Se der, deixar só os que não guardam o que recebem.

Outra política que cite os mesmos fatos: a tela "Seus dados"
(`src/components/conta/seus-dados.tsx`) e a resposta do agente sobre apagar
dados. Mudou um, confira os outros.

## Um pedido sobre dados chegou. E agora?

- **Ver ou levar os dados:** a pessoa baixa em **Mais > Seus dados** (planilha CSV).
- **Apagar:** ela mesma apaga no mesmo lugar. Se não consegue entrar, apague o
  usuário em Supabase → Authentication → Users (some tudo junto).
- **Sair da lista de convidados:**
  `delete from public.convidados where email = lower('…');`
- Confirme antes que é a própria pessoa: o pedido tem que vir do e-mail da conta.
