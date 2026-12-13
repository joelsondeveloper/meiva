# Login da MEIva: configuração manual

Passo a passo do que precisa ser feito à mão (painéis do Google, do Supabase
e da Vercel) para o login funcionar. O código já está pronto; nada aqui
precisa de programação.

No beta, **a entrada é só com o Google**: ainda não há domínio próprio para
enviar e-mail. O código por e-mail está pronto, mas desligado
(`MEIVA_LOGIN_EMAIL`); ver a parte 6, "Passo futuro".

Endereços usados abaixo:

- produção: `https://meiva.vercel.app`
- previews da Vercel: `https://meiva-*-<time>.vercel.app` (troque `<time>`
  pelo nome do time ou da conta na Vercel; o endereço aparece no comentário que
  a Vercel deixa em cada PR)
- computador: `http://localhost:3000`
- Supabase: `https://<ref>.supabase.co` (o `<ref>` está em Project Settings →
  General → Reference ID)

---

## Ordem de implantação

1. Aplicar a migração A (`supabase/migrations/0003_contas_expandir.sql`).
2. Fazer os passos 1 a 4 abaixo (Google, Supabase, convidados, Vercel).
3. Abrir o preview da PR e testar com **duas contas Google** (cada uma vê só o
   próprio caixa; uma terceira, sem convite, vê "Digite o código do convite").
4. Merge (Squash and merge) e deploy.
5. Aplicar a migração B (`supabase/migrations/0004_contas_apertar.sql`). Ela
   **apaga** os lançamentos sem dono (os dados fictícios de antes do login).
6. Rodar `supabase/tests/rls.sql` no SQL Editor: tem que terminar com
   "RLS OK" e não deixa nada no banco (termina em rollback).
7. Tirar `APP_PASSWORD` das variáveis da Vercel (o código novo já ignora).

Por que duas migrações: preview e produção usam o mesmo banco. A migração A
só adiciona, então o app antigo continua funcionando em produção enquanto o
preview é testado. A B aperta (user_id obrigatório) e só pode entrar quando o
app antigo, que grava sem dono, já saiu do ar.

### Migração 0012 (convite por código e aceite dos termos)

1. No SQL Editor, veja se alguma conta em uso está fora da lista de convidados
   (a consulta está no começo do arquivo da migração) e inclua quem deve continuar.
2. Aplique `supabase/migrations/0012_convite_e_aceites.sql` **antes** do deploy do
   código que a usa: sem ela, ninguém passa do login. O app antigo continua
   funcionando com ela aplicada.
3. Rode `supabase/tests/convite.sql` ("CONVITE OK") e `supabase/tests/rls.sql`
   ("RLS OK"). Os dois terminam em rollback e não deixam nada no banco.
4. Se você tinha ligado o hook "Before User Created" (versões antigas deste guia),
   desligue em Authentication → Hooks: ele barraria quem tem código.
5. Crie as variáveis de contato na Vercel (parte 4) e publique o app no Google
   (parte 1, passo 2).
6. Depois do deploy, **todo mundo** vê a tela "Antes de começar" uma vez, inclusive
   quem já usava: é o primeiro aceite.

---

## 1. Google Cloud (cliente OAuth)

1. Entre em <https://console.cloud.google.com> e crie um projeto (ou use um
   existente), por exemplo "MEIva".
2. **Tela de consentimento** (APIs e serviços → Tela de permissão OAuth /
   "Google Auth Platform" → Branding):
   - tipo de usuário: **Externo**;
   - nome do app: `MEIva`; e-mail de suporte: o seu;
   - domínios autorizados: `vercel.app` e `supabase.co`;
   - escopos: só os básicos (`openid`, `.../auth/userinfo.email`,
     `.../auth/userinfo.profile`). Não peça nada além disso;
   - página inicial: `https://meiva.vercel.app`; política de privacidade:
     `https://meiva.vercel.app/privacidade`; termos: `https://meiva.vercel.app/termos`;
   - **publique o app** (Audience → "Publicar aplicativo"). Enquanto ele estiver
     "Em teste" no Google, só entram os e-mails cadastrados um a um em **Usuários
     de teste** (até 100), e quem ler o QR num evento é barrado pelo Google, antes
     de chegar na MEIva. Com só os escopos básicos, publicar não exige revisão.
3. **Credenciais** → Criar credenciais → **ID do cliente OAuth**:
   - tipo: **Aplicativo da Web**; nome: `MEIva (Supabase)`;
   - **Origens JavaScript autorizadas**: `https://meiva.vercel.app` e
     `http://localhost:3000`;
   - **URIs de redirecionamento autorizados**: só um, o do Supabase:
     `https://<ref>.supabase.co/auth/v1/callback`.
     (O Google devolve a pessoa para o Supabase, e o Supabase devolve para o
     app. Por isso os previews da Vercel **não** entram aqui, só no Supabase.)
4. Copie o **ID do cliente** e a **Chave secreta do cliente**. Não cole a
   chave secreta em lugar nenhum além do painel do Supabase.

## 2. Supabase (Authentication)

1. **Authentication → Sign In / Providers → Google**: ligue, cole o ID do
   cliente e a chave secreta do passo 1, salve.
2. **Authentication → URL Configuration**:
   - **Site URL**: `https://meiva.vercel.app`
   - **Redirect URLs** (uma por linha):
     - `https://meiva.vercel.app/auth/callback`
     - `https://meiva-*-<time>.vercel.app/**` (todos os previews: no
       Supabase, `*` vale um pedaço do nome sem ponto e `**` vale qualquer
       caminho)
     - `http://localhost:3000/auth/callback`

     O app pede ao Supabase para voltar em `<endereço atual>/auth/callback`.
     Se o endereço não estiver nesta lista, o Supabase manda para a Site URL e
     o login do preview não completa.
3. **Authentication → Sign In / Providers → Email**: **desligue** o provedor
   enquanto a entrada for só com o Google. Desde a migração 0012 o banco não barra
   mais cadastros, e com este provedor ligado alguém poderia criar contas em massa
   pela API do Supabase. Elas não teriam acesso a nada, mas encheriam a lista. Se
   for usar o código por e-mail (parte 5), ligue de novo e deixe "Confirm email"
   ligado. O cadastro de novos usuários ("Allow new users to sign up") precisa
   ficar **ligado**, senão o Google também para.
4. **Sessão longa** (Authentication → Sessions): deixe os padrões. O token de
   acesso dura 1 hora e é renovado sozinho pelo app; a sessão não vence sozinha
   (o cookie dura 400 dias). Não ligue "Time-box" nem "Inactivity timeout".

## 3. Convite (quem pode usar)

Qualquer pessoa consegue **entrar** com o Google. Para **usar** o app, o e-mail
dela precisa estar em `public.convidados`. Há dois jeitos de chegar lá:

- **código de convite** (o normal): a pessoa digita em `/convite`, ou abre o
  link do QR e nem vê essa tela;
- **na mão**, pelo SQL Editor.

Quem não está liberado só enxerga `/convite`. O proxy, cada rota e o próprio
banco (RLS) conferem.

### Criar um código para um evento

No **SQL Editor** do Supabase, troque os valores e rode:

```sql
insert into public.codigos_convite (codigo, usos_max, valido_ate)
values ('TROQUE-ESTE-CODIGO', 100, '2027-01-31 23:59:59-03');
```

- `codigo`: 4 a 32 letras **maiúsculas** sem acento, números ou hífen. O código é
  uma senha: não use só o nome do evento. Termine com algo difícil de adivinhar
  (`FEIRA-7K2P9`). **Nunca escreva um código de verdade neste repositório, que é
  público.**
- `usos_max`: quantas pessoas ele libera. Cada pessoa gasta 1 uso, uma vez só.
- `valido_ate`: até quando vale. `null` = não vence. O `-03` é o horário de Brasília.

O link para o QR é `https://meiva.vercel.app/c/<CODIGO>`. Ele guarda o código por
1 dia no navegador da pessoa e o resgata sozinho quando ela entra com o Google.
Para imprimir, gere o QR desse endereço em qualquer gerador.

### Ver quantos usaram, pausar, aumentar

```sql
select codigo, usos, usos_max, valido_ate, ativo from public.codigos_convite order by criado_em desc;

update public.codigos_convite set ativo = false  where codigo = 'TROQUE-ESTE-CODIGO'; -- pausar
update public.codigos_convite set usos_max = 200 where codigo = 'TROQUE-ESTE-CODIGO'; -- mais vagas
```

Pausar ou vencer um código não tira o acesso de quem já entrou com ele.

### Liberar alguém sem código

```sql
insert into public.convidados (email)
values (lower(trim('Nome.Sobrenome@example.com')))
on conflict (email) do nothing;
```

O e-mail tem que ser o da conta Google da pessoa, em minúsculas (o banco recusa
com maiúscula ou espaço, por isso o `lower(trim(...))`).

Para ver a lista: `select email, criado_em from public.convidados order by criado_em;`

Para tirar alguém: `delete from public.convidados where email = 'nome.sobrenome@example.com';`
O acesso é cortado em até 1 minuto, e os dados ficam guardados. Para apagar
também os dados, apague o usuário em Authentication → Users.

### Contas que entraram e não usaram convite

Elas existem em Authentication → Users, sem nenhum dado e sem acesso. Para ver
quantas são, e apagar as paradas há mais de 30 dias:

```sql
select count(*) from auth.users u
 where not exists (select 1 from public.convidados c where c.email = lower(btrim(u.email)));

delete from auth.users u
 where u.created_at < now() - interval '30 days'
   and not exists (select 1 from public.convidados c where c.email = lower(btrim(u.email)))
   and not exists (select 1 from public.lancamentos l where l.user_id = u.id);
```

Rode o `select` antes e confira o número: apagar o usuário não tem volta. A última
linha poupa quem já usou o app e saiu da lista, porque apagar o usuário apaga
também as anotações dele.

## 4. Vercel (variáveis de ambiente)

Project Settings → Environment Variables, em **Production e Preview**:

| Variável | Valor |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` (já existe) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → chave `anon` (ou "publishable"). É pública. |
| `SUPABASE_SERVICE_ROLE_KEY` | já existe; continua só no servidor |
| `MEIVA_LIMITE_MENSAGENS_DIA` | opcional (padrão 200) |
| `MEIVA_LIMITE_AUDIOS_DIA` | opcional (padrão 30) |
| `MEIVA_CONTROLADOR_NOME` | nome da pessoa responsável pela MEIva. Aparece em `/privacidade` e `/termos` |
| `MEIVA_CONTATO_EMAIL` | e-mail para pedidos sobre dados. Fica **público** nas duas páginas: prefira um só para isso |
| `NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA` | WhatsApp de ajuda no formato `55DDDNUMERO`, só números. Também fica **público** |
| `MEIVA_LOGIN_EMAIL` | **não criar** no beta (desligado) |

As três de contato são lidas na hora do build: mudou, faça um novo deploy
(Deployments → Redeploy). Sem elas o app funciona, mas o item some da tela. Os
valores reais ficam só na Vercel e no `.env.local`, nunca no repositório.

Nunca crie `MEIVA_DADOS_DEMO` na Vercel (de qualquer forma, ela é ignorada lá).
Depois do deploy e da migração B, apague `APP_PASSWORD`.

## 5. Login dentro do WhatsApp e do Instagram

O link aberto dentro desses apps usa um navegador embutido, e o Google costuma
barrar o login ali ("disallowed_useragent"). A MEIva reconhece os mais comuns pelo
user agent (`src/lib/navegador.ts`) e mostra "Para entrar, abra no navegador", com
o passo a passo e "Copiar link". O botão do Google continua embaixo, porque a
detecção pode errar.

O cookie do QR fica preso dentro do app que abriu o link, então ali o código também
vai no endereço (`/?convite=<CODIGO>`) e no link copiado. Assim a pessoa não precisa
digitar o código quando trocar de navegador.

**Num evento, peça para ler o QR com a câmera do celular**: ela abre o navegador
normal e nada disso é necessário.

---

## 6. Passo futuro: código por e-mail (SMTP com Resend)

Só quando houver domínio próprio (ex.: `meiva.com.br`). O SMTP padrão do
Supabase manda poucos e-mails por hora e só para a equipe do projeto: não
serve para o público.

1. **Resend** (<https://resend.com>): crie a conta, adicione o domínio e
   cadastre no DNS os registros que o Resend mostrar (SPF, DKIM e, se pedir,
   MX de retorno). Espere ficar "Verified".
2. Crie uma **API Key** com permissão só de envio.
3. **Supabase → Authentication → Emails → SMTP Settings**: ligue "Enable custom
   SMTP" e preencha:
   - Sender email: `codigo@meiva.com.br` (do domínio verificado);
     Sender name: `MEIva`
   - Host: `smtp.resend.com`; Port: `465`; Username: `resend`;
     Password: a API Key do Resend.
4. **Authentication → Rate Limits**: ajuste "emails per hour" para o tamanho
   do beta (ex.: 100).
5. **Modelo do e-mail**: Authentication → Emails → Templates → **Magic Link**
   (o código usa o mesmo modelo). Cole o assunto e o corpo de
   [email-template.md](email-template.md). O modelo precisa ter
   `{{ .Token }}`, senão o e-mail sai com link em vez de código.
6. **Authentication → Sign In / Providers → Email**: ligue o provedor, deixe
   "Email OTP Length" em **6** e "Email OTP Expiration" em 600 segundos
   (10 minutos).
7. **Vercel**: crie `MEIVA_LOGIN_EMAIL=1` (Production e Preview) e faça um novo
   deploy. A tela `/entrar` passa a mostrar o campo de e-mail, com o Google
   embaixo; as rotas `/auth/codigo` e `/auth/codigo/conferir` deixam de
   responder 404.

Este caminho continua só para quem já está em `convidados`: teste com um e-mail
convidado (chega o código de 6 dígitos) e com um fora da lista (aparece "Este
e-mail ainda não foi liberado para o teste." e nada é enviado).
