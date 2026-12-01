# Login da MEIva: configuração manual

Passo a passo do que precisa ser feito à mão (painéis do Google, do Supabase
e da Vercel) para o login funcionar. O código já está pronto; nada aqui
precisa de programação.

No beta, **a entrada é só com o Google**: ainda não há domínio próprio para
enviar e-mail. O código por e-mail está pronto, mas desligado
(`MEIVA_LOGIN_EMAIL`); ver a parte 5, "Passo futuro".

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
   próprio caixa; uma terceira, fora da lista, vê "Este e-mail ainda não foi
   liberado para o teste.").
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
   - enquanto o app estiver "Em teste" no Google, só entram os e-mails
     cadastrados em **Usuários de teste** (até 100). Cadastre ali os mesmos
     e-mails da tabela `convidados`, ou publique o app (com só os escopos
     básicos, o Google não exige revisão).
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
3. **Authentication → Sign In / Providers → Email**: deixe **desligado**
   "Allow new users to sign up" só se não for usar o código por e-mail. Para o
   beta (só Google), pode deixar como está: o gatilho do banco barra qualquer
   cadastro fora da lista, por qualquer caminho.
4. **Sessão longa** (Authentication → Sessions): deixe os padrões. O token de
   acesso dura 1 hora e é renovado sozinho pelo app; a sessão não vence sozinha
   (o cookie dura 400 dias). Não ligue "Time-box" nem "Inactivity timeout".

## 3. Convidados (quem pode entrar)

Só e-mails da tabela `public.convidados` conseguem criar conta, pelo Google ou
por código. A regra está no banco (gatilho em `auth.users`, migração 0003) e é
conferida de novo pelo app na volta do Google.

Para liberar alguém, no **SQL Editor**:

```sql
insert into public.convidados (email)
values (lower(trim('Maria.Silva@gmail.com')))
on conflict (email) do nothing;
```

Para ver a lista: `select email, criado_em from public.convidados order by criado_em;`

Para tirar alguém: `delete from public.convidados where email = 'maria.silva@gmail.com';`
(isso impede contas **novas**; quem já tem conta e sessão continua entrando até
sair. Para cortar de vez, apague também o usuário em Authentication → Users,
o que apaga os lançamentos dele junto.)

O e-mail tem que ser o mesmo da conta Google da pessoa, em minúsculas (o banco
recusa com maiúscula ou espaço, por isso o `lower(trim(...))`).

Se o projeto não aceitar o gatilho em `auth.users` (erro de permissão ao
aplicar a migração 0003), use o hook "Before User Created" no lugar dele:

```sql
create or replace function public.hook_somente_convidados(event jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.convidados
             where email = lower(btrim(event->'user'->>'email'))) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Este e-mail ainda não foi liberado para o teste.'));
end; $$;
grant execute on function public.hook_somente_convidados(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_somente_convidados(jsonb) from authenticated, anon, public;
```

e ligue em Authentication → Hooks → "Before User Created" → Postgres →
`public.hook_somente_convidados`.

## 4. Vercel (variáveis de ambiente)

Project Settings → Environment Variables, em **Production e Preview**:

| Variável | Valor |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` (já existe) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API → chave `anon` (ou "publishable"). É pública. |
| `SUPABASE_SERVICE_ROLE_KEY` | já existe; continua só no servidor |
| `MEIVA_LIMITE_MENSAGENS_DIA` | opcional (padrão 200) |
| `MEIVA_LIMITE_AUDIOS_DIA` | opcional (padrão 30) |
| `MEIVA_LOGIN_EMAIL` | **não criar** no beta (desligado) |

Nunca crie `MEIVA_DADOS_DEMO` na Vercel (de qualquer forma, ela é ignorada lá).
Depois do deploy e da migração B, apague `APP_PASSWORD`.

---

## 5. Passo futuro: código por e-mail (SMTP com Resend)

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

Teste com um e-mail convidado (chega o código de 6 dígitos) e com um fora da
lista (aparece "Este e-mail ainda não foi liberado para o teste." e nada é
enviado).
