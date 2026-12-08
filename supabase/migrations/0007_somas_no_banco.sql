-- 0007_somas_no_banco: saldo, totais e "a receber" calculados no Postgres.
--
-- Por quê: a Data API (PostgREST) corta cada resposta em 1000 linhas por padrão.
-- O app somava no código as linhas lidas, em ordem da mais antiga para a mais
-- nova: passando de 1000, os lançamentos NOVOS sumiam das contas, sem erro.
--
-- Esta migração SÓ ADICIONA funções (nenhuma tabela ou dado muda). O app que
-- está no ar não as chama, então ela pode e DEVE ser aplicada ANTES do deploy:
-- o código novo sem elas não mostra Resumo, extrato, fiados nem a lista de
-- hoje, e a Conversa falha ao anotar.
--
-- Ordem: aplicar esta migração -> rodar supabase/tests/somas.sql -> testar o
-- preview -> merge/deploy. Não depende da 0006.
--
-- Decisões:
--   * todas as funções são SECURITY INVOKER: o RLS de lancamentos vale para
--     quem chama. Além disso, filtram por auth.uid() (o JWT). Nenhuma recebe
--     user_id do cliente;
--   * search_path vazio, com todo nome qualificado;
--   * as que devolvem somas e páginas respondem UM valor jsonb, que o limite de
--     linhas da Data API não corta. As que devolvem linhas são lidas em lotes
--     pelo app (src/lib/lancamentos/lotes.ts);
--   * as regras são as de src/lib/lancamentos/saldo.ts, pessoa.ts,
--     src/lib/extrato/extrato.ts e src/lib/chat/categoria.ts: valores em
--     centavos; anulado não conta; venda fiado fica fora do saldo e soma no
--     "a receber"; recebimento de fiado abate a dívida. Mudou lá, mude aqui;
--   * o "dia" é a coluna data, que o app já grava no dia de Brasília.

begin;

-- ---------------------------------------------------------------------------
-- 1. Texto: busca sem acento, nome da pessoa e rótulo da linha
-- ---------------------------------------------------------------------------

-- Sem acento e em minúsculas (decompõe e tira as marcas U+0300 a U+036F).
create or replace function public.meiva_sem_acento(p_texto text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select lower(
    regexp_replace(
      normalize(coalesce(p_texto, ''), NFD),
      '[' || chr(768) || '-' || chr(879) || ']', '', 'g'
    )
  );
$$;

-- Nome de quem deve, como aparece na tela: sem espaços nas pontas; vazio vira "Sem nome".
create or replace function public.meiva_nome_do_fiado(p_pessoa text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(nullif(regexp_replace(p_pessoa, '^\s+|\s+$', '', 'g'), ''), 'Sem nome');
$$;

-- Chave que agrupa nomes, igual a normalizarPessoa: "Dona Mária " -> "maria".
-- Só tratamentos ("Seu") não vira texto vazio.
create or replace function public.meiva_normalizar_pessoa(p_nome text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce(
    string_agg(t.palavra, ' ' order by t.i) filter (
      where t.palavra <> all (array['dona', 'dna', 'seu', 'sr', 'sra', 'srta', 'senhor', 'senhora', 'd'])
    ),
    string_agg(t.palavra, ' ' order by t.i),
    ''
  )
  from unnest(
    regexp_split_to_array(
      regexp_replace(public.meiva_sem_acento(p_nome), '[^a-z0-9\s]', ' ', 'g'),
      '\s+'
    )
  ) with ordinality as t (palavra, i)
  where t.palavra <> '';
$$;

-- Linha de apoio do lançamento, igual a rotuloDoLancamento (a busca olha nela).
create or replace function public.meiva_rotulo(p_natureza text, p_forma text, p_pessoa text)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case
    when p_natureza = 'venda' and p_forma = 'fiado' then coalesce('Fiado para ' || x.pessoa, 'Fiado')
    else
      case p_natureza
        when 'venda' then 'Venda'
        when 'despesa' then 'Gasto'
        when 'recebimento_fiado' then 'Recebimento'
        when 'aporte' then 'Caixa inicial'
        else 'Retirada pessoal'
      end
      || case when p_natureza = 'recebimento_fiado' and x.pessoa is not null then ' de ' || x.pessoa else '' end
      || case
           when p_forma is null then ''
           else
             case when p_natureza = 'recebimento_fiado' and x.pessoa is not null then ', ' else ' ' end
             || case p_forma
                  when 'pix' then 'no Pix'
                  when 'dinheiro' then 'no dinheiro'
                  when 'cartao' then 'no cartão'
                  when 'fiado' then 'a prazo'
                  else 'por outra forma'
                end
         end
  end
  from (select nullif(regexp_replace(p_pessoa, '^\s+|\s+$', '', 'g'), '') as pessoa) as x;
$$;

-- ---------------------------------------------------------------------------
-- 2. Resumo de um período (saldo, dia e "Como o dinheiro entrou")
-- ---------------------------------------------------------------------------
-- Datas inclusive; nulo = sem limite daquele lado. "Dinheiro no caixa" é o
-- saldo com p_de nulo.
create or replace function public.resumo_do_periodo(p_de date default null, p_ate date default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with l as (
    select
      natureza,
      tipo,
      forma_pagamento as forma,
      valor_centavos::bigint as v,
      forma_pagamento is not distinct from 'fiado' as fiado
    from public.lancamentos
    where user_id = (select auth.uid())
      and anulado_em is null
      and (p_de is null or data >= p_de)
      and (p_ate is null or data <= p_ate)
  ),
  s as (
    select
      count(*) as quantidade,
      coalesce(sum(v) filter (where not fiado and tipo = 'entrada'), 0) as entradas,
      coalesce(sum(v) filter (where not fiado and tipo = 'saida'), 0) as saidas,
      coalesce(sum(v) filter (where not fiado and natureza = 'venda'), 0) as vendas,
      coalesce(sum(v) filter (where fiado and natureza = 'venda'), 0) as vendas_fiado,
      coalesce(sum(v) filter (where not fiado and natureza = 'recebimento_fiado'), 0) as recebimentos,
      coalesce(sum(v) filter (where not fiado and natureza = 'aporte'), 0) as aportes,
      coalesce(sum(v) filter (where not fiado and natureza = 'despesa'), 0) as despesas,
      coalesce(sum(v) filter (where not fiado and natureza = 'retirada_pessoal'), 0) as retiradas,
      coalesce(sum(v) filter (where tipo = 'entrada' and forma = 'pix'), 0) as pix,
      coalesce(sum(v) filter (where tipo = 'entrada' and forma = 'dinheiro'), 0) as dinheiro,
      coalesce(sum(v) filter (where tipo = 'entrada' and forma = 'cartao'), 0) as cartao,
      coalesce(sum(v) filter (where tipo = 'entrada' and forma = 'outro'), 0) as outro,
      coalesce(sum(v) filter (where tipo = 'entrada' and forma is null), 0) as sem_forma
    from l
  )
  select jsonb_build_object(
    'resumo', jsonb_build_object(
      'entradas', s.entradas,
      'saidas', s.saidas,
      'saldo', s.entradas - s.saidas,
      'vendas', s.vendas,
      'vendasFiado', s.vendas_fiado,
      'recebimentosFiado', s.recebimentos,
      'aportes', s.aportes,
      'despesas', s.despesas,
      'retiradas', s.retiradas
    ),
    'quantidade', s.quantidade,
    'porForma', jsonb_build_object(
      'pix', s.pix,
      'dinheiro', s.dinheiro,
      'cartao', s.cartao,
      'outro', s.outro,
      'sem_forma', s.sem_forma
    )
  )
  from s;
$$;

-- ---------------------------------------------------------------------------
-- 3. Fiados: a receber por pessoa, histórico e conta em aberto
-- ---------------------------------------------------------------------------

-- Só quem ainda deve, da maior dívida para a menor. O nome mostrado é o do
-- lançamento mais recente.
create or replace function public.a_receber()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with mov as (
    select
      public.meiva_nome_do_fiado(pessoa) as nome,
      case
        when natureza = 'recebimento_fiado' then -valor_centavos::bigint
        when natureza = 'venda' and forma_pagamento = 'fiado' then valor_centavos::bigint
      end as v,
      natureza = 'venda' as compra,
      created_at,
      id
    from public.lancamentos
    where user_id = (select auth.uid())
      and anulado_em is null
      and (natureza = 'recebimento_fiado' or forma_pagamento = 'fiado')
  ),
  pessoas as (
    select
      public.meiva_normalizar_pessoa(nome) as chave,
      (array_agg(nome order by created_at desc, id desc))[1] as pessoa,
      sum(v) as valor,
      count(*) filter (where compra) as compras,
      min(created_at) as primeiro
    from mov
    where v is not null
    group by 1
    having sum(v) > 0
  )
  select jsonb_build_object(
    'total', coalesce(sum(valor), 0),
    'porPessoa', coalesce(
      jsonb_agg(
        jsonb_build_object('chave', chave, 'pessoa', pessoa, 'valor_centavos', valor, 'compras', compras)
        order by valor desc, primeiro, chave
      ),
      '[]'::jsonb
    )
  )
  from pessoas;
$$;

-- Compras fiado e pagamentos de uma pessoa (pela chave). O app lê em lotes.
create or replace function public.fiados_da_pessoa(p_chave text)
returns setof public.lancamentos
language sql
stable
security invoker
set search_path = ''
as $$
  select *
  from public.lancamentos
  where user_id = (select auth.uid())
    and anulado_em is null
    and (natureza = 'recebimento_fiado' or forma_pagamento = 'fiado')
    and public.meiva_normalizar_pessoa(public.meiva_nome_do_fiado(pessoa)) = p_chave;
$$;

-- Conta em aberto de uma pessoa (para a cobrança). Os pagamentos quitam
-- primeiro as compras mais antigas, como em contaEmAberto (cobranca.ts):
-- continua aberta a compra cuja soma acumulada passa do total pago.
create or replace function public.conta_em_aberto(p_chave text, p_recentes integer default 5)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with historico as (
    select * from public.fiados_da_pessoa(p_chave)
  ),
  pago as (
    select coalesce(sum(valor_centavos) filter (where natureza = 'recebimento_fiado'), 0) as total
    from historico
  ),
  compras as (
    select h.*, sum(h.valor_centavos) over (order by h.data, h.created_at, h.id) as acumulado
    from historico h
    where h.natureza = 'venda' and h.forma_pagamento = 'fiado'
  ),
  abertas as (
    select c.* from compras c, pago where c.acumulado > pago.total
  ),
  abatimento as (
    -- Parte já paga da compra mais antiga ainda aberta.
    select case
      when exists (select 1 from abertas)
        then pago.total - coalesce((select max(c.acumulado) from compras c where c.acumulado <= pago.total), 0)
      else 0
    end as valor
    from pago
  )
  select jsonb_build_object(
    'total', coalesce((select sum(valor_centavos) from abertas), 0) - abatimento.valor,
    'quantidade', (select count(*) from abertas),
    'desde', (select min(data) from abertas),
    'abatido', abatimento.valor,
    'recentes', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'natureza', r.natureza,
            'forma_pagamento', r.forma_pagamento,
            'valor_centavos', r.valor_centavos,
            'descricao', r.descricao,
            'data', r.data
          )
          order by r.data desc, r.created_at desc, r.id desc
        )
        from (
          select * from abertas
          order by data desc, created_at desc, id desc
          limit greatest(p_recentes, 0)
        ) r
      ),
      '[]'::jsonb
    )
  )
  from abatimento;
$$;

-- ---------------------------------------------------------------------------
-- 4. Extrato: linhas filtradas, totais e páginas por dia
-- ---------------------------------------------------------------------------

-- Os filtros do /extrato (src/lib/extrato/filtros.ts), num lugar só: tela,
-- totais, CSV, impressão e a consulta da Conversa passam por aqui.
create or replace function public.extrato_linhas(
  p_de               date,
  p_ate              date,
  p_tipo             text default 'tudo',
  p_formas           text[] default '{}',
  p_busca            text default '',
  p_incluir_anulados boolean default true
)
returns setof public.lancamentos
language sql
stable
security invoker
set search_path = ''
as $$
  select l.*
  from public.lancamentos l
  where l.user_id = (select auth.uid())
    and l.data >= p_de
    and l.data <= p_ate
    and (p_incluir_anulados or l.anulado_em is null)
    and (p_tipo is distinct from 'entrou' or l.tipo = 'entrada')
    and (p_tipo is distinct from 'saiu' or l.tipo = 'saida')
    -- "sem_forma" junta o que não tem forma informada e o "outro".
    and (
      coalesce(cardinality(p_formas), 0) = 0
      or (
        case
          when l.forma_pagamento in ('pix', 'dinheiro', 'cartao', 'fiado') then l.forma_pagamento
          else 'sem_forma'
        end
      ) = any (p_formas)
    )
    -- Cada palavra da busca precisa aparecer (em qualquer ordem), sem contar acento.
    and not exists (
      select 1
      from unnest(string_to_array(public.meiva_sem_acento(p_busca), ' ')) as b (palavra)
      where b.palavra <> ''
        and strpos(
          public.meiva_sem_acento(
            l.descricao || ' ' || coalesce(l.pessoa, '') || ' '
            || public.meiva_rotulo(l.natureza, l.forma_pagamento, l.pessoa)
          ),
          b.palavra
        ) = 0
    );
$$;

-- Totais de TUDO o que passa nos filtros (anulado não conta).
create or replace function public.extrato_totais(
  p_de     date,
  p_ate    date,
  p_tipo   text default 'tudo',
  p_formas text[] default '{}',
  p_busca  text default ''
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with s as (
    select
      count(*) as quantidade,
      coalesce(sum(valor_centavos) filter (where forma_pagamento is distinct from 'fiado' and tipo = 'entrada'), 0) as entrou,
      coalesce(sum(valor_centavos) filter (where forma_pagamento is distinct from 'fiado' and tipo = 'saida'), 0) as saiu,
      coalesce(sum(valor_centavos) filter (where forma_pagamento = 'fiado' and natureza = 'venda'), 0) as fiado
    from public.extrato_linhas(p_de, p_ate, p_tipo, p_formas, p_busca, false)
  )
  select jsonb_build_object(
    'entrou', s.entrou,
    'saiu', s.saiu,
    'saldo', s.entrou - s.saiu,
    'fiado', s.fiado,
    'quantidade', s.quantidade
  )
  from s;
$$;

-- Uma página do extrato: dias inteiros, do mais novo para o mais antigo, até
-- ter pelo menos p_por_pagina linhas (um dia nunca fica partido). Anulados vêm
-- na lista (riscados) e ficam fora dos totais do dia. p_antes é o cursor.
create or replace function public.extrato_pagina(
  p_de         date,
  p_ate        date,
  p_tipo       text default 'tudo',
  p_formas     text[] default '{}',
  p_busca      text default '',
  p_antes      date default null,
  p_por_pagina integer default 40
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with linhas as (
    select *
    from public.extrato_linhas(p_de, p_ate, p_tipo, p_formas, p_busca, true) e
    where p_antes is null or e.data < p_antes
  ),
  dias as (
    select
      data,
      count(*) filter (where anulado_em is null) as quantidade,
      coalesce(sum(valor_centavos) filter (
        where anulado_em is null and forma_pagamento is distinct from 'fiado' and tipo = 'entrada'), 0) as entrou,
      coalesce(sum(valor_centavos) filter (
        where anulado_em is null and forma_pagamento is distinct from 'fiado' and tipo = 'saida'), 0) as saiu,
      coalesce(sum(valor_centavos) filter (
        where anulado_em is null and forma_pagamento = 'fiado' and natureza = 'venda'), 0) as fiado,
      -- Quantas linhas há nos dias mais novos que este.
      coalesce(sum(count(*)) over (order by data desc rows between unbounded preceding and 1 preceding), 0) as linhas_antes
    from linhas
    group by data
  ),
  pagina as (
    select * from dias where linhas_antes < greatest(p_por_pagina, 1)
  )
  select jsonb_build_object(
    'dias', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'data', d.data,
            'totais', jsonb_build_object(
              'entrou', d.entrou,
              'saiu', d.saiu,
              'saldo', d.entrou - d.saiu,
              'fiado', d.fiado,
              'quantidade', d.quantidade
            ),
            'lancamentos', (
              select jsonb_agg(
                to_jsonb(l) - 'user_id'
                -- Mais novo primeiro; no mesmo instante, o que vale antes do anulado.
                order by l.created_at desc, (l.anulado_em is not null), l.id
              )
              from linhas l
              where l.data = d.data
            )
          )
          order by d.data desc
        )
        from pagina d
      ),
      '[]'::jsonb
    ),
    'proximo', case
      when (select count(*) from pagina) < (select count(*) from dias) then (select min(data) from pagina)
    end
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Quem pode chamar: só quem está logado
-- ---------------------------------------------------------------------------
-- Funções nascem executáveis por PUBLIC.

revoke all on function public.meiva_sem_acento(text) from public, anon;
revoke all on function public.meiva_nome_do_fiado(text) from public, anon;
revoke all on function public.meiva_normalizar_pessoa(text) from public, anon;
revoke all on function public.meiva_rotulo(text, text, text) from public, anon;
revoke all on function public.resumo_do_periodo(date, date) from public, anon;
revoke all on function public.a_receber() from public, anon;
revoke all on function public.fiados_da_pessoa(text) from public, anon;
revoke all on function public.conta_em_aberto(text, integer) from public, anon;
revoke all on function public.extrato_linhas(date, date, text, text[], text, boolean) from public, anon;
revoke all on function public.extrato_totais(date, date, text, text[], text) from public, anon;
revoke all on function public.extrato_pagina(date, date, text, text[], text, date, integer) from public, anon;

grant execute on function public.meiva_sem_acento(text) to authenticated;
grant execute on function public.meiva_nome_do_fiado(text) to authenticated;
grant execute on function public.meiva_normalizar_pessoa(text) to authenticated;
grant execute on function public.meiva_rotulo(text, text, text) to authenticated;
grant execute on function public.resumo_do_periodo(date, date) to authenticated;
grant execute on function public.a_receber() to authenticated;
grant execute on function public.fiados_da_pessoa(text) to authenticated;
grant execute on function public.conta_em_aberto(text, integer) to authenticated;
grant execute on function public.extrato_linhas(date, date, text, text[], text, boolean) to authenticated;
grant execute on function public.extrato_totais(date, date, text, text[], text) to authenticated;
grant execute on function public.extrato_pagina(date, date, text, text[], text, date, integer) to authenticated;

-- A Data API precisa reler o esquema para enxergar as funções novas.
notify pgrst, 'reload schema';

commit;
