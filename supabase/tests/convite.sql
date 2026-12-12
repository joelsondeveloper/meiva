-- Teste do convite por código e do aceite dos termos (migração 0012).
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/convite.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: contas, códigos e
-- aceites de teste somem no fim, e nada do banco muda. Se alguma regra falhar,
-- o script para com "FALHOU: ...". No fim aparece "CONVITE OK" nos Notices.
--
-- Pré-requisito: migrações 0001 a 0012 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

-- Cinco contas SEM convite (o cadastro não é mais barrado) e uma já convidada.
insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
select d.id::uuid, d.email, 'authenticated', 'authenticated',
       '00000000-0000-0000-0000-000000000000'::uuid, now(), now()
  from (values
    ('aaaaaaaa-1212-4000-8000-00000000000a'::text, 'Convite-A@Example.test'::text),
    ('bbbbbbbb-1212-4000-8000-00000000000b', 'convite-b@example.test'),
    ('cccccccc-1212-4000-8000-00000000000c', 'convite-c@example.test'),
    ('dddddddd-1212-4000-8000-00000000000d', 'convite-d@example.test'),
    ('eeeeeeee-1212-4000-8000-00000000000e', 'convite-e@example.test')
  ) as d(id, email);
insert into public.convidados (email) values ('convite-e@example.test');

insert into public.codigos_convite (codigo, usos_max, valido_ate, ativo)
select d.codigo, d.usos_max, d.valido_ate, d.ativo
  from (values
    ('TESTE-BOM'::text,     2::integer, (now() + interval '1 day')::timestamptz, true::boolean),
    ('TESTE-UM',            1,          null::timestamptz,                        true),
    ('TESTE-VENCIDO',       5,          now() - interval '1 minute',              true),
    ('TESTE-INATIVO',       5,          null,                                     false)
  ) as d(codigo, usos_max, valido_ate, ativo);

-- Vira outra pessoa (o mesmo papel e JWT que o app usa).
create function pg_temp.entrar_como(p_user uuid) returns void
language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;

-- Usos de um código, lidos como dono do banco (quem está logado não lê a tabela).
create function pg_temp.usos(p_codigo text) returns integer
language sql security definer as $$
  select usos from public.codigos_convite where codigo = p_codigo;
$$;

-- ---------------------------------------------------------------------------
-- 0. O formato do código é conferido ao criar
-- ---------------------------------------------------------------------------
do $$
declare
  ruim text;
begin
  foreach ruim in array array['minusculo', 'ABC', 'COM ESPACO', 'AÇAÍ-2026', '-COMECO'] loop
    begin
      insert into public.codigos_convite (codigo, usos_max) values (ruim, 1);
      raise exception 'FALHOU: aceitou criar o código %', ruim;
    exception when check_violation then
      null;
    end;
  end loop;
  raise notice 'ok: código só em maiúsculas, números e hífen, com 4 a 32 caracteres';
end;
$$;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- 1. Quem está logado não lê nem mexe na tabela de códigos
-- ---------------------------------------------------------------------------
select pg_temp.entrar_como('aaaaaaaa-1212-4000-8000-00000000000a');
do $$
begin
  begin
    perform 1 from public.codigos_convite;
    raise exception 'FALHOU: authenticated leu codigos_convite';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.codigos_convite set usos_max = 999;
    raise exception 'FALHOU: authenticated alterou codigos_convite';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.convidados (email) values ('convite-a@example.test');
    raise exception 'FALHOU: authenticated se colocou em convidados';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok: códigos e convidados fechados para quem está logado';
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Código inválido, vencido e inativo: não liberam nem gastam uso
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v text;
begin
  for r in
    select d.codigo, d.esperado
      from (values
        ('NAO-EXISTE'::text, 'invalido'::text),
        ('', 'invalido'),
        (null, 'invalido'),
        ('TESTE-VENCIDO', 'vencido'),
        ('TESTE-INATIVO', 'inativo')
      ) as d(codigo, esperado)
  loop
    v := public.resgatar_convite(r.codigo);
    if v <> r.esperado then raise exception 'FALHOU: código % deveria dar %, deu %', r.codigo, r.esperado, v; end if;
  end loop;
  if public.acesso_liberado() then raise exception 'FALHOU: código ruim liberou A'; end if;
  if pg_temp.usos('TESTE-VENCIDO') <> 0 or pg_temp.usos('TESTE-INATIVO') <> 0 then
    raise exception 'FALHOU: código ruim gastou uso';
  end if;
  raise notice 'ok: inválido, vencido e inativo não liberam nem gastam';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Código válido libera; repetir não gasta outro uso
-- ---------------------------------------------------------------------------
do $$
declare
  v text;
begin
  -- Como a pessoa digita: minúsculas e com espaço sobrando. O e-mail de A tem maiúsculas.
  v := public.resgatar_convite('  teste-bom ');
  if v <> 'liberado' then raise exception 'FALHOU: código válido deveria liberar, deu %', v; end if;
  if not public.acesso_liberado() then raise exception 'FALHOU: A resgatou e não ficou liberada'; end if;
  if pg_temp.usos('TESTE-BOM') <> 1 then raise exception 'FALHOU: deveria ter gasto 1 uso, gastou %', pg_temp.usos('TESTE-BOM'); end if;

  v := public.resgatar_convite('TESTE-BOM');
  if v <> 'ja_liberado' then raise exception 'FALHOU: repetir deveria dar ja_liberado, deu %', v; end if;
  v := public.resgatar_convite('TESTE-UM');
  if v <> 'ja_liberado' then raise exception 'FALHOU: outro código deveria dar ja_liberado, deu %', v; end if;
  if pg_temp.usos('TESTE-BOM') <> 1 or pg_temp.usos('TESTE-UM') <> 0 then
    raise exception 'FALHOU: quem já está liberada gastou uso';
  end if;
  raise notice 'ok: válido libera e gasta 1; repetir não gasta';
end;
$$;

-- Quem já estava em convidados (lista antiga) também não gasta.
select pg_temp.entrar_como('eeeeeeee-1212-4000-8000-00000000000e');
do $$
declare
  v text := public.resgatar_convite('TESTE-BOM');
begin
  if v <> 'ja_liberado' or pg_temp.usos('TESTE-BOM') <> 1 then
    raise exception 'FALHOU: convidada antiga gastou uso (%)', v;
  end if;
  raise notice 'ok: convidada antiga não gasta uso';
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Último uso disputado (concorrência simulada)
-- ---------------------------------------------------------------------------
-- Uma transação só não abre duas sessões de verdade, então simulamos os dois
-- lados da corrida: B e C disputam o único uso de TESTE-UM (uma entra, a outra
-- não), e o UPDATE condicional, repetido por quem ficou esperando a trava, não
-- acha mais linha.
select pg_temp.entrar_como('bbbbbbbb-1212-4000-8000-00000000000b');
do $$
declare
  v text := public.resgatar_convite('TESTE-UM');
begin
  if v <> 'liberado' then raise exception 'FALHOU: B deveria levar o último uso, deu %', v; end if;
end;
$$;

select pg_temp.entrar_como('cccccccc-1212-4000-8000-00000000000c');
do $$
declare
  v text := public.resgatar_convite('TESTE-UM');
begin
  if v <> 'esgotado' then raise exception 'FALHOU: C deveria ver esgotado, deu %', v; end if;
  if public.acesso_liberado() then raise exception 'FALHOU: código esgotado liberou C'; end if;
  if pg_temp.usos('TESTE-UM') <> 1 then raise exception 'FALHOU: passou do teto: % usos', pg_temp.usos('TESTE-UM'); end if;
end;
$$;

reset role;
do $$
declare
  n integer;
begin
  update public.codigos_convite set usos = usos + 1 where codigo = 'TESTE-UM' and usos < usos_max;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: o UPDATE condicional passou do teto'; end if;
  raise notice 'ok: o último uso vale para uma pessoa só';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Sem sessão, ninguém resgata
-- ---------------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  begin
    perform public.resgatar_convite('TESTE-BOM');
    raise exception 'FALHOU: anon chamou resgatar_convite';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.meu_acesso();
    raise exception 'FALHOU: anon chamou meu_acesso';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.codigos_convite;
    raise exception 'FALHOU: anon leu codigos_convite';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok: sem sessão não resgata nem lê';
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 6. Toda tabela com dono exige o convite (inclusive as que vierem depois)
-- ---------------------------------------------------------------------------
do $$
declare
  faltam text;
begin
  select string_agg(distinct c.relname, ', ') into faltam
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
    join pg_catalog.pg_policy p on p.polrelid = c.oid
   where n.nspname = 'public' and c.relkind in ('r', 'p')
     and a.attname = 'user_id' and not a.attisdropped
     and c.relname <> 'aceites'
     and not exists (
       select 1 from pg_catalog.pg_policy r
        where r.polrelid = c.oid and not r.polpermissive and r.polcmd = '*'
          and pg_catalog.pg_get_expr(r.polqual, r.polrelid) like '%acesso_liberado%'
          and pg_catalog.pg_get_expr(r.polwithcheck, r.polrelid) like '%acesso_liberado%'
     );
  if faltam is not null then raise exception 'FALHOU: sem a política "só com convite": %', faltam; end if;
  raise notice 'ok: toda tabela com dono exige convite';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Aceites: cada pessoa grava e lê só os seus, com a hora do banco
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.entrar_como('aaaaaaaa-1212-4000-8000-00000000000a');
do $$
declare
  n integer;
  v jsonb;
begin
  v := public.meu_acesso();
  if v <> '{"liberado": true, "aceites": []}'::jsonb then raise exception 'FALHOU: meu_acesso antes do aceite: %', v; end if;

  insert into public.aceites (user_id, documento, versao)
  select 'aaaaaaaa-1212-4000-8000-00000000000a'::uuid, d.documento, '2026-12-v1'::text
    from (values ('termos'::text), ('privacidade')) as d(documento);
  -- Aceitar de novo (dois toques) não duplica nem falha.
  insert into public.aceites (user_id, documento, versao)
  values ('aaaaaaaa-1212-4000-8000-00000000000a', 'termos', '2026-12-v1')
  on conflict (user_id, documento, versao) do nothing;

  select count(*) into n from public.aceites;
  if n <> 2 then raise exception 'FALHOU: A deveria ter 2 aceites, tem %', n; end if;
  v := public.meu_acesso() -> 'aceites';
  if jsonb_array_length(v) <> 2 then raise exception 'FALHOU: meu_acesso não trouxe os aceites: %', v; end if;

  begin
    insert into public.aceites (user_id, documento, versao, aceito_em)
    values ('aaaaaaaa-1212-4000-8000-00000000000a', 'termos', 'velha', now() - interval '1 year');
    raise exception 'FALHOU: A escolheu a data do aceite';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.aceites (user_id, documento, versao)
    values ('bbbbbbbb-1212-4000-8000-00000000000b', 'termos', '2026-12-v1');
    raise exception 'FALHOU: A aceitou em nome de B';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.aceites (user_id, documento, versao)
    values ('aaaaaaaa-1212-4000-8000-00000000000a', 'outro', '2026-12-v1');
    raise exception 'FALHOU: aceitou um documento que não existe';
  exception when check_violation then null;
  end;
  begin
    delete from public.aceites;
    raise exception 'FALHOU: A apagou aceites';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.aceites set versao = 'outra';
    raise exception 'FALHOU: A alterou aceites';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok: aceite gravado uma vez, com a hora do banco, sem alterar nem apagar';
end;
$$;

select pg_temp.entrar_como('dddddddd-1212-4000-8000-00000000000d');
do $$
declare
  v jsonb := public.meu_acesso();
begin
  if exists (select 1 from public.aceites) then raise exception 'FALHOU: D leu aceites de A'; end if;
  if v <> '{"liberado": false, "aceites": []}'::jsonb then raise exception 'FALHOU: meu_acesso de D: %', v; end if;
  raise notice 'ok: aceites isolados por conta';
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. "Começar do zero" mantém o aceite; apagar a conta leva junto
-- ---------------------------------------------------------------------------
reset role;
insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
values ('aaaaaaaa-1212-4000-8000-00000000000a', 'entrada', 'venda', 100, 'teste', 'pix', '2026-12-01');
set local role service_role;
select public.zerar_dados_da_conta('aaaaaaaa-1212-4000-8000-00000000000a');
reset role;
do $$
declare
  n integer;
begin
  select count(*) into n from public.lancamentos where user_id = 'aaaaaaaa-1212-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: zerar deixou lançamentos'; end if;
  select count(*) into n from public.aceites where user_id = 'aaaaaaaa-1212-4000-8000-00000000000a';
  if n <> 2 then raise exception 'FALHOU: zerar mexeu nos aceites (% de 2)', n; end if;

  delete from auth.users where id = 'aaaaaaaa-1212-4000-8000-00000000000a';
  select count(*) into n from public.aceites where user_id = 'aaaaaaaa-1212-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: apagar a conta deixou aceites'; end if;
  raise notice 'ok: zerar mantém o aceite, apagar a conta leva junto';
end;
$$;

do $$ begin raise notice 'CONVITE OK: todas as verificações passaram.'; end; $$;

-- Nada do que foi criado aqui fica no banco.
rollback;
