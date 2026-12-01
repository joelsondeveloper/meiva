-- 0003_contas_expandir: cada MEI com o seu caixa (migração A, "expandir").
--
-- Esta migração SÓ ADICIONA. O app que está em produção hoje (que usa a chave
-- service_role e ignora o RLS) continua funcionando depois dela:
--   * user_id entra como coluna NULA, com default auth.uid(). Pela service_role
--     auth.uid() é nulo, então as linhas novas do app antigo ficam sem dono
--     (e serão apagadas pela migração B, como combinado: os dados são fictícios);
--   * as políticas novas valem só para o papel "authenticated" (o app novo,
--     que fala com o banco usando o login da pessoa).
--
-- Ordem de implantação: aplicar esta (A) -> testar o preview -> merge/deploy
-- -> aplicar a 0004 (B) -> rodar supabase/tests/rls.sql.
--
-- Inventário de tabelas com dados (dez/2026):
--   * public.lancamentos   -> dados do usuário: ganha user_id + RLS por dono;
--   * public.convidados    -> nova: lista do beta fechado (só service_role);
--   * public.uso_diario    -> nova: cota diária de mensagens e áudios (só service_role).
-- O histórico do chat NÃO fica no banco (fica no sessionStorage da aba), e o
-- limite de curto prazo é em memória. Nenhuma outra tabela existe.

-- ---------------------------------------------------------------------------
-- 1. Lançamentos: dono da linha
-- ---------------------------------------------------------------------------

alter table public.lancamentos
  add column if not exists user_id uuid null
    default auth.uid()
    references auth.users (id) on delete cascade;

comment on column public.lancamentos.user_id is
  'Dono do lançamento (auth.users). O app sempre envia; o default auth.uid() é rede de segurança.';

-- Toda consulta do app filtra por dono; os índices antigos (por data, a receber)
-- ganham versões com user_id na frente.
create index if not exists lancamentos_user_id_idx
  on public.lancamentos (user_id);
create index if not exists lancamentos_user_data_ativos_idx
  on public.lancamentos (user_id, data) where anulado_em is null;
create index if not exists lancamentos_user_a_receber_idx
  on public.lancamentos (user_id) where anulado_em is null
    and (natureza = 'recebimento_fiado' or forma_pagamento = 'fiado');

-- RLS já estava ligado (0001); repetir não faz mal.
alter table public.lancamentos enable row level security;

-- Políticas só para quem está logado. "(select auth.uid())" em vez de
-- "auth.uid()" faz o Postgres calcular uma vez por consulta, não por linha.
-- Sem política de DELETE: o app nunca apaga (anular é soft delete).
drop policy if exists "lancamentos: dono lê" on public.lancamentos;
create policy "lancamentos: dono lê"
  on public.lancamentos for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "lancamentos: dono insere" on public.lancamentos;
create policy "lancamentos: dono insere"
  on public.lancamentos for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "lancamentos: dono altera" on public.lancamentos;
create policy "lancamentos: dono altera"
  on public.lancamentos for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Permissões de tabela (a Data API está com o auto-grant desligado).
-- authenticated: ler, inserir e alterar (o RLS restringe às próprias linhas).
-- Sem DELETE para ninguém além da service_role.
grant select, insert, update on table public.lancamentos to authenticated;
revoke delete on table public.lancamentos from authenticated;

-- ---------------------------------------------------------------------------
-- 2. Convidados do beta
-- ---------------------------------------------------------------------------

create table if not exists public.convidados (
  -- Sempre em minúsculas e sem espaços nas pontas (o check garante).
  email      text primary key check (email = lower(btrim(email)) and email <> ''),
  criado_em  timestamptz not null default now()
);

comment on table public.convidados is
  'Beta fechado: só estes e-mails conseguem criar conta. Inserir com lower(btrim(email)).';

-- RLS ligado e SEM política: nem anon nem authenticated leem. Só a
-- service_role (servidor) e o gatilho abaixo (security definer).
alter table public.convidados enable row level security;
grant select, insert, update, delete on table public.convidados to service_role;

-- ---------------------------------------------------------------------------
-- 3. Bloqueio de cadastro fora da lista (todos os provedores)
-- ---------------------------------------------------------------------------
--
-- Gatilho BEFORE INSERT em auth.users: vale para o código por e-mail, para o
-- Google e para qualquer provedor futuro, porque todo usuário novo passa por
-- este insert. Escolhido no lugar do hook "before user created" porque não
-- depende de ligar nada no painel (um passo manual esquecido deixaria o beta
-- aberto). O servidor também confere a lista antes de enviar o código, então
-- a pessoa nunca vê o erro genérico do banco.
-- Se o projeto não permitir gatilho em auth.users, a alternativa (hook) está
-- em docs/auth/configuracao.md.

create or replace function public.bloquear_cadastro_nao_convidado()
returns trigger
language plpgsql
security definer          -- roda como o dono (postgres) para ler convidados
set search_path = ''      -- nada de search_path herdado em função security definer
as $$
begin
  if new.email is null
     or not exists (
       select 1 from public.convidados c
       where c.email = lower(btrim(new.email))
     )
  then
    raise exception 'cadastro_nao_convidado'
      using errcode = 'P0001',
            hint = 'Este e-mail não está em public.convidados.';
  end if;
  return new;
end;
$$;

comment on function public.bloquear_cadastro_nao_convidado() is
  'Gatilho de auth.users: impede criar usuário cujo e-mail não está em public.convidados.';

-- Ninguém chama esta função diretamente; só o gatilho.
revoke all on function public.bloquear_cadastro_nao_convidado() from public, anon, authenticated;

drop trigger if exists bloquear_cadastro_nao_convidado on auth.users;
create trigger bloquear_cadastro_nao_convidado
  before insert on auth.users
  for each row execute function public.bloquear_cadastro_nao_convidado();

-- ---------------------------------------------------------------------------
-- 4. Cota diária por pessoa
-- ---------------------------------------------------------------------------

create table if not exists public.uso_diario (
  user_id    uuid not null references auth.users (id) on delete cascade,
  dia        date not null,          -- dia em Brasília, enviado pelo app
  mensagens  integer not null default 0 check (mensagens >= 0),
  audios     integer not null default 0 check (audios >= 0),
  primary key (user_id, dia)
);

comment on table public.uso_diario is
  'Quantas mensagens e áudios cada pessoa usou por dia (limite MEIVA_LIMITE_*_DIA).';

alter table public.uso_diario enable row level security;
grant select, insert, update, delete on table public.uso_diario to service_role;

-- Gasta 1 da cota e diz se podia. Atômico: o UPDATE só soma se ainda estiver
-- abaixo do limite, e duas chamadas ao mesmo tempo nunca passam juntas do teto
-- (a linha fica travada durante o UPDATE).
-- p_tipo: 'mensagens' ou 'audios'. Devolve (permitido, usados depois da chamada).
create or replace function public.consumir_cota(
  p_user_id uuid,
  p_dia     date,
  p_tipo    text,
  p_limite  integer
)
returns table (permitido boolean, usados integer)
language plpgsql
set search_path = ''
as $$
declare
  v_usados integer;
begin
  if p_tipo not in ('mensagens', 'audios') then
    raise exception 'tipo de cota inválido: %', p_tipo;
  end if;

  insert into public.uso_diario (user_id, dia)
  values (p_user_id, p_dia)
  on conflict (user_id, dia) do nothing;

  if p_tipo = 'mensagens' then
    update public.uso_diario
       set mensagens = mensagens + 1
     where user_id = p_user_id and dia = p_dia and mensagens < p_limite
    returning mensagens into v_usados;
  else
    update public.uso_diario
       set audios = audios + 1
     where user_id = p_user_id and dia = p_dia and audios < p_limite
    returning audios into v_usados;
  end if;

  if found then
    return query select true, v_usados;
  else
    return query
      select false,
             case when p_tipo = 'mensagens' then u.mensagens else u.audios end
        from public.uso_diario u
       where u.user_id = p_user_id and u.dia = p_dia;
  end if;
end;
$$;

comment on function public.consumir_cota(uuid, date, text, integer) is
  'Soma 1 em mensagens ou audios de uso_diario se estiver abaixo do limite. Só service_role.';

-- Só o servidor (service_role) chama. Funções nascem executáveis por PUBLIC.
revoke all on function public.consumir_cota(uuid, date, text, integer) from public, anon, authenticated;
grant execute on function public.consumir_cota(uuid, date, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Papel anon: nada
-- ---------------------------------------------------------------------------
-- O navegador sem login não lê nem escreve nada do schema public.
revoke all on table public.lancamentos from anon;
revoke all on table public.convidados  from anon, authenticated;
revoke all on table public.uso_diario  from anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on functions from anon;
alter default privileges in schema public revoke all on sequences from anon;
