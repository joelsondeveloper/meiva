-- 0008_estoque: produtos, peças (produto + tamanho + cor), itens das vendas e
-- movimentos de estoque.
--
-- Ordem de aplicação: 0005 -> 0006 (apagar dados) -> 0007 (somas no banco) ->
-- 0008 (esta). Esta não usa nada da 0007.
-- Depois de aplicar, rodar supabase/tests/estoque.sql.
--
-- Esta migração SÓ ADICIONA (tabelas e funções novas, mais um índice único em
-- lancamentos para as chaves estrangeiras). O app que está no ar não lê nada
-- daqui, então ela pode ser aplicada ANTES do merge. Sem ela, o código novo
-- continua anotando vendas como antes (sem itens).
--
-- Decisões:
--   * valores em centavos; nada aqui muda regra de dinheiro;
--   * "peça" é a combinação produto + tamanho + cor; sem tamanho e cor é a
--     peça padrão do produto;
--   * contagem null = a pessoa nunca informou quantas tem: não se conta;
--   * todo efeito vira linha em movimentos_estoque. `contado` diz se aquele
--     movimento mexeu na contagem: a contagem de uma peça é sempre a soma das
--     quantidades dos movimentos com contado = true;
--   * a venda NUNCA é barrada por estoque: a contagem pode ficar negativa, e a
--     peça fica marcada como "conferir" até a pessoa informar quantas tem;
--   * uma linha por peça em cada venda (restrição única): a mesma peça dita
--     duas vezes na frase soma a quantidade, e ligar de novo uma peça que já
--     está na venda não baixa o estoque outra vez;
--   * nada é apagado pelo app: sem DELETE para authenticated. Quem apaga é o
--     servidor (service_role), em "Começar do zero" e "Apagar minha conta"
--     (0006): por isso toda tabela tem user_id com cascade e delete para ele;
--   * totais são somados aqui, nunca no app, e as listas saem como UM valor
--     jsonb, que o limite de 1000 linhas da Data API não corta;
--   * quem mexe em contagem faz tudo numa função (uma transação por operação),
--     com security invoker: o RLS de quem chamou continua valendo.

-- ---------------------------------------------------------------------------
-- 0. Chave (id, user_id) em lancamentos, para ninguém ligar item à venda alheia
-- ---------------------------------------------------------------------------
create unique index if not exists lancamentos_id_user_unq on public.lancamentos (id, user_id);

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------
create table if not exists public.produtos (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  nome             text not null check (char_length(nome) between 1 and 80),
  -- Minúsculas, sem acento e no singular simples (src/lib/estoque/normalizacao.ts).
  nome_normalizado text not null check (char_length(nome_normalizado) between 1 and 80),
  preco_centavos   integer null check (preco_centavos > 0),
  -- Só guardado; a margem fica para depois.
  custo_centavos   integer null check (custo_centavos > 0),
  arquivado_em     timestamptz null,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now(),
  unique (id, user_id)
);
comment on table public.produtos is 'Produtos de cada pessoa. Nascem das vendas; arquivar só esconde.';

-- Um nome ativo por pessoa (o arquivado libera o nome).
create unique index if not exists produtos_nome_ativo_unq
  on public.produtos (user_id, nome_normalizado) where arquivado_em is null;
create index if not exists produtos_user_idx on public.produtos (user_id);

create table if not exists public.pecas (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  produto_id     uuid not null,
  tamanho        text null check (tamanho is null or char_length(tamanho) between 1 and 20),
  cor            text null check (cor is null or char_length(cor) between 1 and 30),
  -- Só quando for diferente do preço do produto.
  preco_centavos integer null check (preco_centavos > 0),
  -- null = não contada. Negativa = vendeu mais do que a contagem dizia.
  contagem       integer null,
  estoque_minimo integer null check (estoque_minimo >= 0),
  conferir       boolean not null default false,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  unique (id, user_id),
  foreign key (produto_id, user_id) references public.produtos (id, user_id) on delete cascade
);
comment on table public.pecas is 'Cada combinação produto + tamanho + cor, com a contagem atual.';

create unique index if not exists pecas_combinacao_unq
  on public.pecas (produto_id, coalesce(tamanho, ''), coalesce(cor, ''));
create index if not exists pecas_user_idx on public.pecas (user_id);
create index if not exists pecas_produto_idx on public.pecas (produto_id);

create table if not exists public.lancamento_itens (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  lancamento_id       uuid not null,
  peca_id             uuid not null,
  quantidade          integer not null check (quantidade > 0),
  preco_unit_centavos integer not null check (preco_unit_centavos >= 0),
  -- A venda baixou a contagem? (peça não contada: false). Anular e restaurar
  -- só mexem na contagem dos itens com true.
  contada             boolean not null default false,
  criado_em           timestamptz not null default now(),
  constraint lancamento_itens_venda_peca_unq unique (lancamento_id, peca_id),
  foreign key (lancamento_id, user_id) references public.lancamentos (id, user_id) on delete cascade,
  foreign key (peca_id, user_id) references public.pecas (id, user_id) on delete cascade
);
comment on table public.lancamento_itens is 'Liga cada venda às peças vendidas.';

create index if not exists lancamento_itens_user_idx on public.lancamento_itens (user_id);
create index if not exists lancamento_itens_peca_idx on public.lancamento_itens (peca_id);

create table if not exists public.movimentos_estoque (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  peca_id       uuid not null,
  tipo          text not null check (tipo in (
    'contagem_inicial', 'entrada', 'venda', 'ajuste', 'devolucao',
    'anulacao_venda', 'restauracao_venda', 'correcao_venda'
  )),
  -- Com sinal: entrou é positivo, saiu é negativo.
  quantidade    integer not null,
  -- false = só histórico (a peça não estava sendo contada).
  contado       boolean not null default true,
  lancamento_id uuid null,
  observacao    text null check (observacao is null or char_length(observacao) <= 200),
  -- clock_timestamp: vários movimentos na mesma transação ficam em ordem.
  criado_em     timestamptz not null default clock_timestamp(),
  foreign key (peca_id, user_id) references public.pecas (id, user_id) on delete cascade,
  foreign key (lancamento_id, user_id) references public.lancamentos (id, user_id)
    on delete set null (lancamento_id)
);
comment on table public.movimentos_estoque is 'Histórico de estoque: todo efeito vira movimento e nunca é apagado pelo app.';

create index if not exists movimentos_estoque_user_idx on public.movimentos_estoque (user_id);
create index if not exists movimentos_estoque_peca_idx on public.movimentos_estoque (peca_id, criado_em desc);
create index if not exists movimentos_estoque_lancamento_idx on public.movimentos_estoque (lancamento_id);

-- ---------------------------------------------------------------------------
-- 2. RLS por dono; anon nada; sem DELETE para authenticated
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['produtos', 'pecas', 'lancamento_itens', 'movimentos_estoque'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s: dono lê" on public.%I', t, t);
    execute format('create policy "%s: dono lê" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t, t);
    execute format('drop policy if exists "%s: dono insere" on public.%I', t, t);
    execute format('create policy "%s: dono insere" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t, t);
    execute format('drop policy if exists "%s: dono altera" on public.%I', t, t);
    execute format('create policy "%s: dono altera" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t, t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('revoke delete on table public.%I from authenticated', t);
    execute format('grant select, insert, update on table public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Funções de apoio (usadas pelas operações abaixo)
-- ---------------------------------------------------------------------------

-- Acha ou cria a peça descrita em p e devolve a linha travada.
-- p: { peca_id } | { produto_id, tamanho, cor } |
--    { nome, nome_normalizado, tamanho, cor, preco_produto_novo }
create or replace function public.estoque__garantir_peca(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid            uuid := (select auth.uid());
  v_produto      public.produtos%rowtype;
  v_peca         uuid;
  produto_criado boolean := false;
  peca_criada    boolean := false;
  v_tamanho      text := nullif(p ->> 'tamanho', '');
  v_cor          text := nullif(p ->> 'cor', '');
  v_preco        integer := (p ->> 'preco_produto_novo')::integer;
begin
  if uid is null then raise exception 'sem sessão'; end if;

  if p ->> 'peca_id' is not null then
    select id into v_peca from public.pecas
     where id = (p ->> 'peca_id')::uuid and user_id = uid for update;
    if v_peca is null then raise exception 'peça não encontrada'; end if;
    return jsonb_build_object('peca_id', v_peca, 'produto_criado', false, 'peca_criada', false);
  end if;

  if p ->> 'produto_id' is not null then
    select * into v_produto from public.produtos
     where id = (p ->> 'produto_id')::uuid and user_id = uid for update;
    if v_produto.id is null then raise exception 'produto não encontrado'; end if;
  else
    insert into public.produtos (user_id, nome, nome_normalizado, preco_centavos)
    values (uid, p ->> 'nome', p ->> 'nome_normalizado', v_preco)
    on conflict do nothing
    returning * into v_produto;
    if v_produto.id is null then
      select * into v_produto from public.produtos
       where user_id = uid and nome_normalizado = p ->> 'nome_normalizado' and arquivado_em is null
       for update;
      if v_produto.id is null then raise exception 'não consegui criar o produto'; end if;
    else
      produto_criado := true;
    end if;
  end if;

  if v_produto.preco_centavos is null and v_preco is not null then
    update public.produtos set preco_centavos = v_preco, atualizado_em = now()
     where id = v_produto.id and user_id = uid;
  end if;

  insert into public.pecas (user_id, produto_id, tamanho, cor)
  values (uid, v_produto.id, v_tamanho, v_cor)
  on conflict do nothing
  returning id into v_peca;
  if v_peca is null then
    select id into v_peca from public.pecas
     where produto_id = v_produto.id and user_id = uid
       and coalesce(tamanho, '') = coalesce(v_tamanho, '')
       and coalesce(cor, '') = coalesce(v_cor, '')
     for update;
  else
    peca_criada := true;
  end if;

  return jsonb_build_object('peca_id', v_peca, 'produto_criado', produto_criado, 'peca_criada', peca_criada);
end;
$$;

-- Retrato de uma peça depois da operação (o que a tela e o agente ecoam).
create or replace function public.estoque__efeito(
  p_peca uuid, p_quantidade integer, p_contada boolean, p_antes integer,
  p_garantia jsonb, p_lancamento uuid
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'peca_id', pc.id,
    'produto_id', pr.id,
    'produto_nome', pr.nome,
    'tamanho', pc.tamanho,
    'cor', pc.cor,
    'preco_centavos', coalesce(pc.preco_centavos, pr.preco_centavos),
    'quantidade', p_quantidade,
    'contada', p_contada,
    'antes', p_antes,
    'contagem', pc.contagem,
    'estoque_minimo', pc.estoque_minimo,
    'produto_criado', coalesce((p_garantia ->> 'produto_criado')::boolean, false),
    'peca_criada', coalesce((p_garantia ->> 'peca_criada')::boolean, false),
    'lancamento_id', p_lancamento
  )
  from public.pecas pc
  join public.produtos pr on pr.id = pc.produto_id
  where pc.id = p_peca
$$;

-- Soma p_quantidade (com sinal) à contagem, se a peça é contada, e grava o movimento.
create or replace function public.estoque__movimentar(
  p_peca uuid, p_tipo text, p_quantidade integer, p_contado boolean,
  p_lancamento uuid, p_observacao text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if p_contado then
    update public.pecas
       set contagem = contagem + p_quantidade,
           conferir = conferir or contagem + p_quantidade < 0,
           atualizado_em = now()
     where id = p_peca and user_id = uid and contagem is not null;
    if not found then raise exception 'peça sem contagem'; end if;
  end if;
  insert into public.movimentos_estoque (user_id, peca_id, tipo, quantidade, contado, lancamento_id, observacao)
  values (uid, p_peca, p_tipo, p_quantidade, p_contado, p_lancamento, p_observacao);
end;
$$;

-- Grava uma peça numa venda. Se ela já está lá (dita duas vezes na frase),
-- soma a quantidade e fica o preço médio por peça.
create or replace function public.estoque__gravar_item(
  p_lancamento uuid, p_peca uuid, p_quantidade integer, p_preco integer, p_contada boolean
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.lancamento_itens as i
    (user_id, lancamento_id, peca_id, quantidade, preco_unit_centavos, contada)
  values ((select auth.uid()), p_lancamento, p_peca, p_quantidade, p_preco, p_contada)
  on conflict (lancamento_id, peca_id) do update set
    preco_unit_centavos = round(
      (i.quantidade::numeric * i.preco_unit_centavos + excluded.quantidade::numeric * excluded.preco_unit_centavos)
      / (i.quantidade + excluded.quantidade))::integer,
    quantidade = i.quantidade + excluded.quantidade,
    contada = i.contada or excluded.contada
$$;

-- Um item de venda: garante a peça, grava o item e a baixa. Peça listada em
-- p_ja_ligadas fica como está, e a função devolve null.
create or replace function public.estoque__vender(
  p_lancamento uuid, p_item jsonb, p_ja_ligadas uuid[] default '{}'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid       uuid := (select auth.uid());
  g         jsonb := public.estoque__garantir_peca(p_item);
  v_peca    uuid := (g ->> 'peca_id')::uuid;
  v_qtd     integer := (p_item ->> 'quantidade')::integer;
  v_antes   integer;
  v_contada boolean;
begin
  if v_peca = any (p_ja_ligadas) then return null; end if;
  select contagem into v_antes from public.pecas where id = v_peca and user_id = uid;
  v_contada := v_antes is not null;
  perform public.estoque__gravar_item(
    p_lancamento, v_peca, v_qtd, (p_item ->> 'preco_unit_centavos')::integer, v_contada);
  perform public.estoque__movimentar(v_peca, 'venda', -v_qtd, v_contada, p_lancamento);
  return public.estoque__efeito(v_peca, -v_qtd, v_contada, v_antes, g, p_lancamento);
end;
$$;

-- Linha de lançamento no formato que o app usa.
create or replace function public.estoque__lancamento(p public.lancamentos)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'tipo', p.tipo, 'natureza', p.natureza, 'valor_centavos', p.valor_centavos,
    'descricao', p.descricao, 'forma_pagamento', p.forma_pagamento, 'pessoa', p.pessoa,
    'data', p.data, 'created_at', p.created_at, 'anulado_em', p.anulado_em
  )
$$;

create or replace function public.estoque__inserir_lancamento(p jsonb, p_created_at timestamptz default null)
returns public.lancamentos
language sql
security invoker
set search_path = ''
as $$
  insert into public.lancamentos
    (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, created_at)
  values (
    (select auth.uid()), p ->> 'tipo', p ->> 'natureza', (p ->> 'valor_centavos')::integer,
    p ->> 'descricao', p ->> 'forma_pagamento', p ->> 'pessoa', (p ->> 'data')::date,
    coalesce(p_created_at, now())
  )
  returning *
$$;

-- ---------------------------------------------------------------------------
-- 4. Operações (uma função, uma transação)
-- ---------------------------------------------------------------------------

-- p_vendas: [{ "lancamento": {...}, "itens": [ {...} ] }]
create or replace function public.estoque_registrar_venda(p_vendas jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_venda   jsonb;
  v_item    jsonb;
  v_linha   public.lancamentos;
  criados   jsonb := '[]'::jsonb;
  efeitos   jsonb := '[]'::jsonb;
  n         integer := 0;
begin
  if (select auth.uid()) is null then raise exception 'sem sessão'; end if;
  for v_venda in select value from jsonb_array_elements(p_vendas) loop
    -- Um microssegundo entre elas: a ordem do dia fica a mesma da frase.
    v_linha := public.estoque__inserir_lancamento(v_venda -> 'lancamento', now() + (n * interval '1 microsecond'));
    n := n + 1;
    criados := criados || public.estoque__lancamento(v_linha);
    for v_item in select value from jsonb_array_elements(coalesce(v_venda -> 'itens', '[]'::jsonb)) loop
      if v_linha.natureza <> 'venda' then raise exception 'só venda tem itens'; end if;
      efeitos := efeitos || public.estoque__vender(v_linha.id, v_item);
    end loop;
  end loop;
  return jsonb_build_object('criados', criados, 'efeitos', efeitos);
end;
$$;

-- Liga peças a uma venda já anotada (ex.: depois de responder "é o mesmo produto").
-- Peça que já estava na venda é ignorada: efeitos vazio = nada mudou.
create or replace function public.estoque_vincular_itens(p_lancamento uuid, p_itens jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := (select auth.uid());
  v_item  jsonb;
  v_ja    uuid[];
  v_feito jsonb;
  efeitos jsonb := '[]'::jsonb;
begin
  perform 1 from public.lancamentos
    where id = p_lancamento and user_id = uid and natureza = 'venda' and anulado_em is null
    for update;
  if not found then return null; end if;
  -- Lido DEPOIS de travar a venda: uma segunda chamada ao mesmo tempo espera
  -- aqui e então enxerga o que a primeira ligou.
  v_ja := array(select peca_id from public.lancamento_itens
                 where lancamento_id = p_lancamento and user_id = uid);
  for v_item in select value from jsonb_array_elements(p_itens) loop
    v_feito := public.estoque__vender(p_lancamento, v_item, v_ja);
    if v_feito is not null then efeitos := efeitos || v_feito; end if;
  end loop;
  return jsonb_build_object('efeitos', efeitos);
end;
$$;

-- Anula e devolve as peças. null se não existe ou já estava anulado.
create or replace function public.estoque_anular_venda(p_lancamento uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := (select auth.uid());
  v_linha public.lancamentos;
  it      public.lancamento_itens;
  v_antes integer;
  efeitos jsonb := '[]'::jsonb;
begin
  update public.lancamentos set anulado_em = now()
   where id = p_lancamento and user_id = uid and anulado_em is null
   returning * into v_linha;
  if v_linha.id is null then return null; end if;
  for it in select * from public.lancamento_itens
             where lancamento_id = p_lancamento and user_id = uid order by criado_em, id loop
    select contagem into v_antes from public.pecas where id = it.peca_id and user_id = uid for update;
    perform public.estoque__movimentar(it.peca_id, 'anulacao_venda', it.quantidade, it.contada, p_lancamento);
    efeitos := efeitos || public.estoque__efeito(it.peca_id, it.quantidade, it.contada, v_antes, '{}'::jsonb, p_lancamento);
  end loop;
  return jsonb_build_object('lancamento', public.estoque__lancamento(v_linha), 'efeitos', efeitos);
end;
$$;

-- Restaura e desconta de novo. null se não existe ou não estava anulado.
create or replace function public.estoque_restaurar_venda(p_lancamento uuid)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := (select auth.uid());
  v_linha public.lancamentos;
  it      public.lancamento_itens;
  v_antes integer;
  efeitos jsonb := '[]'::jsonb;
begin
  update public.lancamentos set anulado_em = null
   where id = p_lancamento and user_id = uid and anulado_em is not null
   returning * into v_linha;
  if v_linha.id is null then return null; end if;
  for it in select * from public.lancamento_itens
             where lancamento_id = p_lancamento and user_id = uid order by criado_em, id loop
    select contagem into v_antes from public.pecas where id = it.peca_id and user_id = uid for update;
    perform public.estoque__movimentar(it.peca_id, 'restauracao_venda', -it.quantidade, it.contada, p_lancamento);
    efeitos := efeitos || public.estoque__efeito(it.peca_id, -it.quantidade, it.contada, v_antes, '{}'::jsonb, p_lancamento);
  end loop;
  return jsonb_build_object('lancamento', public.estoque__lancamento(v_linha), 'efeitos', efeitos);
end;
$$;

-- Corrigir: anula o antigo, cria o novo com os itens dados e ajusta SÓ a
-- diferença na contagem (movimento correcao_venda). null se já estava anulado.
create or replace function public.estoque_substituir_venda(p_lancamento uuid, p_novo jsonb, p_itens jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid       uuid := (select auth.uid());
  v_antigo  public.lancamentos;
  v_novo    public.lancamentos;
  v_item    jsonb;
  g         jsonb;
  v_peca    uuid;
  v_contada boolean;
  garantias jsonb := '{}'::jsonb;
  r         record;
  v_antes   integer;
  efeitos   jsonb := '[]'::jsonb;
begin
  update public.lancamentos set anulado_em = now()
   where id = p_lancamento and user_id = uid and anulado_em is null
   returning * into v_antigo;
  if v_antigo.id is null then return null; end if;
  v_novo := public.estoque__inserir_lancamento(p_novo, v_antigo.created_at);

  for v_item in select value from jsonb_array_elements(p_itens) loop
    g := public.estoque__garantir_peca(v_item);
    v_peca := (g ->> 'peca_id')::uuid;
    -- Peça que já estava na venda mantém o que valia; peça nova na venda: conta se está contada agora.
    select bool_or(contada) into v_contada from public.lancamento_itens
     where lancamento_id = p_lancamento and peca_id = v_peca and user_id = uid;
    if v_contada is null then
      select contagem is not null into v_contada from public.pecas where id = v_peca and user_id = uid;
    end if;
    perform public.estoque__gravar_item(
      v_novo.id, v_peca, (v_item ->> 'quantidade')::integer,
      (v_item ->> 'preco_unit_centavos')::integer, v_contada);
    garantias := jsonb_set(garantias, array[v_peca::text], g);
  end loop;

  for r in
    select peca_id,
           sum(case when lancamento_id = p_lancamento then quantidade else 0 end)::integer as qtd_antes,
           sum(case when lancamento_id = v_novo.id then quantidade else 0 end)::integer as qtd_depois,
           bool_or(contada) as contada
      from public.lancamento_itens
     where user_id = uid and lancamento_id in (p_lancamento, v_novo.id)
     group by peca_id
     order by peca_id
  loop
    if r.qtd_antes <> r.qtd_depois then
      select contagem into v_antes from public.pecas where id = r.peca_id and user_id = uid for update;
      perform public.estoque__movimentar(r.peca_id, 'correcao_venda', r.qtd_antes - r.qtd_depois, r.contada, v_novo.id);
      efeitos := efeitos || public.estoque__efeito(
        r.peca_id, r.qtd_antes - r.qtd_depois, r.contada, v_antes,
        coalesce(garantias -> r.peca_id::text, '{}'::jsonb), v_novo.id);
    end if;
  end loop;

  select * into v_antigo from public.lancamentos where id = p_lancamento and user_id = uid;
  return jsonb_build_object(
    'anulado', public.estoque__lancamento(v_antigo),
    'criado', public.estoque__lancamento(v_novo),
    'efeitos', efeitos
  );
end;
$$;

-- Chegada de peças (compra) ou devolução; opcionalmente anota o que foi pago.
create or replace function public.estoque_entrada(p_itens jsonb, p_tipo text, p_despesa jsonb default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid       uuid := (select auth.uid());
  v_despesa public.lancamentos;
  v_item    jsonb;
  g         jsonb;
  v_peca    uuid;
  v_qtd     integer;
  v_antes   integer;
  efeitos   jsonb := '[]'::jsonb;
begin
  if uid is null then raise exception 'sem sessão'; end if;
  if p_tipo not in ('entrada', 'devolucao') then raise exception 'tipo de entrada inválido'; end if;
  if p_despesa is not null and jsonb_typeof(p_despesa) = 'object' then
    if p_despesa ->> 'tipo' <> 'saida' then raise exception 'o pagamento de uma entrada é uma saída'; end if;
    v_despesa := public.estoque__inserir_lancamento(p_despesa);
  end if;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    v_qtd := (v_item ->> 'quantidade')::integer;
    if v_qtd is null or v_qtd <= 0 then raise exception 'quantidade inválida'; end if;
    g := public.estoque__garantir_peca(v_item);
    v_peca := (g ->> 'peca_id')::uuid;
    select contagem into v_antes from public.pecas where id = v_peca and user_id = uid;
    perform public.estoque__movimentar(v_peca, p_tipo, v_qtd, v_antes is not null, v_despesa.id);
    efeitos := efeitos || public.estoque__efeito(v_peca, v_qtd, v_antes is not null, v_antes, g, v_despesa.id);
  end loop;
  return jsonb_build_object(
    'despesa', case when v_despesa.id is null then null else public.estoque__lancamento(v_despesa) end,
    'efeitos', efeitos
  );
end;
$$;

-- "Tenho 8": começa a contar (contagem_inicial) ou acerta (ajuste). Tira o "conferir".
create or replace function public.estoque_contar(p_item jsonb, p_contagem integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := (select auth.uid());
  g       jsonb;
  v_peca  uuid;
  v_antes integer;
  v_qtd   integer;
begin
  if p_contagem is null or p_contagem < 0 or p_contagem > 100000 then raise exception 'contagem inválida'; end if;
  g := public.estoque__garantir_peca(p_item);
  v_peca := (g ->> 'peca_id')::uuid;
  select contagem into v_antes from public.pecas where id = v_peca and user_id = uid;
  v_qtd := p_contagem - coalesce(v_antes, 0);
  update public.pecas set contagem = p_contagem, conferir = false, atualizado_em = now()
   where id = v_peca and user_id = uid;
  insert into public.movimentos_estoque (user_id, peca_id, tipo, quantidade, contado)
  values (uid, v_peca, case when v_antes is null then 'contagem_inicial' else 'ajuste' end, v_qtd, true);
  return public.estoque__efeito(v_peca, v_qtd, true, v_antes, g, null);
end;
$$;

-- Botões [−] [+]. null se a peça não é contada ou se ficaria abaixo de zero ao tirar.
create or replace function public.estoque_ajustar(p_peca uuid, p_delta integer)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := (select auth.uid());
  v_antes integer;
begin
  select contagem into v_antes from public.pecas where id = p_peca and user_id = uid for update;
  if v_antes is null or p_delta = 0 or (p_delta < 0 and v_antes + p_delta < 0) then return null; end if;
  perform public.estoque__movimentar(p_peca, 'ajuste', p_delta, true, null);
  return public.estoque__efeito(p_peca, p_delta, true, v_antes, '{}'::jsonb, null);
end;
$$;

-- Produto ou tamanho/cor cadastrado à mão (sem mexer em contagem).
create or replace function public.estoque_criar_peca(p_item jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  g jsonb := public.estoque__garantir_peca(p_item);
begin
  return public.estoque__efeito((g ->> 'peca_id')::uuid, 0, false, null, g, null);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Leituras: um valor jsonb só, com os totais somados no banco
-- ---------------------------------------------------------------------------

-- Todos os produtos de quem chama (arquivados também), com as peças.
-- total = soma das contagens; null quando nenhuma peça é contada.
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
  where p.user_id = (select auth.uid());
$$;

-- As peças de cada venda pedida, com o nome do produto.
create or replace function public.estoque_itens_de(p_lancamentos uuid[])
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'lancamento_id', i.lancamento_id,
        'peca_id', i.peca_id,
        'quantidade', i.quantidade,
        'preco_unit_centavos', i.preco_unit_centavos,
        'contada', i.contada,
        'produto_id', pr.id,
        'produto_nome', pr.nome,
        'tamanho', pc.tamanho,
        'cor', pc.cor
      )
      order by i.criado_em, i.id
    ),
    '[]'::jsonb
  )
  from public.lancamento_itens i
  join public.pecas pc on pc.id = i.peca_id
  join public.produtos pr on pr.id = pc.produto_id
  where i.user_id = (select auth.uid())
    and i.lancamento_id = any (p_lancamentos);
$$;

-- ---------------------------------------------------------------------------
-- 6. Quem pode executar: só pessoas logadas (e o servidor); anon nada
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

-- A Data API precisa reler o esquema para enxergar as funções novas.
notify pgrst, 'reload schema';
