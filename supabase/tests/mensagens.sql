-- Teste das mensagens processadas (migração 0010): reservar atômico, resposta
-- guardada, retomada de reserva abandonada, limpeza das velhas, isolamento
-- entre contas (RLS) e "Começar do zero" / "Apagar minha conta" (0006).
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/mensagens.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "MENSAGENS OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0001 a 0006 e a 0010 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('msg-a@example.test'),
  ('msg-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-9999-4000-8000-00000000000a', 'msg-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-9999-4000-8000-00000000000b', 'msg-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Uma reserva de B, criada pelo dono do banco, para provar o isolamento.
insert into public.mensagens_processadas (user_id, chave, estado, resposta)
values ('bbbbbbbb-9999-4000-8000-00000000000b', 'bbbbbbbb-0001-4000-8000-00000000000b', 'concluida', '{"resposta":"de B"}');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-9999-4000-8000-00000000000a","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- 1. Reservar: nova, processando, concluída
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_chave constant uuid := 'aaaaaaaa-0001-4000-8000-00000000000a';
begin
  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'nova' then raise exception 'FALHOU: primeira reserva deveria ser nova, veio %', r.r_resultado; end if;

  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'processando' then raise exception 'FALHOU: segunda reserva deveria ser processando, veio %', r.r_resultado; end if;

  update public.mensagens_processadas
     set estado = 'concluida', resposta = '{"resposta":"Anotei."}'
   where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a' and chave = v_chave;
  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'concluida' or r.r_resposta ->> 'resposta' <> 'Anotei.' then
    raise exception 'FALHOU: reserva concluída deveria devolver a resposta guardada, veio % %', r.r_resultado, r.r_resposta;
  end if;
  raise notice 'ok: nova -> processando -> concluída com a resposta guardada';
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Reserva abandonada (> 90 s) é retomada UMA vez; a recente não
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  v_chave constant uuid := 'aaaaaaaa-0002-4000-8000-00000000000a';
begin
  perform public.reservar_mensagem(v_chave);

  update public.mensagens_processadas set criada_em = now() - interval '60 seconds'
   where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a' and chave = v_chave;
  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'processando' then raise exception 'FALHOU: com 60 s ainda é processando, veio %', r.r_resultado; end if;

  update public.mensagens_processadas set criada_em = now() - interval '120 seconds'
   where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a' and chave = v_chave;
  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'nova' then raise exception 'FALHOU: com 120 s deveria retomar (nova), veio %', r.r_resultado; end if;
  select * into r from public.reservar_mensagem(v_chave);
  if r.r_resultado <> 'processando' then raise exception 'FALHOU: depois de retomar, outra reserva deveria ser processando, veio %', r.r_resultado; end if;
  raise notice 'ok: reserva abandonada é retomada uma vez só';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Limpeza: mais velhas que 2 dias somem ao reservar
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  perform public.reservar_mensagem('aaaaaaaa-0003-4000-8000-00000000000a');
  update public.mensagens_processadas set criada_em = now() - interval '3 days'
   where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a' and chave = 'aaaaaaaa-0003-4000-8000-00000000000a';
  perform public.reservar_mensagem('aaaaaaaa-0004-4000-8000-00000000000a');
  if exists (select 1 from public.mensagens_processadas where chave = 'aaaaaaaa-0003-4000-8000-00000000000a') then
    raise exception 'FALHOU: reserva de 3 dias não foi limpa';
  end if;
  -- Depois de limpa, a mesma chave volta como nova.
  select * into r from public.reservar_mensagem('aaaaaaaa-0003-4000-8000-00000000000a');
  if r.r_resultado <> 'nova' then raise exception 'FALHOU: chave limpa deveria voltar como nova'; end if;
  raise notice 'ok: reservas com mais de 2 dias são limpas';
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Isolamento (RLS): A não vê, não usa e não apaga nada de B
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
  n integer;
begin
  if exists (select 1 from public.mensagens_processadas where user_id = 'bbbbbbbb-9999-4000-8000-00000000000b') then
    raise exception 'FALHOU: A enxergou mensagem de B';
  end if;
  -- A mesma chave de B vale como nova para A (a chave é por conta).
  select * into r from public.reservar_mensagem('bbbbbbbb-0001-4000-8000-00000000000b');
  if r.r_resultado <> 'nova' then raise exception 'FALHOU: chave de B deveria ser nova para A, veio %', r.r_resultado; end if;
  delete from public.mensagens_processadas where user_id = 'bbbbbbbb-9999-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: A apagou mensagem de B'; end if;
  begin
    insert into public.mensagens_processadas (user_id, chave) values ('bbbbbbbb-9999-4000-8000-00000000000b', gen_random_uuid());
    raise exception 'FALHOU: A inseriu mensagem em nome de B';
  exception when insufficient_privilege then
    null;
  end;
  raise notice 'ok: cada conta só vê e usa as próprias chaves';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. "Começar do zero" (0006) acha a tabela sozinho; apagar a conta leva junto
-- ---------------------------------------------------------------------------
reset role;
select public.zerar_dados_da_conta('aaaaaaaa-9999-4000-8000-00000000000a');
do $$
begin
  if exists (select 1 from public.mensagens_processadas where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a') then
    raise exception 'FALHOU: "Começar do zero" deixou mensagens de A';
  end if;
  if not exists (select 1 from public.mensagens_processadas where user_id = 'bbbbbbbb-9999-4000-8000-00000000000b') then
    raise exception 'FALHOU: zerar A apagou mensagem de B';
  end if;
  raise notice 'ok: "Começar do zero" limpa as mensagens só de A';
end;
$$;

insert into public.mensagens_processadas (user_id, chave) values ('aaaaaaaa-9999-4000-8000-00000000000a', gen_random_uuid());
delete from auth.users where id = 'aaaaaaaa-9999-4000-8000-00000000000a';
do $$
begin
  if exists (select 1 from public.mensagens_processadas where user_id = 'aaaaaaaa-9999-4000-8000-00000000000a') then
    raise exception 'FALHOU: apagar a conta A deixou mensagens dela (cascade)';
  end if;
  raise notice 'ok: apagar a conta leva as mensagens junto';
end;
$$;

do $$ begin raise notice 'MENSAGENS OK'; end; $$;

rollback;
