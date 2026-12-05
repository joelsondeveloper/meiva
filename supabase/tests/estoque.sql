-- Teste do estoque (migração 0007): isolamento entre contas (RLS) e
-- consistência "contagem = soma dos movimentos contados".
--
-- Como rodar: Supabase > SQL Editor > cole este arquivo inteiro > Run.
-- (ou: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/estoque.sql)
--
-- Tudo roda dentro de UMA transação que termina em ROLLBACK: nada do banco muda.
-- Se alguma regra falhar, o script para com "FALHOU: ..." e desfaz tudo.
-- No fim, se tudo passar, aparece "ESTOQUE OK" nas mensagens (Notices).
--
-- Pré-requisito: migrações 0003, 0004 e 0007 aplicadas.
-- Os e-mails usam o domínio reservado example.test (não é de ninguém).

begin;

insert into public.convidados (email) values
  ('est-a@example.test'),
  ('est-b@example.test');

insert into auth.users (id, email, aud, role, instance_id, created_at, updated_at)
values
  ('aaaaaaaa-7777-4000-8000-00000000000a', 'est-a@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now()),
  ('bbbbbbbb-7777-4000-8000-00000000000b', 'est-b@example.test', 'authenticated', 'authenticated',
   '00000000-0000-0000-0000-000000000000', now(), now());

-- Um produto, uma peça e uma venda de B, criados pelo dono do banco.
insert into public.produtos (id, user_id, nome, nome_normalizado, preco_centavos)
values ('bbbbbbbb-7001-4000-8000-00000000000b', 'bbbbbbbb-7777-4000-8000-00000000000b', 'Saia', 'saia', 6000);
insert into public.pecas (id, user_id, produto_id, tamanho, contagem)
values ('bbbbbbbb-7002-4000-8000-00000000000b', 'bbbbbbbb-7777-4000-8000-00000000000b',
        'bbbbbbbb-7001-4000-8000-00000000000b', 'M', 5);
insert into public.movimentos_estoque (user_id, peca_id, tipo, quantidade)
values ('bbbbbbbb-7777-4000-8000-00000000000b', 'bbbbbbbb-7002-4000-8000-00000000000b', 'contagem_inicial', 5);
insert into public.lancamentos (id, user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
values ('bbbbbbbb-7003-4000-8000-00000000000b', 'bbbbbbbb-7777-4000-8000-00000000000b',
        'entrada', 'venda', 6000, 'saia de B', 'pix', '2026-12-01');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"aaaaaaaa-7777-4000-8000-00000000000a","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- 1. Consistência: o caminho completo de uma peça de A
-- ---------------------------------------------------------------------------
do $$
declare
  r        jsonb;
  v_venda  uuid;
  v_novo   uuid;
  v_peca   uuid;
  n        integer;

  venda constant jsonb := '{"lancamento":{"tipo":"entrada","natureza":"venda","valor_centavos":10000,
      "descricao":"2 blusas","forma_pagamento":"pix","pessoa":null,"data":"2026-12-01"},
    "itens":[{"nome":"Blusa","nome_normalizado":"blusa","tamanho":"M","cor":null,
      "quantidade":2,"preco_unit_centavos":5000,"preco_produto_novo":5000}]}';
begin
  -- Venda de peça nova e não contada: cria produto, peça, item e movimento informativo.
  r := public.estoque_registrar_venda(jsonb_build_array(venda));
  v_venda := (r -> 'criados' -> 0 ->> 'id')::uuid;
  v_peca := (r -> 'efeitos' -> 0 ->> 'peca_id')::uuid;
  if not (r -> 'efeitos' -> 0 ->> 'produto_criado')::boolean then raise exception 'FALHOU: produto não nasceu da venda'; end if;
  if (select contagem from public.pecas where id = v_peca) is not null then
    raise exception 'FALHOU: peça não contada ganhou contagem';
  end if;
  if (select contado from public.movimentos_estoque where lancamento_id = v_venda) then
    raise exception 'FALHOU: venda de peça não contada deveria ser só informativa';
  end if;

  -- Começa a contar com 2; a venda antiga não entra na conta.
  perform public.estoque_contar(jsonb_build_object('peca_id', v_peca), 2);

  -- Anular a venda ANTIGA (de quando não contava) não mexe na contagem.
  perform public.estoque_anular_venda(v_venda);
  if (select contagem from public.pecas where id = v_peca) <> 2 then
    raise exception 'FALHOU: anular venda não contada mexeu na contagem';
  end if;
  if public.estoque_anular_venda(v_venda) is not null then raise exception 'FALHOU: anulou duas vezes'; end if;
  perform public.estoque_restaurar_venda(v_venda);

  -- Vende 3 tendo 2: a venda é salva e a contagem fica -1, para conferir.
  r := public.estoque_registrar_venda(jsonb_build_array(jsonb_set(venda, '{itens,0,quantidade}', '3')));
  v_venda := (r -> 'criados' -> 0 ->> 'id')::uuid;
  if (select contagem from public.pecas where id = v_peca) <> -1
     or not (select conferir from public.pecas where id = v_peca) then
    raise exception 'FALHOU: venda abaixo de zero deveria ficar -1 e marcada para conferir';
  end if;

  -- Informar quantas tem: ajuste e fim do "conferir".
  perform public.estoque_contar(jsonb_build_object('peca_id', v_peca), 4);
  if (select conferir from public.pecas where id = v_peca) then raise exception 'FALHOU: conferir não saiu'; end if;

  -- Anular devolve, restaurar desconta de novo.
  perform public.estoque_anular_venda(v_venda);
  if (select contagem from public.pecas where id = v_peca) <> 7 then raise exception 'FALHOU: anular não devolveu'; end if;
  perform public.estoque_restaurar_venda(v_venda);
  if (select contagem from public.pecas where id = v_peca) <> 4 then raise exception 'FALHOU: restaurar não descontou'; end if;

  -- Corrigir de 3 para 1: ajusta só a diferença.
  r := public.estoque_substituir_venda(
    v_venda, venda -> 'lancamento',
    jsonb_build_array(jsonb_build_object('peca_id', v_peca, 'quantidade', 1, 'preco_unit_centavos', 10000)));
  v_novo := (r -> 'criado' ->> 'id')::uuid;
  if (select contagem from public.pecas where id = v_peca) <> 6 then raise exception 'FALHOU: correção errou a diferença'; end if;
  select quantidade into n from public.movimentos_estoque where lancamento_id = v_novo and tipo = 'correcao_venda';
  if n <> 2 then raise exception 'FALHOU: movimento de correção deveria ser +2, veio %', n; end if;
  -- Desfazer a correção (anula o novo, restaura o antigo) volta ao que era.
  perform public.estoque_anular_venda(v_novo);
  perform public.estoque_restaurar_venda(v_venda);
  if (select contagem from public.pecas where id = v_peca) <> 4 then raise exception 'FALHOU: desfazer a correção não fechou'; end if;

  -- Entrada com pagamento, [−] [+] e vincular item a uma venda sem itens.
  r := public.estoque_entrada(
    jsonb_build_array(jsonb_build_object('peca_id', v_peca, 'quantidade', 10)), 'entrada',
    '{"tipo":"saida","natureza":"despesa","valor_centavos":20000,"descricao":"10 blusas","forma_pagamento":"pix","pessoa":null,"data":"2026-12-01"}');
  if r -> 'despesa' ->> 'id' is null then raise exception 'FALHOU: entrada não anotou o pagamento'; end if;
  perform public.estoque_ajustar(v_peca, -1);
  perform public.estoque_ajustar(v_peca, 1);
  if public.estoque_ajustar(v_peca, -1000) is not null then raise exception 'FALHOU: [−] passou de zero'; end if;

  insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, data)
  values ('aaaaaaaa-7777-4000-8000-00000000000a', 'entrada', 'venda', 5000, 'blusinha', 'pix', '2026-12-01')
  returning id into v_novo;
  perform public.estoque_vincular_itens(v_novo,
    jsonb_build_array(jsonb_build_object('peca_id', v_peca, 'quantidade', 1, 'preco_unit_centavos', 5000)));

  -- A prova: contagem = soma dos movimentos contados, em toda peça contada.
  select count(*) into n from public.pecas p
   where p.contagem is not null
     and p.contagem <> (select coalesce(sum(m.quantidade), 0) from public.movimentos_estoque m
                         where m.peca_id = p.id and m.contado);
  if n <> 0 then raise exception 'FALHOU: % peça(s) com contagem diferente da soma dos movimentos', n; end if;
  if (select contagem from public.pecas where id = v_peca) <> 13 then raise exception 'FALHOU: contagem final errada'; end if;
  raise notice 'ok: venda, contagem, anular, restaurar, corrigir, entrada e vínculo fecham com os movimentos';
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Isolamento: A não vê nem mexe em nada de B
-- ---------------------------------------------------------------------------
do $$
declare
  n integer;
  t text;
begin
  select count(*) into n from public.produtos where user_id = 'bbbbbbbb-7777-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: A leu produto de B'; end if;
  select count(*) into n from public.pecas where user_id = 'bbbbbbbb-7777-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: A leu peça de B'; end if;
  select count(*) into n from public.movimentos_estoque where user_id = 'bbbbbbbb-7777-4000-8000-00000000000b';
  if n <> 0 then raise exception 'FALHOU: A leu movimento de B'; end if;

  update public.pecas set contagem = 999 where id = 'bbbbbbbb-7002-4000-8000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHOU: A alterou peça de B'; end if;

  begin
    perform public.estoque_contar('{"peca_id":"bbbbbbbb-7002-4000-8000-00000000000b"}', 1);
    raise exception 'FALHOU: A contou peça de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  begin
    perform public.estoque_criar_peca('{"produto_id":"bbbbbbbb-7001-4000-8000-00000000000b","tamanho":"G"}');
    raise exception 'FALHOU: A criou peça no produto de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  if public.estoque_anular_venda('bbbbbbbb-7003-4000-8000-00000000000b') is not null then
    raise exception 'FALHOU: A anulou venda de B';
  end if;
  if public.estoque_ajustar('bbbbbbbb-7002-4000-8000-00000000000b', 1) is not null then
    raise exception 'FALHOU: A ajustou peça de B';
  end if;

  -- Não liga a própria peça à venda de B, nem grava em nome de B.
  begin
    insert into public.lancamento_itens (user_id, lancamento_id, peca_id, quantidade, preco_unit_centavos)
    select 'aaaaaaaa-7777-4000-8000-00000000000a', 'bbbbbbbb-7003-4000-8000-00000000000b', id, 1, 1
      from public.pecas limit 1;
    raise exception 'FALHOU: A ligou item à venda de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  begin
    insert into public.produtos (user_id, nome, nome_normalizado)
    values ('bbbbbbbb-7777-4000-8000-00000000000b', 'Golpe', 'golpe');
    raise exception 'FALHOU: A criou produto em nome de B';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;

  -- Histórico não se apaga.
  foreach t in array array['produtos', 'pecas', 'lancamento_itens', 'movimentos_estoque'] loop
    begin
      execute format('delete from public.%I', t);
      get diagnostics n = row_count;
      if n <> 0 then raise exception 'FALHOU: A apagou % linha(s) de %', n, t; end if;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  raise notice 'ok: A não lê, não altera e não apaga o que é de B (nem o próprio histórico)';
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. anon não acessa nada
-- ---------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  t text;
  n integer;
begin
  foreach t in array array['produtos', 'pecas', 'lancamento_itens', 'movimentos_estoque'] loop
    begin
      execute format('select count(*) from public.%I', t) into n;
      if n <> 0 then raise exception 'FALHOU: anon leu %', t; end if;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  begin
    perform public.estoque_contar('{"peca_id":"bbbbbbbb-7002-4000-8000-00000000000b"}', 1);
    raise exception 'FALHOU: anon executou uma operação de estoque';
  exception when others then
    if sqlerrm like 'FALHOU%' then raise; end if;
  end;
  raise notice 'ok: anon fora';
end;
$$;

reset role;

do $$
begin
  if (select contagem from public.pecas where id = 'bbbbbbbb-7002-4000-8000-00000000000b') <> 5 then
    raise exception 'FALHOU: a peça de B mudou';
  end if;
  raise notice 'ESTOQUE OK';
end;
$$;

rollback;
