-- Teste dos nomes de produto (migração 0011): renomear acerta a descrição das
-- vendas, nome repetido é recusado (23505), juntar dois produtos é atômico
-- (peças, itens, movimentos, contagem), "vendeu N este mês" vem do banco,
-- uso do produto e isolamento entre contas (RLS).
--
-- O juntar roda como a pessoa logada (role authenticated, sem DELETE nas tabelas):
-- a função é security definer, então o teste prova que (1) o caso de peça em comum,
-- que dispara os deletes em pecas e lancamento_itens, funciona; (2) a função não
-- vaza para outra conta, nem com os dois produtos sendo de outra pessoa; (3) a
-- pessoa continua sem DELETE direto e o anon não executa.
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/produtos-nomes.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "PRODUTOS NOMES OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0001 a 0006, 0008 e a 0011 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('pn-a@example.test'),
  ('pn-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'pn-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-8888-4000-8000-00000000000b', 'pn-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Dados de A: "Burguer" (com 2 peças M e G) e "X burguer" (com 1 peça M).
-- Feito pelo dono do banco; os testes abaixo rodam como a pessoa A.
insert into public.produtos (id, user_id, nome, nome_normalizado, preco_centavos) values
  ('aaaaaaaa-8001-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'Burguer', 'burguer', 2500),
  ('aaaaaaaa-8002-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'X burguer', 'x burguer', 3000);
insert into public.pecas (id, user_id, produto_id, tamanho, contagem) values
  ('aaaaaaaa-8011-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8001-4000-8000-00000000000a', 'M', 4),
  ('aaaaaaaa-8012-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8001-4000-8000-00000000000a', 'G', 3),
  ('aaaaaaaa-8021-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8002-4000-8000-00000000000a', 'M', 5);
insert into public.movimentos_estoque (user_id, peca_id, tipo, quantidade) values
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 'contagem_inicial', 4),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8012-4000-8000-00000000000a', 'contagem_inicial', 3),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8021-4000-8000-00000000000a', 'contagem_inicial', 5);

-- Vendas de A: 1 ativa do Burguer (hoje), 1 ativa com as duas peças M (Burguer e X burguer),
-- 1 anulada do Burguer e 1 do mês passado.
insert into public.lancamentos (id, user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data, anulado_em) values
  ('aaaaaaaa-8101-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'entrada', 'venda', 2500, 'Venda de burguer', 'pix',
   (now() at time zone 'America/Sao_Paulo')::date, null),
  ('aaaaaaaa-8102-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'entrada', 'venda', 8500, 'combo burguer e x burguer', 'pix',
   (now() at time zone 'America/Sao_Paulo')::date, null),
  ('aaaaaaaa-8103-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'entrada', 'venda', 7500, 'burguer anulado', 'pix',
   (now() at time zone 'America/Sao_Paulo')::date, now()),
  ('aaaaaaaa-8104-4000-8000-00000000000a', 'aaaaaaaa-8888-4000-8000-00000000000a', 'entrada', 'venda', 5000, 'burguer velho', 'pix',
   ((now() at time zone 'America/Sao_Paulo')::date - interval '45 days')::date, null);
insert into public.lancamento_itens (user_id, lancamento_id, peca_id, quantidade, preco_unit_centavos, contada) values
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8101-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 1, 2500, true),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8102-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 1, 2000, true),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8102-4000-8000-00000000000a', 'aaaaaaaa-8021-4000-8000-00000000000a', 2, 3250, true),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8103-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 3, 2500, false),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8104-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 5, 1000, false);
-- Os movimentos de venda das peças contadas (a contagem foi 4 e 5 antes das vendas).
update public.pecas set contagem = 2 where id = 'aaaaaaaa-8011-4000-8000-00000000000a';
update public.pecas set contagem = 3 where id = 'aaaaaaaa-8021-4000-8000-00000000000a';
insert into public.movimentos_estoque (user_id, peca_id, tipo, quantidade, lancamento_id) values
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 'venda', -1, 'aaaaaaaa-8101-4000-8000-00000000000a'),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8011-4000-8000-00000000000a', 'venda', -1, 'aaaaaaaa-8102-4000-8000-00000000000a'),
  ('aaaaaaaa-8888-4000-8000-00000000000a', 'aaaaaaaa-8021-4000-8000-00000000000a', 'venda', -2, 'aaaaaaaa-8102-4000-8000-00000000000a');

-- Produtos de B, um com o MESMO nome de A, para provar que as contas não se misturam.
-- B também tem peça em comum (M nos dois) e uma venda com as duas: é o caso que dispara os deletes.
insert into public.produtos (id, user_id, nome, nome_normalizado, preco_centavos)
select 'bbbbbbbb-8001-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'Burguer'::text, 'burguer'::text, 9900::integer
union all
select 'bbbbbbbb-8002-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'Burguer 2'::text, 'burguer 2'::text, 9900::integer;
insert into public.pecas (id, user_id, produto_id, tamanho)
select 'bbbbbbbb-8011-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8001-4000-8000-00000000000b'::uuid, 'M'::text
union all
select 'bbbbbbbb-8021-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8002-4000-8000-00000000000b'::uuid, 'M'::text;
insert into public.lancamentos (id, user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
values ('bbbbbbbb-8101-4000-8000-00000000000b', 'bbbbbbbb-8888-4000-8000-00000000000b', 'entrada', 'venda', 19800, 'combo burguer e burguer 2', 'pix',
        (now() at time zone 'America/Sao_Paulo')::date);
insert into public.lancamento_itens (user_id, lancamento_id, peca_id, quantidade, preco_unit_centavos, contada)
select 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8101-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8011-4000-8000-00000000000b'::uuid, 1::integer, 9900::integer, false
union all
select 'bbbbbbbb-8888-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8101-4000-8000-00000000000b'::uuid, 'bbbbbbbb-8021-4000-8000-00000000000b'::uuid, 1::integer, 9900::integer, false;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-8888-4000-8000-00000000000a","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- 1. Vendas do mês: só vendas válidas deste mês, somadas no banco
-- ---------------------------------------------------------------------------
do $$
declare
  v jsonb;
  b integer;
  x integer;
begin
  v := public.estoque_produtos();
  b := (select (e ->> 'vendido_mes')::integer from jsonb_array_elements(v) e where e ->> 'nome' = 'Burguer');
  x := (select (e ->> 'vendido_mes')::integer from jsonb_array_elements(v) e where e ->> 'nome' = 'X burguer');
  -- Burguer: 1 + 1 (a anulada e a do mês passado não contam). X burguer: 2.
  if b <> 2 then raise exception 'FALHOU: vendido_mes do Burguer deveria ser 2 (sem anulada nem mês passado), veio %', b; end if;
  if x <> 2 then raise exception 'FALHOU: vendido_mes do X burguer deveria ser 2, veio %', x; end if;
  if jsonb_array_length(v) <> 2 then raise exception 'FALHOU: A deveria ver só os 2 produtos dela, viu %', jsonb_array_length(v); end if;
  raise notice 'ok: vendido_mes soma só vendas válidas do mês e não mistura contas';
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Uso do produto
-- ---------------------------------------------------------------------------
do $$
declare
  u jsonb;
begin
  u := public.estoque_uso_produto('aaaaaaaa-8001-4000-8000-00000000000a');
  -- Não anuladas, de qualquer mês: a de hoje, o combo e a velha (a anulada não conta).
  if (u ->> 'vendas_ativas')::integer <> 3 then raise exception 'FALHOU: Burguer tem 3 vendas ativas (qualquer mês), veio %', u ->> 'vendas_ativas'; end if;
  if (u ->> 'movimentos_proprios')::integer <> 2 then raise exception 'FALHOU: Burguer tem 2 contagens iniciais, veio %', u ->> 'movimentos_proprios'; end if;
  if (u ->> 'primeira_venda_em') is null then raise exception 'FALHOU: primeira_venda_em não deveria ser nula'; end if;
  -- Produto de B: A não enxerga nada dele.
  u := public.estoque_uso_produto('bbbbbbbb-8001-4000-8000-00000000000b');
  if (u ->> 'vendas_ativas')::integer <> 0 or (u ->> 'movimentos_proprios')::integer <> 0 then
    raise exception 'FALHOU: A não deveria ver o uso do produto de B: %', u;
  end if;
  raise notice 'ok: uso do produto conta só o que é da própria pessoa';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Renomear: acerta a descrição, recusa nome repetido, não mexe em outra conta
-- ---------------------------------------------------------------------------
do $$
declare
  r jsonb;
  d text;
  v_repetiu boolean := false;
begin
  r := public.estoque_renomear_produto('aaaaaaaa-8001-4000-8000-00000000000a', 'Burguer com bacon', 'burguer com bacon');
  if r -> 'produto' ->> 'nome' <> 'Burguer com bacon' then raise exception 'FALHOU: nome não mudou: %', r; end if;
  -- Descrição de vendas ativas do produto muda ("Venda de burguer" -> "Venda de Burguer com bacon").
  select descricao into d from public.lancamentos where id = 'aaaaaaaa-8101-4000-8000-00000000000a';
  if d <> 'Venda de Burguer com bacon' then raise exception 'FALHOU: descrição da venda deveria acompanhar o nome, veio %', d; end if;
  select descricao into d from public.lancamentos where id = 'aaaaaaaa-8103-4000-8000-00000000000a';
  if d <> 'burguer anulado' then raise exception 'FALHOU: venda anulada não deveria ser mexida, veio %', d; end if;
  if (r ->> 'descricoes')::integer < 1 then raise exception 'FALHOU: deveria contar as descrições acertadas, veio %', r; end if;

  -- Nome que já existe (ativo): 23505, e nada muda.
  begin
    perform public.estoque_renomear_produto('aaaaaaaa-8001-4000-8000-00000000000a', 'X Burguer', 'x burguer');
  exception when unique_violation then
    v_repetiu := true;
  end;
  if not v_repetiu then raise exception 'FALHOU: nome ativo repetido deveria dar unique_violation'; end if;
  if (select nome from public.produtos where id = 'aaaaaaaa-8001-4000-8000-00000000000a') <> 'Burguer com bacon' then
    raise exception 'FALHOU: depois da recusa o nome deveria continuar o mesmo';
  end if;

  -- Produto de outra conta: devolve nulo, não muda.
  if public.estoque_renomear_produto('bbbbbbbb-8001-4000-8000-00000000000b', 'Roubado', 'roubado') is not null then
    raise exception 'FALHOU: A não pode renomear produto de B';
  end if;
  raise notice 'ok: renomear acerta a descrição, recusa nome repetido e respeita o dono';
end;
$$;

-- Volta o nome para o resto do teste.
select public.estoque_renomear_produto('aaaaaaaa-8001-4000-8000-00000000000a', 'Burguer', 'burguer');

-- ---------------------------------------------------------------------------
-- 4. Juntar: peças, itens, movimentos, contagem e arquivamento, tudo junto
-- ---------------------------------------------------------------------------
do $$
declare
  r jsonb;
  n integer;
  p record;
  soma integer;
  item record;
begin
  -- Antes: Burguer M=2 (4 -1 -1), G=3; X burguer M=3 (5 -2). Total esperado depois: M=5, G=3.
  r := public.estoque_juntar_produtos('aaaaaaaa-8001-4000-8000-00000000000a', 'aaaaaaaa-8002-4000-8000-00000000000a');
  if r is null then raise exception 'FALHOU: juntar deveria funcionar'; end if;
  if (r ->> 'pecas')::integer <> 1 then raise exception 'FALHOU: 1 peça (M) soma, a G só muda de produto; veio %', r; end if;

  if (select arquivado_em from public.produtos where id = 'aaaaaaaa-8001-4000-8000-00000000000a') is null then
    raise exception 'FALHOU: o produto que saiu deveria estar arquivado';
  end if;
  if (select arquivado_em from public.produtos where id = 'aaaaaaaa-8002-4000-8000-00000000000a') is not null then
    raise exception 'FALHOU: o produto que fica não pode ser arquivado';
  end if;

  select count(*) into n from public.pecas where produto_id = 'aaaaaaaa-8001-4000-8000-00000000000a';
  if n <> 0 then raise exception 'FALHOU: o produto que saiu não deveria ter peças, tem %', n; end if;

  select * into p from public.pecas where produto_id = 'aaaaaaaa-8002-4000-8000-00000000000a' and tamanho = 'M';
  if p.contagem <> 5 then raise exception 'FALHOU: contagem de M deveria ser 5, veio %', p.contagem; end if;
  select * into p from public.pecas where produto_id = 'aaaaaaaa-8002-4000-8000-00000000000a' and tamanho = 'G';
  if p.contagem <> 3 then raise exception 'FALHOU: a peça G deveria ter vindo com contagem 3, veio %', p.contagem; end if;

  -- A venda que tinha as duas peças M virou UMA linha: 1 + 2 = 3 peças, preço médio (2000 + 2*3250)/3 = 2833.
  select * into item from public.lancamento_itens where lancamento_id = 'aaaaaaaa-8102-4000-8000-00000000000a';
  select count(*) into n from public.lancamento_itens where lancamento_id = 'aaaaaaaa-8102-4000-8000-00000000000a';
  if n <> 1 then raise exception 'FALHOU: a venda deveria ter 1 item depois da junção, tem %', n; end if;
  if item.quantidade <> 3 then raise exception 'FALHOU: quantidade somada deveria ser 3, veio %', item.quantidade; end if;
  if item.preco_unit_centavos <> 2833 then raise exception 'FALHOU: preço médio deveria ser 2833, veio %', item.preco_unit_centavos; end if;

  -- A prova de sempre: contagem = soma dos movimentos contados, em toda peça contada.
  for p in select * from public.pecas where produto_id = 'aaaaaaaa-8002-4000-8000-00000000000a' loop
    select coalesce(sum(quantidade), 0) into soma from public.movimentos_estoque where peca_id = p.id and contado;
    if soma <> p.contagem then
      raise exception 'FALHOU: contagem % da peça % não bate com a soma dos movimentos %', p.contagem, p.id, soma;
    end if;
  end loop;

  -- Nenhum movimento ficou sem peça, e vendeu no mês = tudo junto (1 + 3).
  if (select (e ->> 'vendido_mes')::integer from jsonb_array_elements(public.estoque_produtos()) e where e ->> 'nome' = 'X burguer') <> 4 then
    raise exception 'FALHOU: vendido_mes do que ficou deveria ser 4';
  end if;

  -- Juntar de novo (o que saiu já está arquivado) ou com produto de outra conta: nulo.
  if public.estoque_juntar_produtos('aaaaaaaa-8001-4000-8000-00000000000a', 'aaaaaaaa-8002-4000-8000-00000000000a') is not null then
    raise exception 'FALHOU: produto arquivado não deveria ser juntado de novo';
  end if;
  if public.estoque_juntar_produtos('aaaaaaaa-8002-4000-8000-00000000000a', 'bbbbbbbb-8001-4000-8000-00000000000b') is not null then
    raise exception 'FALHOU: A não pode juntar com produto de B';
  end if;
  raise notice 'ok: juntar move peças, itens e movimentos, soma a contagem e arquiva o que saiu';
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Sem DELETE direto, e a outra conta não é tocada pelo juntar da pessoa A
-- ---------------------------------------------------------------------------
-- A função é security definer, mas a pessoa continua sem DELETE nas tabelas (a 0008 tirou).
do $$
declare
  v_negou boolean;
begin
  v_negou := false;
  begin
    delete from public.pecas where id = 'aaaaaaaa-8012-4000-8000-00000000000a';
  exception when insufficient_privilege then
    v_negou := true;
  end;
  if not v_negou then raise exception 'FALHOU: authenticated não deveria ter DELETE em pecas'; end if;

  v_negou := false;
  begin
    delete from public.lancamento_itens where lancamento_id = 'aaaaaaaa-8101-4000-8000-00000000000a';
  exception when insufficient_privilege then
    v_negou := true;
  end;
  if not v_negou then raise exception 'FALHOU: authenticated não deveria ter DELETE em lancamento_itens'; end if;

  -- Os dois produtos são de B: A não pode juntar (mesmo com o definer, o dono é filtrado).
  if public.estoque_juntar_produtos('bbbbbbbb-8001-4000-8000-00000000000b', 'bbbbbbbb-8002-4000-8000-00000000000b') is not null then
    raise exception 'FALHOU: A não pode juntar dois produtos de B';
  end if;
  raise notice 'ok: sem DELETE direto, e o juntar não age em produtos de outra conta';
end;
$$;

-- O anon não executa a função.
reset role;
set local role anon;
do $$
declare
  v_negou boolean := false;
begin
  begin
    perform public.estoque_juntar_produtos('bbbbbbbb-8001-4000-8000-00000000000b', 'bbbbbbbb-8002-4000-8000-00000000000b');
  exception when insufficient_privilege then
    v_negou := true;
  end;
  if not v_negou then raise exception 'FALHOU: anon não deveria executar estoque_juntar_produtos'; end if;
  raise notice 'ok: anon não executa o juntar';
end;
$$;

-- B ainda está intacto depois das tentativas de A e do anon.
reset role;
do $$
begin
  if (select count(*) from public.pecas where user_id = 'bbbbbbbb-8888-4000-8000-00000000000b') <> 2
     or (select count(*) from public.lancamento_itens where user_id = 'bbbbbbbb-8888-4000-8000-00000000000b') <> 2
     or (select count(*) from public.produtos where user_id = 'bbbbbbbb-8888-4000-8000-00000000000b' and arquivado_em is not null) <> 0 then
    raise exception 'FALHOU: os dados de B foram alterados pelas tentativas de A ou do anon';
  end if;
  if (select nome from public.produtos where id = 'bbbbbbbb-8001-4000-8000-00000000000b') <> 'Burguer' then
    raise exception 'FALHOU: o produto de B foi alterado';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. A própria pessoa B junta os dois produtos dela (peça M em comum: dispara os deletes)
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"bbbbbbbb-8888-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare
  r jsonb;
  item record;
  n integer;
begin
  r := public.estoque_juntar_produtos('bbbbbbbb-8001-4000-8000-00000000000b', 'bbbbbbbb-8002-4000-8000-00000000000b');
  if r is null then raise exception 'FALHOU: B deveria conseguir juntar os próprios produtos como authenticated'; end if;
  if (r ->> 'pecas')::integer <> 1 or (r ->> 'vendas')::integer <> 1 then raise exception 'FALHOU: resposta inesperada do juntar de B: %', r; end if;

  select count(*) into n from public.pecas where produto_id = 'bbbbbbbb-8001-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: a peça em comum de B deveria ter sido apagada, sobraram %', n; end if;
  select count(*) into n from public.pecas where produto_id = 'bbbbbbbb-8002-4000-8000-00000000000b';
  if n <> 1 then raise exception 'FALHOU: o produto que fica de B deveria ter 1 peça, tem %', n; end if;

  -- Os dois itens da venda viraram um só (o item duplicado foi apagado): 1 + 1 = 2 peças.
  select count(*) into n from public.lancamento_itens where lancamento_id = 'bbbbbbbb-8101-4000-8000-00000000000b';
  if n <> 1 then raise exception 'FALHOU: a venda de B deveria ter 1 item, tem %', n; end if;
  select * into item from public.lancamento_itens where lancamento_id = 'bbbbbbbb-8101-4000-8000-00000000000b';
  if item.quantidade <> 2 or item.preco_unit_centavos <> 9900 then raise exception 'FALHOU: item somado de B errado: % x %', item.quantidade, item.preco_unit_centavos; end if;
  raise notice 'ok: B junta os próprios produtos como authenticated (deletes passam pela função)';
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Nada de A mudou com o juntar de B; a função é definer com search_path vazio
-- ---------------------------------------------------------------------------
reset role;
do $$
begin
  if (select count(*) from public.pecas where user_id = 'aaaaaaaa-8888-4000-8000-00000000000a') <> 2
     or (select count(*) from public.produtos where user_id = 'aaaaaaaa-8888-4000-8000-00000000000a' and arquivado_em is null) <> 1 then
    raise exception 'FALHOU: o juntar de B mexeu nos dados de A';
  end if;
  if (select nome from public.produtos where id = 'bbbbbbbb-8001-4000-8000-00000000000b') <> 'Burguer'
     or (select arquivado_em from public.produtos where id = 'bbbbbbbb-8001-4000-8000-00000000000b') is null then
    raise exception 'FALHOU: o produto de B que saiu deveria estar arquivado e com o nome de antes';
  end if;
  if not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = 'public.estoque_juntar_produtos(uuid, uuid)'::regprocedure) then
    raise exception 'FALHOU: estoque_juntar_produtos deveria ser security definer';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_proc p
     where p.oid = 'public.estoque_juntar_produtos(uuid, uuid)'::regprocedure
       and p.proconfig @> array['search_path=""']
  ) then
    raise exception 'FALHOU: estoque_juntar_produtos deveria ter search_path vazio';
  end if;
  if has_function_privilege('anon', 'public.estoque_juntar_produtos(uuid, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.estoque_juntar_produtos(uuid, uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.estoque_juntar_produtos(uuid, uuid)', 'execute') then
    raise exception 'FALHOU: execute só para authenticated e service_role';
  end if;
  if has_table_privilege('authenticated', 'public.pecas', 'delete')
     or has_table_privilege('authenticated', 'public.lancamento_itens', 'delete') then
    raise exception 'FALHOU: authenticated não deveria ter DELETE em pecas nem em lancamento_itens';
  end if;
  raise notice 'PRODUTOS NOMES OK';
end;
$$;

rollback;
