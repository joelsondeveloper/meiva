-- Teste de "Começar do zero" e "Apagar minha conta" (migração 0006).
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/apagar-dados.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: as contas e os
-- dados de teste somem no fim, e nada do banco muda. Se alguma regra falhar, o
-- script para com "FALHOU: ...". No fim aparece "APAGAR DADOS OK" nos Notices.
--
-- Pré-requisito: migrações 0001 a 0006 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('apagar-a@example.test'),
  ('apagar-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-6666-4000-8000-00000000000a', 'apagar-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-6666-4000-8000-00000000000b', 'apagar-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Os mesmos dados nas duas contas, em todas as tabelas (um lançamento anulado inclusive).
insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, anulado_em)
select u.id, 'entrada', 'venda', 1000, d.descricao, d.forma, d.pessoa, date '2026-12-01', d.anulado
  from auth.users u
 cross join (values
   ('blusa', 'pix', null::text, null::timestamptz),
   ('saia', 'fiado', 'Marta', null),
   ('erro', 'pix', null, now())
 ) as d(descricao, forma, pessoa, anulado)
 where u.id in ('aaaaaaaa-6666-4000-8000-00000000000a', 'bbbbbbbb-6666-4000-8000-00000000000b');

insert into public.uso_diario (user_id, dia, mensagens)
select id, date '2026-12-01', 5 from auth.users
 where id in ('aaaaaaaa-6666-4000-8000-00000000000a', 'bbbbbbbb-6666-4000-8000-00000000000b');

insert into public.perfil_usuario (user_id, nome, boas_vindas_concluida_em, boas_vindas_passo)
select id, 'Teste', now(), 5 from auth.users
 where id in ('aaaaaaaa-6666-4000-8000-00000000000a', 'bbbbbbbb-6666-4000-8000-00000000000b');

insert into public.habilidades_usuario (user_id, habilidade, ligada, origem)
select id, 'fiado', true, 'menu' from auth.users
 where id in ('aaaaaaaa-6666-4000-8000-00000000000a', 'bbbbbbbb-6666-4000-8000-00000000000b');

insert into public.sugestoes_log (user_id, habilidade)
select id, 'extrato_completo' from auth.users
 where id in ('aaaaaaaa-6666-4000-8000-00000000000a', 'bbbbbbbb-6666-4000-8000-00000000000b');

-- Conta as linhas de uma pessoa em TODA tabela pública com user_id.
create function pg_temp.linhas_de(p_user uuid) returns bigint
language plpgsql as $$
declare
  t record;
  n bigint;
  total bigint := 0;
begin
  for t in
    select table_name from information_schema.columns
     where table_schema = 'public' and column_name = 'user_id'
  loop
    execute format('select count(*) from public.%I where user_id = $1', t.table_name) into n using p_user;
    total := total + n;
  end loop;
  return total;
end;
$$;

-- 0. Toda tabela pública com user_id tem FK para auth.users com cascade.
do $$
declare
  faltam text;
begin
  select string_agg(c.relname, ', ') into faltam
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition
     and a.attname = 'user_id' and not a.attisdropped
     and not exists (
       select 1 from pg_catalog.pg_constraint f
        where f.conrelid = c.oid and f.contype = 'f' and f.confdeltype = 'c'
          and f.confrelid = 'auth.users'::regclass and f.conkey = array[a.attnum]::smallint[]
     );
  if faltam is not null then raise exception 'FALHOU: sem FK com cascade: %', faltam; end if;
  raise notice 'ok: toda tabela com user_id apaga em cascata';
end;
$$;

-- 1. Navegador (logado ou não) não chama a função nem apaga linha direto.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-6666-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
begin
  begin
    perform public.zerar_dados_da_conta('bbbbbbbb-6666-4000-8000-00000000000b');
    raise exception 'FALHOU: authenticated chamou zerar_dados_da_conta';
  exception when insufficient_privilege then
    raise notice 'ok: zerar fechado para authenticated';
  end;
  begin
    delete from public.lancamentos;
    raise exception 'FALHOU: authenticated tem DELETE em lancamentos';
  exception when insufficient_privilege then
    raise notice 'ok: uso normal continua sem DELETE';
  end;
end;
$$;

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  begin
    perform public.zerar_dados_da_conta('bbbbbbbb-6666-4000-8000-00000000000b');
    raise exception 'FALHOU: anon chamou zerar_dados_da_conta';
  exception when insufficient_privilege then
    raise notice 'ok: zerar fechado para anon';
  end;
end;
$$;

-- 2. Zerar A (como o servidor faz, com a service_role): a cota do dia de A
--    fica, e nada de B muda.
reset role;
set local role service_role;
select public.zerar_dados_da_conta('aaaaaaaa-6666-4000-8000-00000000000a');
reset role;

do $$
declare
  n bigint;
begin
  select count(*) into n from public.uso_diario
   where user_id = 'aaaaaaaa-6666-4000-8000-00000000000a' and dia = date '2026-12-01' and mensagens = 5;
  if n <> 1 then raise exception 'FALHOU: zerar mexeu na cota do dia de A'; end if;
  n := pg_temp.linhas_de('aaaaaaaa-6666-4000-8000-00000000000a');
  if n <> 1 then raise exception 'FALHOU: depois de zerar, A deveria ter só a linha de uso_diario, tem %', n; end if;
  n := pg_temp.linhas_de('bbbbbbbb-6666-4000-8000-00000000000b');
  if n <> 7 then raise exception 'FALHOU: B deveria continuar com 7 linhas, tem %', n; end if;
  select count(*) into n from auth.users where id = 'aaaaaaaa-6666-4000-8000-00000000000a';
  if n <> 1 then raise exception 'FALHOU: zerar apagou a conta de A'; end if;
  select count(*) into n from public.convidados where email = 'apagar-a@example.test';
  if n <> 1 then raise exception 'FALHOU: zerar tirou A de convidados'; end if;
  raise notice 'ok: zerar A mantém a conta e a cota do dia, sem tocar em B';
end;
$$;

-- 3. Apagar a conta A (o que auth.admin.deleteUser faz): não sobra nenhuma linha.
insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
values ('aaaaaaaa-6666-4000-8000-00000000000a', 'entrada', 'venda', 100, 'de novo', 'pix', '2026-12-02');
insert into public.uso_diario (user_id, dia) values ('aaaaaaaa-6666-4000-8000-00000000000a', '2026-12-02');
insert into public.perfil_usuario (user_id) values ('aaaaaaaa-6666-4000-8000-00000000000a');
insert into public.habilidades_usuario (user_id, habilidade) values ('aaaaaaaa-6666-4000-8000-00000000000a', 'fiado');
insert into public.sugestoes_log (user_id, habilidade) values ('aaaaaaaa-6666-4000-8000-00000000000a', 'fiado');

delete from auth.users where id = 'aaaaaaaa-6666-4000-8000-00000000000a';

do $$
declare
  n bigint;
begin
  n := pg_temp.linhas_de('aaaaaaaa-6666-4000-8000-00000000000a');
  if n <> 0 then raise exception 'FALHOU: sobraram % linha(s) de A depois de apagar a conta', n; end if;
  n := pg_temp.linhas_de('bbbbbbbb-6666-4000-8000-00000000000b');
  if n <> 7 then raise exception 'FALHOU: apagar A mexeu em B (% linhas)', n; end if;
  select count(*) into n from public.convidados where email = 'apagar-a@example.test';
  if n <> 1 then raise exception 'FALHOU: o e-mail de A saiu de convidados'; end if;
  raise notice 'ok: apagar A não deixa linha dela, B intacta, convite mantido';
end;
$$;

do $$ begin raise notice 'APAGAR DADOS OK: todas as verificações passaram.'; end; $$;

-- Nada do que foi criado aqui fica no banco.
rollback;
