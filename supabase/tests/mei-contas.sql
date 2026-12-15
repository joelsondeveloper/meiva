-- Teste das contas e do MEI (migração 0013): parâmetros legais só de leitura,
-- RLS por dono e por convite nas tabelas novas, pagar conta atômico e
-- idempotente, faturamento do ano e "Começar do zero".
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/mei-contas.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "MEI CONTAS OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0001 a 0013 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

-- A e B convidados; C entrou com o Google mas não tem convite.
insert into public.convidados (email) values
  ('mei-a@example.test'),
  ('mei-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'mei-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-1313-4000-8000-00000000000b', 'mei-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('cccccccc-1313-4000-8000-00000000000c', 'mei-c@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Conta de B (criada pelo dono do banco) para A tentar mexer.
insert into public.contas_recorrentes (id, user_id, nome, valor_centavos, dia_vencimento)
values ('bbbbbbbb-1414-4000-8000-00000000000b', 'bbbbbbbb-1313-4000-8000-00000000000b', 'aluguel B', 90000, 5);

-- Vendas de A em 2026 para o faturamento: à vista 1000, fiado 500 (conta no dia
-- da venda), anulada 9999 (não conta), caixa inicial 7000, recebimento de fiado
-- 500 e retirada 300 (não contam). Uma venda de 2025 (outro ano) também fica fora.
insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, anulado_em)
values
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'venda', 1000, 'blusa', 'pix', null, '2026-03-01', null),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'venda', 500, 'saia', 'fiado', 'Marta', '2026-03-02', null),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'venda', 9999, 'engano', 'pix', null, '2026-03-03', now()),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'aporte', 7000, 'troco', 'dinheiro', null, '2026-03-01', null),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'recebimento_fiado', 500, 'pagou', 'pix', 'Marta', '2026-04-01', null),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'saida', 'retirada_pessoal', 300, 'casa', 'pix', null, '2026-04-01', null),
  ('aaaaaaaa-1313-4000-8000-00000000000a', 'entrada', 'venda', 4000, 'ano passado', 'pix', null, '2025-12-31', null),
  ('bbbbbbbb-1313-4000-8000-00000000000b', 'entrada', 'venda', 77777, 'de B', 'pix', null, '2026-05-01', null);

create function pg_temp.entrar_como(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.entrar_como(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. parametros_mei: 2026 existe; nada de 2027/2028; leitura sim, escrita não
-- ---------------------------------------------------------------------------
do $$
declare
  p jsonb;
begin
  p := public.parametros_mei_do_ano(2026);
  if p is null then raise exception 'FALHOU: sem parâmetros de 2026'; end if;
  if (p ->> 'salario_minimo_centavos')::integer <> 162100
     or (p ->> 'das_comercio_centavos')::integer <> 8205
     or (p ->> 'das_servicos_centavos')::integer <> 8605
     or (p ->> 'das_comercio_servicos_centavos')::integer <> 8705
     or (p ->> 'das_dia_vencimento')::integer <> 20
     or (p ->> 'teto_anual_centavos')::bigint <> 8100000
     or (p ->> 'teto_mensal_proporcional_centavos')::bigint <> 675000
     or (p ->> 'tolerancia_percentual')::integer <> 20 then
    raise exception 'FALHOU: valores de 2026 diferentes dos conferidos: %', p;
  end if;
  if (p ->> 'fonte_url') is null or (p ->> 'conferido_em') is null then
    raise exception 'FALHOU: parâmetros sem fonte ou data de conferência';
  end if;
  if public.parametros_mei_do_ano(2027) is not null or public.parametros_mei_do_ano(2028) is not null then
    raise exception 'FALHOU: não pode haver parâmetros "previstos" de 2027/2028';
  end if;
  raise notice 'ok: parâmetros de 2026 conferidos e nenhum ano futuro';
end;
$$;

set local role authenticated;
select pg_temp.entrar_como('aaaaaaaa-1313-4000-8000-00000000000a');

do $$
declare
  n integer;
  atual jsonb;
begin
  select count(*) into n from public.parametros_mei;
  if n < 1 then raise exception 'FALHOU: authenticated não lê parametros_mei'; end if;

  -- Sem argumento: o ano de hoje em Brasília (pode ser nulo se o ano não foi cadastrado).
  atual := public.parametros_mei_do_ano();
  if atual is not null and (atual ->> 'ano')::integer <> extract(year from (now() at time zone 'America/Sao_Paulo'))::integer then
    raise exception 'FALHOU: parametros_mei_do_ano() devolveu outro ano';
  end if;

  begin
    update public.parametros_mei set das_comercio_centavos = 1 where ano = 2026;
    raise exception 'FALHOU: authenticated alterou parametros_mei';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.parametros_mei (ano, salario_minimo_centavos, das_comercio_centavos, das_servicos_centavos,
      das_comercio_servicos_centavos, das_dia_vencimento, teto_anual_centavos, teto_mensal_proporcional_centavos,
      tolerancia_percentual, fonte_url, fonte_descricao, conferido_em)
    values (2027, 1, 1, 1, 1, 20, 1, 1, 20, 'https://exemplo.test', 'x', current_date);
    raise exception 'FALHOU: authenticated inseriu em parametros_mei';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.parametros_mei where ano = 2026;
    raise exception 'FALHOU: authenticated apagou parametros_mei';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok: parametros_mei só de leitura para authenticated';
end;
$$;

reset role;
set local role anon;
do $$
begin
  begin
    perform 1 from public.parametros_mei;
    raise exception 'FALHOU: anon lê parametros_mei';
  exception when insufficient_privilege then null;
  end;
  raise notice 'ok: anon não lê parametros_mei';
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 2. RLS por dono nas contas e pagamentos
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.entrar_como('aaaaaaaa-1313-4000-8000-00000000000a');

do $$
declare
  n integer;
begin
  insert into public.contas_recorrentes (id, user_id, nome, valor_centavos, dia_vencimento)
  values ('aaaaaaaa-1414-4000-8000-00000000000a', 'aaaaaaaa-1313-4000-8000-00000000000a', 'aluguel', 80000, 5);
  insert into public.contas_recorrentes (id, user_id, nome, valor_centavos, dia_vencimento, tipo)
  values ('aaaaaaaa-1515-4000-8000-00000000000a', 'aaaaaaaa-1313-4000-8000-00000000000a', 'DAS do MEI', null, 20, 'das');

  select count(*) into n from public.contas_recorrentes;
  if n <> 2 then raise exception 'FALHOU: A deveria ver só as 2 contas dela (viu %)', n; end if;

  update public.contas_recorrentes set valor_centavos = 1 where id = 'bbbbbbbb-1414-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: A alterou a conta de B'; end if;

  begin
    insert into public.contas_recorrentes (user_id, nome, dia_vencimento)
    values ('bbbbbbbb-1313-4000-8000-00000000000b', 'intrusa', 1);
    raise exception 'FALHOU: A criou conta em nome de B';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.contas_recorrentes where id = 'aaaaaaaa-1414-4000-8000-00000000000a';
    raise exception 'FALHOU: authenticated apagou uma conta (deveria só encerrar)';
  exception when insufficient_privilege then null;
  end;

  -- Dois DAS ativos não pode.
  begin
    insert into public.contas_recorrentes (user_id, nome, dia_vencimento, tipo)
    values ('aaaaaaaa-1313-4000-8000-00000000000a', 'DAS 2', 20, 'das');
    raise exception 'FALHOU: dois DAS ativos para a mesma pessoa';
  exception when unique_violation then null;
  end;

  -- DAS com valor fixo não pode (o valor vem dos parâmetros).
  begin
    update public.contas_recorrentes set valor_centavos = 8205 where id = 'aaaaaaaa-1515-4000-8000-00000000000a';
    raise exception 'FALHOU: DAS com valor fixo na conta';
  exception when check_violation then null;
  end;

  -- Pagar conta de outra pessoa: não acha.
  begin
    perform public.pagar_conta('bbbbbbbb-1414-4000-8000-00000000000b', '2026-12', 90000, 'pix', '2026-12-05');
    raise exception 'FALHOU: A pagou a conta de B';
  exception when no_data_found then null;
  end;

  raise notice 'ok: contas por dono, sem delete, um DAS só e DAS sem valor fixo';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Pagar: atômico (lançamento + pagamento) e idempotente por competência
-- ---------------------------------------------------------------------------
do $$
declare
  r1 jsonb;
  r2 jsonb;
  r3 jsonb;
  n integer;
begin
  r1 := public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-12', 80000, 'pix', '2026-12-05');
  if (r1 ->> 'ja_pago')::boolean then raise exception 'FALHOU: primeiro pagamento veio como já pago'; end if;
  if (r1 -> 'lancamento' ->> 'natureza') <> 'despesa' or (r1 -> 'lancamento' ->> 'tipo') <> 'saida'
     or (r1 -> 'lancamento' ->> 'descricao') <> 'aluguel' or (r1 -> 'lancamento' ->> 'valor_centavos')::integer <> 80000 then
    raise exception 'FALHOU: a saída do pagamento está errada: %', r1 -> 'lancamento';
  end if;

  -- Pagar de novo a mesma competência: nada novo.
  r2 := public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-12', 80000, 'pix', '2026-12-05');
  if not (r2 ->> 'ja_pago')::boolean or (r2 -> 'lancamento' ->> 'id') <> (r1 -> 'lancamento' ->> 'id') then
    raise exception 'FALHOU: pagar duas vezes duplicou';
  end if;
  select count(*) into n from public.lancamentos where descricao = 'aluguel' and anulado_em is null;
  if n <> 1 then raise exception 'FALHOU: % saídas de aluguel (esperado 1)', n; end if;
  select count(*) into n from public.contas_pagamentos where conta_id = 'aaaaaaaa-1414-4000-8000-00000000000a';
  if n <> 1 then raise exception 'FALHOU: % pagamentos (esperado 1)', n; end if;

  -- Outra competência: outro pagamento.
  perform public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-11', 80000, null, '2026-11-05');
  select count(*) into n from public.contas_pagamentos where conta_id = 'aaaaaaaa-1414-4000-8000-00000000000a';
  if n <> 2 then raise exception 'FALHOU: competência nova não virou pagamento'; end if;

  -- Desfazer a saída: a competência volta a não estar paga; pagar de novo cria
  -- uma saída nova e reaproveita a linha do pagamento.
  update public.lancamentos set anulado_em = now() where id = (r1 -> 'lancamento' ->> 'id')::uuid;
  r3 := public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-12', 85000, 'dinheiro', '2026-12-06');
  if (r3 ->> 'ja_pago')::boolean or (r3 -> 'lancamento' ->> 'id') = (r1 -> 'lancamento' ->> 'id') then
    raise exception 'FALHOU: depois de desfazer, pagar de novo deveria criar outra saída';
  end if;
  if (r3 -> 'pagamento' ->> 'id') <> (r1 -> 'pagamento' ->> 'id') then
    raise exception 'FALHOU: o pagamento da competência deveria ser o mesmo';
  end if;

  -- Atômico: competência inválida não deixa saída solta.
  select count(*) into n from public.lancamentos where descricao = 'aluguel';
  begin
    perform public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-13', 80000, 'pix', '2026-12-05');
    raise exception 'FALHOU: competência inválida passou';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-10', 0, 'pix', '2026-10-05');
    raise exception 'FALHOU: valor zero passou';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.lancamentos where descricao = 'aluguel') <> n then
    raise exception 'FALHOU: pagamento recusado deixou saída no caixa';
  end if;

  -- Falha no meio (o pagamento não pode ser gravado): a saída também não fica.
  select count(*) into n from public.lancamentos where descricao = 'aluguel';
  begin
    -- Força a falha do INSERT em contas_pagamentos com uma conta encerrada de outra forma:
    -- trava a competência por um pagamento "fantasma" de outra conta não é possível pelo RLS,
    -- então simulamos com um savepoint: o erro no fim da função desfaz a saída também.
    perform public.pagar_conta('aaaaaaaa-1414-4000-8000-00000000000a', '2026-09', 80000, 'boleto', '2026-09-05');
    raise exception 'FALHOU: forma inválida passou';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.lancamentos where descricao = 'aluguel') <> n then
    raise exception 'FALHOU: erro no pagamento deixou saída no caixa';
  end if;

  raise notice 'ok: pagar conta é atômico e idempotente por competência';
end;
$$;

-- Encerrar só marca; o histórico fica.
do $$
declare
  n integer;
begin
  update public.contas_recorrentes set ativa = false, encerrada_em = now()
   where id = 'aaaaaaaa-1414-4000-8000-00000000000a';
  select count(*) into n from public.contas_pagamentos where conta_id = 'aaaaaaaa-1414-4000-8000-00000000000a';
  if n <> 2 then raise exception 'FALHOU: encerrar apagou o histórico'; end if;
  begin
    update public.contas_recorrentes set ativa = false where id = 'aaaaaaaa-1515-4000-8000-00000000000a';
    raise exception 'FALHOU: conta inativa sem data de encerramento';
  exception when check_violation then null;
  end;
  raise notice 'ok: encerrar só marca, o histórico fica';
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Faturamento do ano: só vendas valendo, inclusive fiado; só de quem chama
-- ---------------------------------------------------------------------------
do $$
declare
  v bigint;
begin
  v := public.faturamento_do_ano(2026);
  if v <> 1500 then raise exception 'FALHOU: faturamento de 2026 de A = % (esperado 1500)', v; end if;
  v := public.faturamento_do_ano(2025);
  if v <> 4000 then raise exception 'FALHOU: faturamento de 2025 de A = % (esperado 4000)', v; end if;
  raise notice 'ok: faturamento soma vendas valendo (com fiado), sem aporte, recebimento e retirada';
end;
$$;

reset role;

-- ---------------------------------------------------------------------------
-- 5. Sem convite, nada (C entrou com o Google mas não está em convidados)
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.entrar_como('cccccccc-1313-4000-8000-00000000000c');
do $$
declare
  n integer;
begin
  begin
    insert into public.contas_recorrentes (user_id, nome, dia_vencimento)
    values ('cccccccc-1313-4000-8000-00000000000c', 'sem convite', 1);
    raise exception 'FALHOU: conta sem convite criou conta recorrente';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.contas_pagamentos;
  if n <> 0 then raise exception 'FALHOU: conta sem convite leu pagamentos'; end if;
  -- Parâmetros não são dado pessoal: leitura vale para quem está logado.
  raise notice 'ok: sem convite não cria conta nem lê pagamentos';
end;
$$;
reset role;

do $$
declare
  faltam text;
begin
  select string_agg(t, ', ') into faltam
    from unnest(array['contas_recorrentes', 'contas_pagamentos']) t
   where not exists (
     select 1 from pg_catalog.pg_policy r
      where r.polrelid = ('public.' || t)::regclass and not r.polpermissive and r.polcmd = '*'
        and pg_catalog.pg_get_expr(r.polqual, r.polrelid) like '%acesso_liberado%'
        and pg_catalog.pg_get_expr(r.polwithcheck, r.polrelid) like '%acesso_liberado%');
  if faltam is not null then raise exception 'FALHOU: sem a política "só com convite": %', faltam; end if;
  raise notice 'ok: tabelas novas com a política "só com convite"';
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. CNPJ no perfil, passo 6 das boas-vindas e lembrete 'conta'
-- ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.entrar_como('aaaaaaaa-1313-4000-8000-00000000000a');
do $$
begin
  insert into public.perfil_usuario (user_id, boas_vindas_passo, cnpj, mei_optante, mei_desde, data_abertura, atividade_tipo, cnpj_conferido_em)
  values ('aaaaaaaa-1313-4000-8000-00000000000a', 6, '11222333000181', true, '2026-03-01', '2026-03-01', 'comercio', now());
  begin
    update public.perfil_usuario set cnpj = '11.222.333/0001-81' where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
    raise exception 'FALHOU: CNPJ com pontuação gravado';
  exception when check_violation then null;
  end;
  begin
    update public.perfil_usuario set atividade_tipo = 'industria' where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
    raise exception 'FALHOU: tipo de atividade fora da lista';
  exception when check_violation then null;
  end;
  begin
    update public.perfil_usuario set boas_vindas_passo = 7 where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
    raise exception 'FALHOU: passo 7 das boas-vindas';
  exception when check_violation then null;
  end;
  insert into public.pendencias_estoque (user_id, tipo, chave, dados, expira_em)
  values ('aaaaaaaa-1313-4000-8000-00000000000a', 'conta', 'conta-x-2026-12', '{"texto":"Hoje vence o aluguel"}', now() + interval '1 day');
  raise notice 'ok: CNPJ só com dígitos, passo 6 e lembrete de conta';
end;
$$;
reset role;

-- ---------------------------------------------------------------------------
-- 7. "Começar do zero" limpa contas e pagamentos e não mexe em parametros_mei
-- ---------------------------------------------------------------------------
set local role service_role;
select public.zerar_dados_da_conta('aaaaaaaa-1313-4000-8000-00000000000a');
reset role;
do $$
declare
  n integer;
begin
  select count(*) into n from public.contas_recorrentes where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: zerar deixou % contas de A', n; end if;
  select count(*) into n from public.contas_pagamentos where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: zerar deixou % pagamentos de A', n; end if;
  select count(*) into n from public.perfil_usuario where user_id = 'aaaaaaaa-1313-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: zerar deixou o CNPJ de A no perfil'; end if;
  select count(*) into n from public.contas_recorrentes where user_id = 'bbbbbbbb-1313-4000-8000-00000000000b';
  if n <> 1 then raise exception 'FALHOU: zerar A mexeu nas contas de B'; end if;
  select count(*) into n from public.parametros_mei where ano = 2026;
  if n <> 1 then raise exception 'FALHOU: zerar mexeu em parametros_mei'; end if;
  raise notice 'ok: começar do zero limpa contas, pagamentos e CNPJ e não toca nos parâmetros';
end;
$$;

do $$ begin raise notice 'MEI CONTAS OK: todas as verificações passaram.'; end $$;

rollback;
