-- Teste das tabelas de habilidades (migração 0005): RLS por dono e a
-- migração de dados de quem já usa o app.
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/habilidades.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "HABILIDADES OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0003, 0004 e 0005 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('hab-a@example.test'),
  ('hab-b@example.test'),
  ('hab-c@example.test');

-- A: já usa o app e anotou fiado. B: já usa, sem fiado. C: conta nova, sem nada.
insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-5555-4000-8000-00000000000a', 'hab-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-5555-4000-8000-00000000000b', 'hab-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('cccccccc-5555-4000-8000-00000000000c', 'hab-c@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data)
values
  ('aaaaaaaa-5555-4000-8000-00000000000a', 'entrada', 'venda', 8000, '2 blusas', 'fiado', 'Marta', '2026-12-01'),
  ('aaaaaaaa-5555-4000-8000-00000000000a', 'entrada', 'venda', 5000, 'saia', 'pix', null, '2026-12-01'),
  ('bbbbbbbb-5555-4000-8000-00000000000b', 'saida', 'despesa', 3000, 'luz', 'pix', null, '2026-12-01');

-- ---------------------------------------------------------------------------
-- 1. Migração de dados (como dono do banco, que é quem aplica migrações)
-- ---------------------------------------------------------------------------
select public.migrar_habilidades_existentes();
-- Rodar de novo não pode mudar nada (idempotente).
select public.migrar_habilidades_existentes();

do $$
declare
  n integer;
  r record;
begin
  -- A: fiado ligado pela migração, aba sem selo "Novo".
  select * into r from public.habilidades_usuario
   where user_id = 'aaaaaaaa-5555-4000-8000-00000000000a' and habilidade = 'fiado';
  if r is null or not r.ligada or r.origem <> 'migracao' or r.aba_aberta_em is null then
    raise exception 'FALHOU: quem tem fiado deveria ficar com o fiado ligado (origem migracao)';
  end if;

  -- B: sem fiado, nada ligado.
  select count(*) into n from public.habilidades_usuario
   where user_id = 'bbbbbbbb-5555-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: quem nunca anotou fiado ganhou habilidade'; end if;

  -- A e B: boas-vindas concluídas e marcos escondidos.
  select count(*) into n from public.perfil_usuario
   where user_id in ('aaaaaaaa-5555-4000-8000-00000000000a', 'bbbbbbbb-5555-4000-8000-00000000000b')
     and boas_vindas_concluida_em is not null
     and (marcos ->> 'escondido')::boolean;
  if n <> 2 then raise exception 'FALHOU: quem já usa não pode ver as boas-vindas (% de 2)', n; end if;

  select * into r from public.perfil_usuario where user_id = 'bbbbbbbb-5555-4000-8000-00000000000b';
  if r.marcos ? 'primeira_venda' or not r.marcos ? 'primeira_despesa' then
    raise exception 'FALHOU: marcos de B deveriam ter só a primeira despesa';
  end if;

  -- C: conta nova, sem perfil (o app mostra as boas-vindas).
  select count(*) into n from public.perfil_usuario where user_id = 'cccccccc-5555-4000-8000-00000000000c';
  if n <> 0 then raise exception 'FALHOU: conta nova não deveria ganhar perfil pela migração'; end if;

  raise notice 'ok: migração de dados (fiado de quem usa, boas-vindas concluídas, conta nova intacta)';
end;
$$;

-- Uma desligada por vontade da pessoa continua desligada se a migração rodar de novo.
update public.habilidades_usuario set ligada = false, origem = 'menu'
 where user_id = 'aaaaaaaa-5555-4000-8000-00000000000a' and habilidade = 'fiado';
select public.migrar_habilidades_existentes();
do $$
begin
  if (select ligada from public.habilidades_usuario
       where user_id = 'aaaaaaaa-5555-4000-8000-00000000000a' and habilidade = 'fiado') then
    raise exception 'FALHOU: a migração religou uma habilidade que a pessoa desligou';
  end if;
  raise notice 'ok: rodar a migração de novo não religa o que a pessoa desligou';
end;
$$;

-- Linhas de B criadas pelo dono do banco, para A tentar mexer.
insert into public.habilidades_usuario (user_id, habilidade, ligada, origem)
values ('bbbbbbbb-5555-4000-8000-00000000000b', 'fiado', true, 'menu');
insert into public.sugestoes_log (id, user_id, habilidade)
values ('bbbbbbbb-6666-4000-8000-00000000000b', 'bbbbbbbb-5555-4000-8000-00000000000b', 'fiado');

-- ---------------------------------------------------------------------------
-- 2. Agindo como C (conta nova): cria o próprio perfil e mexe só no que é dele
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"cccccccc-5555-4000-8000-00000000000c","role":"authenticated"}', true);

do $$
declare
  n integer;
begin
  insert into public.perfil_usuario (user_id, nome) values ('cccccccc-5555-4000-8000-00000000000c', 'Ana');
  insert into public.habilidades_usuario (user_id, habilidade, ligada, ligada_em, origem)
  values ('cccccccc-5555-4000-8000-00000000000c', 'fiado', true, now(), 'boas_vindas');
  insert into public.sugestoes_log (user_id, habilidade)
  values ('cccccccc-5555-4000-8000-00000000000c', 'extrato_completo');
  update public.sugestoes_log set resposta = 'recusou', respondida_em = now()
   where user_id = 'cccccccc-5555-4000-8000-00000000000c';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALHOU: C não conseguiu responder a própria sugestão'; end if;
  raise notice 'ok: C cria perfil, liga habilidade e responde sugestão';

  -- Só vê o que é dele.
  select count(*) into n from public.perfil_usuario;
  if n <> 1 then raise exception 'FALHOU: C deveria ver 1 perfil, viu %', n; end if;
  select count(*) into n from public.habilidades_usuario;
  if n <> 1 then raise exception 'FALHOU: C deveria ver 1 habilidade, viu %', n; end if;
  select count(*) into n from public.sugestoes_log;
  if n <> 1 then raise exception 'FALHOU: C deveria ver 1 sugestão, viu %', n; end if;
  raise notice 'ok: C não lê A nem B';

  -- Não escreve em nome de outro.
  begin
    insert into public.perfil_usuario (user_id) values ('dddddddd-5555-4000-8000-00000000000d');
    raise exception 'FALHOU: C criou perfil de outra pessoa';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: C não cria perfil de outro (%)', sqlerrm;
  end;
  begin
    insert into public.habilidades_usuario (user_id, habilidade, ligada)
    values ('bbbbbbbb-5555-4000-8000-00000000000b', 'extrato_completo', true);
    raise exception 'FALHOU: C ligou habilidade de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: C não liga habilidade de B (%)', sqlerrm;
  end;
  begin
    insert into public.sugestoes_log (user_id, habilidade)
    values ('bbbbbbbb-5555-4000-8000-00000000000b', 'fiado');
    raise exception 'FALHOU: C registrou sugestão para B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: C não registra sugestão para B (%)', sqlerrm;
  end;

  -- Não altera o que é dos outros (0 linhas).
  update public.habilidades_usuario set ligada = false
   where user_id = 'bbbbbbbb-5555-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: C desligou habilidade de B'; end if;
  update public.perfil_usuario set sugestoes_ligadas = false
   where user_id = 'aaaaaaaa-5555-4000-8000-00000000000a';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: C mexeu no perfil de A'; end if;
  update public.sugestoes_log set resposta = 'aceitou'
   where id = 'bbbbbbbb-6666-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: C respondeu sugestão de B'; end if;
  raise notice 'ok: C não altera A nem B';

  -- Não passa a própria linha para outro dono.
  begin
    update public.habilidades_usuario set user_id = 'bbbbbbbb-5555-4000-8000-00000000000b'
     where user_id = 'cccccccc-5555-4000-8000-00000000000c';
    raise exception 'FALHOU: C trocou o dono de uma habilidade';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
    raise notice 'ok: C não troca o dono (%)', sqlerrm;
  end;

  -- Sem DELETE: desligar só esconde.
  begin
    delete from public.habilidades_usuario where user_id = 'cccccccc-5555-4000-8000-00000000000c';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FALHOU: C apagou uma habilidade'; end if;
  exception when insufficient_privilege then
    raise notice 'ok: delete de habilidade negado';
  end;
  begin
    delete from public.sugestoes_log where user_id = 'cccccccc-5555-4000-8000-00000000000c';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FALHOU: C apagou o registro de sugestões'; end if;
  exception when insufficient_privilege then
    raise notice 'ok: delete de sugestão negado';
  end;

  -- A função de migração é só do dono do banco.
  begin
    perform public.migrar_habilidades_existentes();
    raise exception 'FALHOU: authenticated rodou a migração de dados';
  exception when insufficient_privilege then
    raise notice 'ok: migração de dados fechada para authenticated';
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Sem login (anon): nada.
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  begin
    perform 1 from public.perfil_usuario;
    raise exception 'FALHOU: anon leu perfil_usuario';
  exception when insufficient_privilege then
    raise notice 'ok: anon não lê perfil_usuario';
  end;
  begin
    perform 1 from public.habilidades_usuario;
    raise exception 'FALHOU: anon leu habilidades_usuario';
  exception when insufficient_privilege then
    raise notice 'ok: anon não lê habilidades_usuario';
  end;
  begin
    perform 1 from public.sugestoes_log;
    raise exception 'FALHOU: anon leu sugestoes_log';
  exception when insufficient_privilege then
    raise notice 'ok: anon não lê sugestoes_log';
  end;
  begin
    insert into public.habilidades_usuario (user_id, habilidade, ligada)
    values ('aaaaaaaa-5555-4000-8000-00000000000a', 'fiado', true);
    raise exception 'FALHOU: anon inseriu habilidade';
  exception when insufficient_privilege then
    raise notice 'ok: anon não insere';
  end;
end;
$$;

reset role;

do $$ begin raise notice 'HABILIDADES OK: todas as verificações passaram.'; end; $$;

-- Nada do que foi criado aqui fica no banco.
rollback;
