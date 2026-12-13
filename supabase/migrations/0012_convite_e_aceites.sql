-- 0012_convite_e_aceites: convite por código e aceite dos termos.
--
-- O que muda:
--   1. codigos_convite: códigos que liberam o acesso (o QR do evento). Fechada
--      para anon e authenticated.
--   2. acesso_liberado() e resgatar_convite(): quem está logado está liberado?
--      e trocar um código por acesso.
--   3. O gatilho que barrava o cadastro em auth.users SAI. Qualquer pessoa pode
--      entrar com o Google; o que exige convite agora é USAR o app.
--   4. Como o cadastro abriu, o próprio banco passa a exigir o convite: toda
--      tabela com dono ganha uma política RESTRITIVA. Sem isso, uma conta sem
--      convite poderia gravar direto pela API do Supabase (a chave pública
--      está no navegador), sem passar pelo app.
--   5. aceites: qual versão dos Termos e da Política cada pessoa aceitou.
--   6. meu_acesso(): convite + aceites numa chamada só (usada em toda página).
--   7. "Começar do zero" (0006) não apaga os aceites: a conta continua a mesma.
--
-- Ordem: aplicar ANTES do deploy do código novo (sem meu_acesso(), ninguém
-- passa do login). O app antigo continua funcionando com ela aplicada: ele
-- confere convidados na volta do Google e tira da sessão quem não está lá.
--
-- ANTES de aplicar, veja se alguma conta em uso está fora da lista (ela
-- perderia o acesso). Se aparecer alguém que deve continuar, insira em convidados:
--   select u.email from auth.users u
--    where not exists (select 1 from public.convidados c
--                       where c.email = lower(btrim(u.email)));
--
-- Depois, rodar supabase/tests/convite.sql e supabase/tests/rls.sql.

begin;

-- ---------------------------------------------------------------------------
-- 1. Códigos de convite
-- ---------------------------------------------------------------------------

create table if not exists public.codigos_convite (
  -- Em maiúsculas, só letras sem acento, números e hífen: vai na URL /c/<CODIGO>.
  codigo     text primary key check (codigo ~ '^[A-Z0-9][A-Z0-9-]{3,31}$'),
  usos_max   integer not null check (usos_max > 0),
  usos       integer not null default 0 check (usos >= 0),
  valido_ate timestamptz null,          -- null = não vence
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

comment on table public.codigos_convite is
  'Códigos que liberam o acesso ao beta. Cada pessoa liberada gasta 1 uso (resgatar_convite).';

-- RLS ligado e SEM política: ninguém lê pela API, nem quem está logado.
alter table public.codigos_convite enable row level security;
revoke all on table public.codigos_convite from public, anon, authenticated;
grant select, insert, update, delete on table public.codigos_convite to service_role;

-- ---------------------------------------------------------------------------
-- 2. Quem está liberado, e trocar um código por acesso
-- ---------------------------------------------------------------------------

-- O e-mail vem de auth.users, nunca do token nem de quem chama.
create or replace function public.acesso_liberado()
returns boolean
language sql
stable
security definer          -- roda como o dono para ler auth.users e convidados
set search_path = ''
as $$
  select exists (
    select 1
      from auth.users u
      join public.convidados c on c.email = lower(btrim(u.email))
     where u.id = (select auth.uid())
  );
$$;

comment on function public.acesso_liberado() is
  'true se o e-mail de quem está logado está em convidados. Usada nas políticas de toda tabela com dono.';

revoke all on function public.acesso_liberado() from public, anon;
grant execute on function public.acesso_liberado() to authenticated, service_role;

-- Devolve: 'liberado' (gastou 1 uso), 'ja_liberado' (não gastou), 'invalido',
-- 'inativo', 'vencido', 'esgotado' ou 'sem_email'. Não usa exceção para código
-- ruim porque isso é resposta normal da tela.
create or replace function public.resgatar_convite(p_codigo text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     constant uuid := auth.uid();
  v_codigo  constant text := upper(regexp_replace(coalesce(p_codigo, ''), '\s', '', 'g'));
  v_email   text;
  v_convite public.codigos_convite%rowtype;
begin
  if v_uid is null then
    raise exception 'resgatar_convite: sem sessão' using errcode = '42501';
  end if;

  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
  if coalesce(v_email, '') = '' then
    return 'sem_email';
  end if;

  -- Dois toques da mesma pessoa entram em fila: o segundo já acha o e-mail em
  -- convidados e não gasta outro uso.
  perform pg_advisory_xact_lock(hashtextextended('resgatar_convite:' || v_email, 0));
  if exists (select 1 from public.convidados c where c.email = v_email) then
    return 'ja_liberado';
  end if;

  -- Atômico: a linha do código fica travada durante o UPDATE, e quem esperou
  -- confere "usos < usos_max" de novo com o valor novo. Nunca passa do teto.
  update public.codigos_convite c
     set usos = c.usos + 1
   where c.codigo = v_codigo
     and c.ativo
     and (c.valido_ate is null or c.valido_ate > now())
     and c.usos < c.usos_max
  returning c.* into v_convite;

  if found then
    insert into public.convidados (email) values (v_email) on conflict (email) do nothing;
    return 'liberado';
  end if;

  select c.* into v_convite from public.codigos_convite c where c.codigo = v_codigo;
  return case
    when not found then 'invalido'
    when not v_convite.ativo then 'inativo'
    when v_convite.valido_ate is not null and v_convite.valido_ate <= now() then 'vencido'
    else 'esgotado'
  end;
end;
$$;

comment on function public.resgatar_convite(text) is
  'Libera quem está logado se o código valer; gasta 1 uso. Quem já está em convidados não gasta.';

revoke all on function public.resgatar_convite(text) from public, anon;
grant execute on function public.resgatar_convite(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. O cadastro deixa de ser barrado
-- ---------------------------------------------------------------------------

drop trigger if exists bloquear_cadastro_nao_convidado on auth.users;
drop function if exists public.bloquear_cadastro_nao_convidado();

comment on table public.convidados is
  'Beta fechado: só estes e-mails usam o app. Entra aqui por resgatar_convite ou à mão, com lower(btrim(email)).';

-- ---------------------------------------------------------------------------
-- 4. Sem convite, nada nas tabelas com dono
-- ---------------------------------------------------------------------------
-- Política restritiva SOMA às que já existem ("dono lê" E "está liberado").
-- "(select ...)" faz o Postgres calcular uma vez por consulta, não por linha.
-- Vale para toda tabela com user_id e política para authenticated; uso_diario
-- fica de fora porque já é fechada. supabase/tests/convite.sql falha se uma
-- tabela nova nascer sem esta política.

do $$
declare
  t record;
begin
  for t in
    select distinct c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid
      join pg_catalog.pg_policy p on p.polrelid = c.oid
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and a.attname = 'user_id'
       and not a.attisdropped
       and c.relname <> 'aceites'
     order by c.relname
  loop
    execute format('drop policy if exists "só com convite" on public.%I', t.relname);
    execute format(
      'create policy "só com convite" on public.%I as restrictive for all to authenticated
         using ((select public.acesso_liberado()))
         with check ((select public.acesso_liberado()))',
      t.relname);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Aceites dos termos
-- ---------------------------------------------------------------------------
-- A versão vale pelo que está no código do app (src/lib/legal/versoes.ts).
-- Cada versão aceita é uma linha; nada é alterado nem apagado depois, só some
-- com a conta.

create table if not exists public.aceites (
  user_id   uuid not null references auth.users (id) on delete cascade,
  documento text not null check (documento in ('termos', 'privacidade')),
  versao    text not null check (versao ~ '^[0-9a-z-]{1,40}$'),
  aceito_em timestamptz not null default now(),
  primary key (user_id, documento, versao)
);

comment on table public.aceites is
  'Versão dos Termos e da Política de Privacidade que cada pessoa aceitou, e quando.';

alter table public.aceites enable row level security;

drop policy if exists "aceites: dono lê" on public.aceites;
create policy "aceites: dono lê" on public.aceites
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "aceites: dono insere" on public.aceites;
create policy "aceites: dono insere" on public.aceites
  for insert to authenticated with check (user_id = (select auth.uid()));

-- aceito_em fica fora do INSERT: a hora é sempre a do banco, não a do aparelho.
revoke all on table public.aceites from public, anon, authenticated;
grant select on table public.aceites to authenticated;
grant insert (user_id, documento, versao) on table public.aceites to authenticated;
grant select, insert, update, delete on table public.aceites to service_role;

-- ---------------------------------------------------------------------------
-- 6. Convite e aceites numa chamada só
-- ---------------------------------------------------------------------------
-- Roda com as permissões de quem chama: os aceites saem pelo RLS da pessoa.

create or replace function public.meu_acesso()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'liberado', public.acesso_liberado(),
    'aceites', coalesce(
      (select jsonb_agg(jsonb_build_object('documento', a.documento, 'versao', a.versao) order by a.aceito_em)
         from public.aceites a
        where a.user_id = (select auth.uid())),
      '[]'::jsonb)
  );
$$;

comment on function public.meu_acesso() is
  'Situação de quem está logado: { liberado, aceites: [{ documento, versao }] }.';

revoke all on function public.meu_acesso() from public, anon;
grant execute on function public.meu_acesso() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. "Começar do zero" mantém os aceites
-- ---------------------------------------------------------------------------
-- Igual à função da 0006, com uma exceção a mais: zerar mantém a conta, e o
-- aceite é o registro do acordo com essa conta. Apagar a conta leva tudo.

create or replace function public.zerar_dados_da_conta(p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pendentes text[];
  v_restantes text[];
  v_tabela    text;
  v_erro      text;
begin
  if p_user_id is null then
    raise exception 'zerar_dados_da_conta: p_user_id vazio';
  end if;

  select coalesce(array_agg(c.relname::text order by c.relname), '{}')
    into v_pendentes
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relispartition
     and a.attname = 'user_id'
     and a.atttypid = 'uuid'::regtype
     and not a.attisdropped
     and c.relname not in ('uso_diario', 'aceites');

  while cardinality(v_pendentes) > 0 loop
    v_restantes := '{}';
    foreach v_tabela in array v_pendentes loop
      begin
        execute format('delete from public.%I where user_id = $1', v_tabela) using p_user_id;
      exception when foreign_key_violation or restrict_violation then
        v_restantes := v_restantes || v_tabela;
        v_erro := sqlerrm;
      end;
    end loop;

    if cardinality(v_restantes) = cardinality(v_pendentes) then
      raise exception 'zerar_dados_da_conta: não consegui apagar % (%)', v_restantes, v_erro;
    end if;
    v_pendentes := v_restantes;
  end loop;
end;
$$;

comment on function public.zerar_dados_da_conta(uuid) is
  '"Começar do zero": apaga as linhas da pessoa em toda tabela pública com user_id, menos uso_diario e aceites. Mantém a conta. Só service_role.';

-- A Data API precisa reler o esquema para enxergar as funções novas.
notify pgrst, 'reload schema';

commit;
