-- Teste de isolamento entre contas (RLS) da MEIva.
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: os usuários,
-- convites e lançamentos de teste somem no fim, e nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e também desfaz tudo.
-- No fim, se tudo passar, aparece "RLS OK" nas mensagens (aba Messages/Notices).
--
-- Pré-requisito: migrações 0001 a 0012 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

-- Usuários de teste: A e B, na lista de convidados (sem convite o RLS fecha
-- tudo, o que também é testado mais abaixo).
insert into public.convidados (email) values
  ('rls-a@example.test'),
  ('rls-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'rls-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'RLS-B@Example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Um lançamento de cada (inserido como dono do banco, que ignora RLS).
insert into public.lancamentos (id, user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
values
  ('aaaaaaaa-1111-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a',
   'entrada', 'venda', 5000, 'blusa de A', 'pix', '2026-12-01'),
  ('bbbbbbbb-1111-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b',
   'entrada', 'venda', 7000, 'calça de B', 'dinheiro', '2026-12-01');

-- 0. Quem não foi convidado PODE criar conta (0012)... e não usa nada (bloco C, abaixo).
insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values ('cccccccc-0000-4000-8000-00000000000c', 'rls-sem-convite@example.test', 'authenticated', 'authenticated',
        '00000000-0000-0000-0000-000000000000', now(), now());

-- ---------------------------------------------------------------------------
-- Agindo como o usuário A (mesmo papel e JWT que o app usa)
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare
  n integer;
begin
  -- 1. A só vê o que é dele.
  select count(*) into n from public.lancamentos;
  if n <> 1 then raise exception 'FALHOU: A deveria ver 1 lançamento, viu %', n; end if;

  select count(*) into n from public.lancamentos
   where user_id = 'bbbbbbbb-0000-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: A leu % lançamento(s) de B', n; end if;
  raise notice 'ok: A não lê B';

  -- 2. A não insere em nome de B.
  begin
    insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
    values ('bbbbbbbb-0000-4000-8000-00000000000b', 'saida', 'despesa', 100, 'golpe', 'pix', '2026-12-01');
    raise exception 'FALHOU: A inseriu lançamento em nome de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: A não insere como B (%)', sqlerrm;
  end;

  -- 3. A não altera nem anula o lançamento de B (0 linhas afetadas).
  update public.lancamentos set valor_centavos = 1, anulado_em = now()
   where id = 'bbbbbbbb-1111-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: A alterou % lançamento(s) de B', n; end if;
  raise notice 'ok: A não altera B';

  -- 4. A não "doa" o próprio lançamento para B (WITH CHECK do update).
  begin
    update public.lancamentos set user_id = 'bbbbbbbb-0000-4000-8000-00000000000b'
     where id = 'aaaaaaaa-1111-4000-8000-00000000000a';
    raise exception 'FALHOU: A passou um lançamento para B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: A não troca o dono (%)', sqlerrm;
  end;

  -- 5. Sem DELETE: nem o próprio lançamento A consegue apagar.
  begin
    delete from public.lancamentos where id = 'aaaaaaaa-1111-4000-8000-00000000000a';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FALHOU: A apagou um lançamento (deveria só anular)'; end if;
    raise notice 'ok: delete não apaga nada';
  exception when insufficient_privilege then
    raise notice 'ok: delete negado (%)', sqlerrm;
  end;

  -- 6. A consegue o básico: inserir e anular o que é dele.
  insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', 'saida', 'despesa', 300, 'sacolas', 'pix', '2026-12-01');
  update public.lancamentos set anulado_em = now()
   where id = 'aaaaaaaa-1111-4000-8000-00000000000a';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALHOU: A não conseguiu anular o próprio lançamento'; end if;
  raise notice 'ok: A insere e anula o que é dele';

  -- 7. Tabelas de sistema fechadas para quem está logado.
  begin
    perform 1 from public.convidados;
    raise exception 'FALHOU: authenticated leu convidados';
  exception when insufficient_privilege then
    raise notice 'ok: convidados fechado para authenticated';
  end;
  begin
    perform 1 from public.uso_diario;
    raise exception 'FALHOU: authenticated leu uso_diario';
  exception when insufficient_privilege then
    raise notice 'ok: uso_diario fechado para authenticated';
  end;
  begin
    perform public.consumir_cota('aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-01', 'mensagens', 999);
    raise exception 'FALHOU: authenticated chamou consumir_cota';
  exception when insufficient_privilege then
    raise notice 'ok: consumir_cota fechado para authenticated';
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Agindo como B: vê só o dele, e o dele continua intacto.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  v integer;
  anulado timestamptz;
  n integer;
begin
  select count(*) into n from public.lancamentos;
  if n <> 1 then raise exception 'FALHOU: B deveria ver 1 lançamento, viu %', n; end if;
  select valor_centavos, anulado_em into v, anulado from public.lancamentos
   where id = 'bbbbbbbb-1111-4000-8000-00000000000b';
  if v <> 7000 or anulado is not null then
    raise exception 'FALHOU: o lançamento de B foi mexido por A';
  end if;
  raise notice 'ok: B só vê o dele, intacto';
end;
$$;

-- ---------------------------------------------------------------------------
-- Agindo como C: tem conta, mas não tem convite. Nem pela API direta do banco.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-0000-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare
  n integer;
begin
  if public.acesso_liberado() then raise exception 'FALHOU: C não tem convite e aparece como liberado'; end if;
  select count(*) into n from public.lancamentos;
  if n <> 0 then raise exception 'FALHOU: sem convite, C leu % lançamento(s)', n; end if;
  begin
    insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
    values ('cccccccc-0000-4000-8000-00000000000c', 'entrada', 'venda', 100, 'sem convite', 'pix', '2026-12-01');
    raise exception 'FALHOU: sem convite, C gravou um lançamento';
  exception when insufficient_privilege then
    raise notice 'ok: sem convite a conta não lê nem grava (%)', sqlerrm;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sem login (anon): nada.
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  begin
    perform 1 from public.lancamentos;
    raise exception 'FALHOU: anon leu lançamentos';
  exception when insufficient_privilege then
    raise notice 'ok: anon não lê lançamentos';
  end;
  begin
    insert into public.lancamentos (tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
    values ('entrada', 'venda', 100, 'anon', 'pix', '2026-12-01');
    raise exception 'FALHOU: anon inseriu lançamento';
  exception when insufficient_privilege then
    raise notice 'ok: anon não insere';
  end;
  begin
    perform 1 from public.convidados;
    raise exception 'FALHOU: anon leu convidados';
  exception when insufficient_privilege then
    raise notice 'ok: anon não lê convidados';
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cota diária (como service_role, que é quem o servidor usa).
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;

do $$
declare
  r record;
begin
  select * into r from public.consumir_cota('aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-01', 'audios', 2);
  if not r.permitido or r.usados <> 1 then raise exception 'FALHOU: 1º áudio deveria passar'; end if;
  select * into r from public.consumir_cota('aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-01', 'audios', 2);
  if not r.permitido or r.usados <> 2 then raise exception 'FALHOU: 2º áudio deveria passar'; end if;
  select * into r from public.consumir_cota('aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-01', 'audios', 2);
  if r.permitido or r.usados <> 2 then raise exception 'FALHOU: 3º áudio deveria ser barrado'; end if;
  select * into r from public.consumir_cota('aaaaaaaa-0000-4000-8000-00000000000a', '2026-12-02', 'audios', 2);
  if not r.permitido or r.usados <> 1 then raise exception 'FALHOU: no dia seguinte a cota deveria zerar'; end if;
  select * into r from public.consumir_cota('bbbbbbbb-0000-4000-8000-00000000000b', '2026-12-01', 'audios', 2);
  if not r.permitido then raise exception 'FALHOU: a cota de A não pode gastar a de B'; end if;
  raise notice 'ok: cota diária (limite, virada de dia, separada por pessoa)';
end;
$$;

reset role;

do $$ begin raise notice 'RLS OK: todas as verificações passaram.'; end; $$;

-- Nada do que foi criado aqui fica no banco.
rollback;
