-- 0011_produtos_nomes: nome errado de produto se corrige sem criar produto novo.
--
-- Aplicar DEPOIS da 0008 (e da 0010, por ordem). Não altera tabela: só cria e
-- troca FUNÇÕES. Sem ela o app continua funcionando, só não mostra "vendeu N
-- este mês" na lista de Produtos e o agente não consegue renomear nem juntar.
--
-- O que traz:
--   * estoque_produtos(): mesma resposta de antes + vendido_mes (peças vendidas
--     neste mês, só vendas válidas, no fuso de Brasília), somado aqui no banco;
--   * estoque_uso_produto(): o que já aconteceu com o produto (decide se
--     renomear direto é seguro ou se o agente pergunta);
--   * estoque_renomear_produto(): muda o nome E a descrição das vendas válidas
--     feitas a partir do nome antigo, numa operação só;
--   * estoque_juntar_produtos(): "Já existe 'X burguer'. Juntar os dois?":
--     move peças, itens das vendas e movimentos para o produto que fica e
--     arquiva o outro, atomicamente. Não perde nem duplica nada: a contagem do
--     produto que fica continua igual à soma dos movimentos contados.
--
-- Todas com search_path vazio e filtradas pelo auth.uid(). Só a estoque_juntar_produtos
-- é security DEFINER: ela apaga linhas de public.pecas e public.lancamento_itens, e a 0008
-- tirou o DELETE dessas tabelas de authenticated (o app nunca apaga direto). Como o definer
-- ignora a RLS, CADA leitura e escrita dela filtra pelo dono (user_id = auth.uid()).
-- As demais continuam security invoker (RLS vale).

-- ---------------------------------------------------------------------------
-- 1. Lista de produtos com as vendas do mês
-- ---------------------------------------------------------------------------
create or replace function public.estoque_produtos()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'nome', p.nome,
        'nome_normalizado', p.nome_normalizado,
        'preco_centavos', p.preco_centavos,
        'custo_centavos', p.custo_centavos,
        'arquivado_em', p.arquivado_em,
        'criado_em', p.criado_em,
        'total', c.total,
        'vendido_mes', v.vendido_mes,
        'pecas', c.pecas
      )
      order by p.nome, p.id
    ),
    '[]'::jsonb
  )
  from public.produtos p
  cross join lateral (
    select
      sum(x.contagem) as total,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', x.id,
            'produto_id', x.produto_id,
            'tamanho', x.tamanho,
            'cor', x.cor,
            'preco_centavos', x.preco_centavos,
            'contagem', x.contagem,
            'estoque_minimo', x.estoque_minimo,
            'conferir', x.conferir
          )
          order by x.criado_em, x.id
        ),
        '[]'::jsonb
      ) as pecas
    from public.pecas x
    where x.produto_id = p.id and x.user_id = (select auth.uid())
  ) c
  cross join lateral (
    -- Peças de vendas válidas (não anuladas) com data neste mês, em Brasília.
    select coalesce(sum(i.quantidade), 0)::integer as vendido_mes
      from public.lancamento_itens i
      join public.pecas x on x.id = i.peca_id
      join public.lancamentos l on l.id = i.lancamento_id
     where x.produto_id = p.id
       and i.user_id = (select auth.uid())
       and l.user_id = (select auth.uid())
       and l.natureza = 'venda'
       and l.anulado_em is null
       and l.data >= date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date
       and l.data < (date_trunc('month', (now() at time zone 'America/Sao_Paulo')) + interval '1 month')::date
  ) v
  where p.user_id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- 2. O que já aconteceu com o produto
-- ---------------------------------------------------------------------------
create or replace function public.estoque_uso_produto(p_produto uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'vendas_ativas', (
      select count(distinct l.id)
        from public.lancamento_itens i
        join public.pecas x on x.id = i.peca_id
        join public.lancamentos l on l.id = i.lancamento_id
       where x.produto_id = p_produto
         and i.user_id = (select auth.uid())
         and l.anulado_em is null
    ),
    'primeira_venda_em', (
      select min(l.created_at)
        from public.lancamento_itens i
        join public.pecas x on x.id = i.peca_id
        join public.lancamentos l on l.id = i.lancamento_id
       where x.produto_id = p_produto
         and i.user_id = (select auth.uid())
         and l.anulado_em is null
    ),
    'movimentos_proprios', (
      select count(*)
        from public.movimentos_estoque m
        join public.pecas x on x.id = m.peca_id
       where x.produto_id = p_produto
         and m.user_id = (select auth.uid())
         and m.tipo in ('contagem_inicial', 'entrada', 'ajuste', 'devolucao')
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. Renomear (e acertar a descrição das vendas)
-- ---------------------------------------------------------------------------
-- Troca o nome antigo pelo novo na descrição: só a palavra inteira, sem
-- diferenciar maiúscula ("Venda de burguer" -> "Venda de X burguer").
-- Limitação conhecida: não troca formas no plural ("blusas" quando o produto é "Blusa").
create or replace function public.estoque__trocar_nome(p_descricao text, p_antigo text, p_novo text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    case
      when btrim(p_antigo) = '' or p_antigo = p_novo then p_descricao
      else regexp_replace(
        p_descricao,
        '(?<![[:alnum:]])' || regexp_replace(btrim(p_antigo), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '(?![[:alnum:]])',
        replace(btrim(p_novo), '\', '\\'),
        'gi'
      )
    end,
    120
  );
$$;

create or replace function public.estoque_renomear_produto(p_produto uuid, p_nome text, p_nome_normalizado text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user    uuid := (select auth.uid());
  v_antigo  text;
  v_produto public.produtos;
  v_n       integer;
begin
  select nome into v_antigo from public.produtos where id = p_produto and user_id = v_user;
  if not found then
    return null;
  end if;

  -- Nome ativo repetido estoura aqui (23505, produtos_nome_ativo_unq): o app trata.
  update public.produtos
     set nome = p_nome, nome_normalizado = p_nome_normalizado, atualizado_em = now()
   where id = p_produto and user_id = v_user
  returning * into v_produto;

  update public.lancamentos l
     set descricao = public.estoque__trocar_nome(l.descricao, v_antigo, p_nome)
   where l.user_id = v_user
     and l.anulado_em is null
     and l.id in (
       select i.lancamento_id
         from public.lancamento_itens i
         join public.pecas x on x.id = i.peca_id
        where x.produto_id = p_produto and i.user_id = v_user
     )
     and l.descricao is distinct from public.estoque__trocar_nome(l.descricao, v_antigo, p_nome);
  get diagnostics v_n = row_count;

  return jsonb_build_object(
    'produto', jsonb_build_object(
      'id', v_produto.id, 'nome', v_produto.nome, 'nome_normalizado', v_produto.nome_normalizado,
      'preco_centavos', v_produto.preco_centavos, 'custo_centavos', v_produto.custo_centavos,
      'arquivado_em', v_produto.arquivado_em, 'criado_em', v_produto.criado_em),
    'descricoes', v_n
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Juntar dois produtos
-- ---------------------------------------------------------------------------
-- SECURITY DEFINER (ver o cabeçalho): roda com o dono da função, sem RLS, então TODA
-- consulta e escrita abaixo filtra por user_id = v_user (auth.uid() de quem chamou).
create or replace function public.estoque_juntar_produtos(p_de uuid, p_para uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user    uuid := (select auth.uid());
  v_de      public.produtos;
  v_para    public.produtos;
  v_peca    public.pecas;
  v_alvo    public.pecas;
  v_item    public.lancamento_itens;
  v_vendas  uuid[];
  v_pecas   integer := 0;
begin
  -- Sem pessoa logada (ex.: service_role, anon): não há dono, não há o que juntar.
  if v_user is null then return null; end if;

  select * into v_de from public.produtos where id = p_de and user_id = v_user for update;
  if not found or v_de.arquivado_em is not null then return null; end if;
  select * into v_para from public.produtos where id = p_para and user_id = v_user for update;
  if not found or v_para.arquivado_em is not null or v_para.id = v_de.id then return null; end if;

  select coalesce(array_agg(distinct l.id), '{}') into v_vendas
    from public.lancamento_itens i
    join public.pecas x on x.id = i.peca_id
    join public.lancamentos l on l.id = i.lancamento_id
   where x.produto_id = p_de
     and x.user_id = v_user and i.user_id = v_user and l.user_id = v_user
     and l.anulado_em is null;

  for v_peca in
    select * from public.pecas where produto_id = p_de and user_id = v_user order by criado_em, id
  loop
    select * into v_alvo from public.pecas
     where produto_id = p_para and user_id = v_user
       and coalesce(tamanho, '') = coalesce(v_peca.tamanho, '')
       and coalesce(cor, '') = coalesce(v_peca.cor, '');

    if not found then
      -- Combinação que só existe no produto que sai: a peça muda de produto.
      update public.pecas set produto_id = p_para, atualizado_em = now() where id = v_peca.id and user_id = v_user;
      continue;
    end if;

    -- Itens das vendas: uma peça só por venda (lancamento_itens_venda_peca_unq).
    -- Se a venda já tem a peça do produto que fica, soma com o preço médio.
    for v_item in select * from public.lancamento_itens where peca_id = v_peca.id and user_id = v_user loop
      if exists (
        select 1 from public.lancamento_itens
         where lancamento_id = v_item.lancamento_id and peca_id = v_alvo.id and user_id = v_user
      ) then
        update public.lancamento_itens a
           set quantidade = a.quantidade + v_item.quantidade,
               preco_unit_centavos = round((a.quantidade * a.preco_unit_centavos + v_item.quantidade * v_item.preco_unit_centavos)::numeric
                                           / (a.quantidade + v_item.quantidade))::integer,
               contada = a.contada or v_item.contada
         where a.lancamento_id = v_item.lancamento_id and a.peca_id = v_alvo.id and a.user_id = v_user;
        delete from public.lancamento_itens where id = v_item.id and user_id = v_user;
      else
        update public.lancamento_itens set peca_id = v_alvo.id where id = v_item.id and user_id = v_user;
      end if;
    end loop;

    update public.movimentos_estoque set peca_id = v_alvo.id where peca_id = v_peca.id and user_id = v_user;

    -- Contagem = soma dos movimentos contados: soma as duas (nenhuma contada = continua sem contar).
    update public.pecas
       set contagem = case when contagem is null and v_peca.contagem is null then null
                           else coalesce(contagem, 0) + coalesce(v_peca.contagem, 0) end,
           conferir = conferir or v_peca.conferir,
           estoque_minimo = coalesce(estoque_minimo, v_peca.estoque_minimo),
           preco_centavos = coalesce(preco_centavos, v_peca.preco_centavos),
           atualizado_em = now()
     where id = v_alvo.id and user_id = v_user;

    delete from public.pecas where id = v_peca.id and user_id = v_user;
    v_pecas := v_pecas + 1;
  end loop;

  update public.produtos
     set preco_centavos = coalesce(preco_centavos, v_de.preco_centavos),
         custo_centavos = coalesce(custo_centavos, v_de.custo_centavos),
         atualizado_em = now()
   where id = p_para and user_id = v_user;
  update public.produtos set arquivado_em = now(), atualizado_em = now() where id = p_de and user_id = v_user;

  -- A descrição das vendas que foi feita a partir do nome que saiu passa a usar o que ficou.
  update public.lancamentos l
     set descricao = public.estoque__trocar_nome(l.descricao, v_de.nome, v_para.nome)
   where l.user_id = v_user and l.id = any (v_vendas);

  return jsonb_build_object('vendas', cardinality(v_vendas), 'pecas', v_pecas);
end;
$$;

-- A função roda como dono: ninguém além de pessoas logadas e do servidor pode chamar.
revoke all on function public.estoque_juntar_produtos(uuid, uuid) from public, anon;
grant execute on function public.estoque_juntar_produtos(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Quem pode executar: só pessoas logadas (e o servidor); anon nada
-- ---------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'estoque\_%'
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
