-- Teste das somas no banco (migração 0007) com mais de 1000 lançamentos por
-- conta: saldo, resumo, "a receber", conta em aberto, extrato (filtros,
-- totais e páginas), separação entre contas e quem pode chamar.
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/somas.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "SOMAS OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0003, 0004 e 0007 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('soma-a@example.test'),
  ('soma-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'soma-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-7777-4000-8000-00000000000b', 'soma-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Conta A (inserida como dono do banco). Novembro de 2026:
--   1200 vendas no Pix de 100; 1100 gastos em dinheiro de 30;
--   1050 fiados de 10 para a Marta (dois jeitos de escrever);
--   500 vendas ANULADAS de 9999.
insert into public.lancamentos
  (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, created_at, anulado_em)
select 'aaaaaaaa-7777-4000-8000-00000000000a'::uuid, 'entrada', 'venda', 100, 'pudim', 'pix', null,
       date '2026-11-01' + (i % 30), timestamptz '2026-11-01 10:00:00+00' + i * interval '1 second', null::timestamptz
from generate_series(1, 1200) i
union all
select 'aaaaaaaa-7777-4000-8000-00000000000a'::uuid, 'saida', 'despesa', 30, 'sacolas', 'dinheiro', null,
       date '2026-11-01' + (i % 30), timestamptz '2026-11-02 10:00:00+00' + i * interval '1 second', null
from generate_series(1, 1100) i
union all
select 'aaaaaaaa-7777-4000-8000-00000000000a'::uuid, 'entrada', 'venda', 10, 'brigadeiro', 'fiado',
       case when i % 2 = 0 then 'marta' else '  Dona Márta ' end,
       date '2026-11-01' + (i % 30), timestamptz '2026-11-03 10:00:00+00' + i * interval '1 second', null
from generate_series(1, 1050) i
union all
select 'aaaaaaaa-7777-4000-8000-00000000000a'::uuid, 'entrada', 'venda', 9999, 'engano', 'pix', null,
       date '2026-11-10', timestamptz '2026-11-04 10:00:00+00' + i * interval '1 second', now()
from generate_series(1, 500) i;

-- O resto da conta A. Os pagamentos da Marta são os mais recentes (o nome
-- mostrado é o deles) e somam 3005: quitam 300 compras e 5 da seguinte.
insert into public.lancamentos
  (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, created_at)
values
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'recebimento_fiado', 1000, 'pagou', 'pix', 'Marta', '2026-11-25', '2026-11-25 12:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'recebimento_fiado', 1000, 'pagou', 'pix', 'Marta', '2026-11-26', '2026-11-26 12:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'recebimento_fiado', 1005, 'pagou', 'pix', 'Marta', '2026-11-27', '2026-11-27 12:00:00+00'),
  -- João comprou fiado e pagou tudo: não aparece no "a receber".
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'venda', 500, 'torta', 'fiado', 'João', '2026-11-20', '2026-11-20 12:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'recebimento_fiado', 500, 'acertou', 'pix', 'seu joao', '2026-11-20', '2026-11-20 13:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'aporte', 5000, 'troco', 'dinheiro', null, '2026-11-15', '2026-11-15 12:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'saida', 'retirada_pessoal', 700, 'mercado de casa', 'dinheiro', null, '2026-11-15', '2026-11-15 13:00:00+00'),
  -- Compra a prazo: fora de tudo.
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'saida', 'despesa', 400, 'farinha', 'fiado', null, '2026-11-15', '2026-11-15 14:00:00+00'),
  -- Dia 1º de dezembro.
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'venda', 2500, 'Bolo de Cenoura', 'cartao', null, '2026-12-01', '2026-12-01 12:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'venda', 250, 'bala', null, null, '2026-12-01', '2026-12-01 13:00:00+00'),
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'venda', 350, 'suco', 'outro', null, '2026-12-01', '2026-12-01 14:00:00+00');

-- Conta B: 1500 vendas num dia só e um fiado para outra "Marta".
insert into public.lancamentos
  (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data)
select 'bbbbbbbb-7777-4000-8000-00000000000b'::uuid, 'entrada', 'venda', 77, 'pudim de B', 'pix', null, date '2026-11-05'
from generate_series(1, 1500)
union all
select 'bbbbbbbb-7777-4000-8000-00000000000b'::uuid, 'entrada', 'venda', 77, 'pudim de B', 'fiado', 'Marta', date '2026-11-04';

-- As funções não podem rodar com os poderes do dono, e têm search_path fixo.
do $$
declare
  n integer;
begin
  select count(*) into n
    from pg_proc p
    join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public'
     and p.proname in ('meiva_sem_acento', 'meiva_nome_do_fiado', 'meiva_normalizar_pessoa', 'meiva_rotulo',
                       'resumo_do_periodo', 'a_receber', 'fiados_da_pessoa', 'conta_em_aberto',
                       'extrato_linhas', 'extrato_totais', 'extrato_pagina')
     and not p.prosecdef
     and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%');
  if n <> 11 then raise exception 'FALHOU: esperava 11 funções invoker com search_path fixo, achei %', n; end if;
  raise notice 'ok: security invoker e search_path fixo';
end;
$$;

-- Texto: as mesmas regras do código.
do $$
begin
  if public.meiva_normalizar_pessoa('Dona Mária ') <> 'maria' then
    raise exception 'FALHOU: normalizar "Dona Mária" -> %', public.meiva_normalizar_pessoa('Dona Mária ');
  end if;
  if public.meiva_normalizar_pessoa('Seu') <> 'seu' then raise exception 'FALHOU: "Seu" sozinho'; end if;
  if public.meiva_normalizar_pessoa('  José-da  Silva! ') <> 'jose da silva' then
    raise exception 'FALHOU: normalizar pontuação e espaços';
  end if;
  if public.meiva_nome_do_fiado('   ') <> 'Sem nome' or public.meiva_nome_do_fiado(null) <> 'Sem nome' then
    raise exception 'FALHOU: fiado sem nome';
  end if;
  if public.meiva_rotulo('recebimento_fiado', 'dinheiro', ' Marta ') <> 'Recebimento de Marta, no dinheiro'
     or public.meiva_rotulo('venda', 'fiado', null) <> 'Fiado'
     or public.meiva_rotulo('despesa', 'fiado', null) <> 'Gasto a prazo'
     or public.meiva_rotulo('aporte', null, null) <> 'Caixa inicial' then
    raise exception 'FALHOU: rótulo diferente do da tela';
  end if;
  raise notice 'ok: nomes, acentos e rótulos';
end;
$$;

-- ---------------------------------------------------------------------------
-- Agindo como A (mesmo papel e JWT que o app usa)
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-7777-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare
  r jsonb;
  n integer;
begin
  -- 1. Caixa desde o começo, com todas as 3000+ linhas.
  r := public.resumo_do_periodo(null, '2026-12-01');
  if r -> 'resumo' <> jsonb_build_object(
       'entradas', 131605, 'saidas', 33700, 'saldo', 97905, 'vendas', 123100, 'vendasFiado', 11000,
       'recebimentosFiado', 3505, 'aportes', 5000, 'despesas', 33000, 'retiradas', 700) then
    raise exception 'FALHOU: resumo de A: %', r -> 'resumo';
  end if;
  if (r ->> 'quantidade')::int <> 3361 then raise exception 'FALHOU: quantidade de A: %', r ->> 'quantidade'; end if;
  if r -> 'porForma' <> jsonb_build_object('pix', 123505, 'dinheiro', 5000, 'cartao', 2500, 'outro', 350, 'sem_forma', 250) then
    raise exception 'FALHOU: entradas por forma: %', r -> 'porForma';
  end if;
  r := public.resumo_do_periodo('2026-12-01', '2026-12-01');
  if (r #>> '{resumo,saldo}')::int <> 3100 or (r ->> 'quantidade')::int <> 3 then
    raise exception 'FALHOU: resumo do dia: %', r;
  end if;
  r := public.resumo_do_periodo('2030-01-01', '2030-01-01');
  if (r #>> '{resumo,saldo}')::int <> 0 or (r ->> 'quantidade')::int <> 0 then
    raise exception 'FALHOU: período vazio deveria zerar: %', r;
  end if;
  raise notice 'ok: saldo, dia e entradas por forma com mais de 1000 linhas';

  -- 2. A receber: uma pessoa só, nomes juntos, João quitado fora, nome mais recente.
  r := public.a_receber();
  if r <> jsonb_build_object('total', 7495, 'porPessoa', jsonb_build_array(
       jsonb_build_object('chave', 'marta', 'pessoa', 'Marta', 'valor_centavos', 7495, 'compras', 1050))) then
    raise exception 'FALHOU: a receber de A: %', r;
  end if;
  select count(*) into n from public.fiados_da_pessoa('marta');
  if n <> 1053 then raise exception 'FALHOU: histórico da Marta deveria ter 1053, veio %', n; end if;
  r := public.conta_em_aberto('marta');
  if (r ->> 'total')::int <> 7495 or (r ->> 'quantidade')::int <> 750 or (r ->> 'abatido')::int <> 5
     or r ->> 'desde' is null or jsonb_array_length(r -> 'recentes') <> 5 then
    raise exception 'FALHOU: conta em aberto da Marta: %', r;
  end if;
  r := public.conta_em_aberto('joao');
  if (r ->> 'total')::int <> 0 or (r ->> 'quantidade')::int <> 0 or (r ->> 'abatido')::int <> 0 then
    raise exception 'FALHOU: João já pagou: %', r;
  end if;
  raise notice 'ok: a receber e conta em aberto';

  -- 3. Totais do extrato, com os filtros.
  r := public.extrato_totais('2026-11-01', '2026-12-01');
  if r <> jsonb_build_object('entrou', 131605, 'saiu', 33700, 'saldo', 97905, 'fiado', 11000, 'quantidade', 3361) then
    raise exception 'FALHOU: totais sem filtro: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'saiu');
  if (r ->> 'saiu')::int <> 33700 or (r ->> 'quantidade')::int <> 1102 then
    raise exception 'FALHOU: só o que saiu: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', array['fiado']);
  if (r ->> 'fiado')::int <> 11000 or (r ->> 'saldo')::int <> 0 or (r ->> 'quantidade')::int <> 1052 then
    raise exception 'FALHOU: forma fiado: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', array['sem_forma']);
  if (r ->> 'entrou')::int <> 600 or (r ->> 'quantidade')::int <> 2 then
    raise exception 'FALHOU: sem forma junta o outro: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', '{}', 'cenoura BÓLO');
  if (r ->> 'entrou')::int <> 2500 or (r ->> 'quantidade')::int <> 1 then
    raise exception 'FALHOU: busca sem acento, palavras em qualquer ordem: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', '{}', 'marta');
  if (r ->> 'entrou')::int <> 3005 or (r ->> 'fiado')::int <> 10500 or (r ->> 'quantidade')::int <> 1053 then
    raise exception 'FALHOU: busca por pessoa: %', r;
  end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', '{}', 'caixa inicial');
  if (r ->> 'entrou')::int <> 5000 or (r ->> 'quantidade')::int <> 1 then
    raise exception 'FALHOU: busca pelo rótulo: %', r;
  end if;
  select count(*) into n from public.extrato_linhas('2026-11-01', '2026-12-01');
  if n <> 3861 then raise exception 'FALHOU: linhas com anulados deveriam ser 3861, vieram %', n; end if;
  raise notice 'ok: totais e filtros do extrato';

  -- 4. Páginas: dias inteiros; juntando todas, não falta linha nem centavo.
  r := public.extrato_pagina('2026-11-01', '2026-12-01');
  if jsonb_array_length(r -> 'dias') <> 2 or r #>> '{dias,0,data}' <> '2026-12-01'
     or r ->> 'proximo' <> '2026-11-30' or (r #>> '{dias,0,totais,entrou}')::int <> 3100 then
    raise exception 'FALHOU: primeira página: %', r ->> 'proximo';
  end if;
  if (r #> '{dias,0,lancamentos,0}') ? 'user_id' then raise exception 'FALHOU: a página devolveu user_id'; end if;
  if r #>> '{dias,0,lancamentos,0,descricao}' <> 'suco' then raise exception 'FALHOU: o mais novo vem primeiro'; end if;
end;
$$;

do $$
declare
  r jsonb;
  cursor_dia date := null;
  linhas integer := 0;
  saldo bigint := 0;
  voltas integer := 0;
begin
  loop
    r := public.extrato_pagina('2026-11-01', '2026-12-01', 'tudo', '{}', '', cursor_dia);
    select linhas + coalesce(sum(jsonb_array_length(d -> 'lancamentos')), 0),
           saldo + coalesce(sum((d #>> '{totais,saldo}')::bigint), 0)
      into linhas, saldo
      from jsonb_array_elements(r -> 'dias') d;
    cursor_dia := (r ->> 'proximo')::date;
    voltas := voltas + 1;
    exit when cursor_dia is null or voltas > 100;
  end loop;
  if linhas <> 3861 or saldo <> 97905 then
    raise exception 'FALHOU: somando as páginas: % linhas, saldo %', linhas, saldo;
  end if;
  raise notice 'ok: páginas do extrato fecham com os totais';
end;
$$;

-- ---------------------------------------------------------------------------
-- Agindo como B: nada de A entra nas contas.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-7777-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  r jsonb;
  n integer;
begin
  r := public.resumo_do_periodo(null, '2026-12-01');
  if (r #>> '{resumo,saldo}')::int <> 115500 or (r #>> '{resumo,vendasFiado}')::int <> 77
     or (r ->> 'quantidade')::int <> 1501 then
    raise exception 'FALHOU: resumo de B: %', r;
  end if;
  r := public.a_receber();
  if (r ->> 'total')::int <> 77 or jsonb_array_length(r -> 'porPessoa') <> 1 then
    raise exception 'FALHOU: a receber de B: %', r;
  end if;
  select count(*) into n from public.fiados_da_pessoa('marta');
  if n <> 1 then raise exception 'FALHOU: B viu % fiados da Marta (só tem 1)', n; end if;
  r := public.extrato_totais('2026-11-01', '2026-12-01', 'tudo', '{}', 'cenoura');
  if (r ->> 'quantidade')::int <> 0 then raise exception 'FALHOU: B achou o bolo de A'; end if;
  -- Um dia com mais de 1000 lançamentos vem inteiro.
  r := public.extrato_pagina('2026-11-01', '2026-12-01');
  if jsonb_array_length(r #> '{dias,0,lancamentos}') <> 1500 or r ->> 'proximo' <> '2026-11-05' then
    raise exception 'FALHOU: o dia de 1500 linhas veio cortado';
  end if;
  raise notice 'ok: B só soma o que é dele';
end;
$$;

-- ---------------------------------------------------------------------------
-- Sem login (anon): não executa nada.
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  chamada text;
begin
  foreach chamada in array array[
    'select public.resumo_do_periodo()',
    'select public.a_receber()',
    'select * from public.fiados_da_pessoa(''marta'')',
    'select public.conta_em_aberto(''marta'')',
    'select * from public.extrato_linhas(''2026-11-01'', ''2026-12-01'')',
    'select public.extrato_totais(''2026-11-01'', ''2026-12-01'')',
    'select public.extrato_pagina(''2026-11-01'', ''2026-12-01'')'
  ]
  loop
    begin
      execute chamada;
      raise exception 'FALHOU: anon executou: %', chamada;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  raise notice 'ok: anon não executa as somas';
end;
$$;

reset role;

do $$ begin raise notice 'SOMAS OK: todas as verificações passaram.'; end; $$;

-- Nada do que foi criado aqui fica no banco.
rollback;
