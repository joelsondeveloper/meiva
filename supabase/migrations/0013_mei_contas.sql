-- 0013_mei_contas: contas e obrigações do MEI.
--
-- O que muda:
--   1. parametros_mei: valores legais do MEI por ano (salário mínimo, DAS,
--      vencimento, teto, tolerância), com fonte e data de conferência. NENHUM
--      desses números fica no código do app: sem linha para o ano, o app não
--      mostra número e manda conferir no Portal do Empreendedor.
--      Leitura para authenticated (não é dado pessoal); escrita só service_role.
--   2. parametros_mei_do_ano(p_ano): os parâmetros do ano (padrão: o ano de
--      hoje em America/Sao_Paulo), ou nulo.
--   3. perfil_usuario ganha o CNPJ opcional e o que o app deriva dele (se é MEI,
--      desde quando, abertura, tipo de atividade, quando foi conferido). Nada
--      além disso da consulta pública é guardado (sem endereço, sócio,
--      telefone ou e-mail). As boas-vindas ganham um passo (6 no total).
--   4. contas_recorrentes e contas_pagamentos: contas do mês (aluguel, luz, DAS).
--      RLS por dono + "só com convite"; sem DELETE para authenticated (encerrar
--      só marca encerrada_em; o histórico fica).
--   5. pagar_conta(): lançamento + pagamento numa transação só, idempotente por
--      competência. Pagar duas vezes a mesma competência não duplica a saída.
--   6. faturamento_do_ano(): soma das vendas do ano para o teto (security
--      invoker, padrão da 0007).
--   7. pendencias_estoque aceita o tipo 'conta' (lembretes de conta no chat,
--      com o mesmo mecanismo de uso único da 0009).
--
-- "Começar do zero" (0006/0012) acha as tabelas novas sozinho (têm user_id) e
-- NÃO mexe em parametros_mei (não tem user_id). supabase/tests/mei-contas.sql
-- confere isso.
--
-- Ordem: aplicar ANTES do deploy do código novo (as boas-vindas gravam o passo
-- 6, que a regra antiga recusa). Depois, rodar supabase/tests/mei-contas.sql,
-- supabase/tests/convite.sql e supabase/tests/apagar-dados.sql.
--
-- Valores de 2026 conferidos em 13/12/2026 (fontes no seed abaixo e em
-- docs/mei/parametros.md). Ano novo: docs/mei/parametros.md.

begin;

-- ---------------------------------------------------------------------------
-- 1. Parâmetros legais por ano
-- ---------------------------------------------------------------------------

create table if not exists public.parametros_mei (
  ano                                integer primary key check (ano between 2020 and 2100),
  salario_minimo_centavos            integer not null check (salario_minimo_centavos > 0),
  das_comercio_centavos              integer not null check (das_comercio_centavos > 0),
  das_servicos_centavos              integer not null check (das_servicos_centavos > 0),
  das_comercio_servicos_centavos     integer not null check (das_comercio_servicos_centavos > 0),
  das_dia_vencimento                 integer not null check (das_dia_vencimento between 1 and 28),
  teto_anual_centavos                bigint  not null check (teto_anual_centavos > 0),
  teto_mensal_proporcional_centavos  bigint  not null check (teto_mensal_proporcional_centavos > 0),
  tolerancia_percentual              integer not null check (tolerancia_percentual between 0 and 100),
  fonte_url                          text    not null check (fonte_url ~ '^https://'),
  fonte_descricao                    text    not null check (char_length(fonte_descricao) between 1 and 1000),
  conferido_em                       date    not null
);

comment on table public.parametros_mei is
  'Valores legais do MEI por ano (DAS, teto, vencimento), com fonte e data de conferência. Ano sem linha = o app não mostra número.';

alter table public.parametros_mei enable row level security;

drop policy if exists "parametros_mei: todos leem" on public.parametros_mei;
create policy "parametros_mei: todos leem" on public.parametros_mei
  for select to authenticated using (true);

revoke all on table public.parametros_mei from public, anon, authenticated;
grant select on table public.parametros_mei to authenticated;
grant select, insert, update, delete on table public.parametros_mei to service_role;

-- Só 2026. 2027 e 2028 NÃO entram aqui: os tetos já estão na LC 238/2026, mas
-- o DAS depende do salário mínimo do ano, que ainda não existe.
insert into public.parametros_mei (
  ano, salario_minimo_centavos,
  das_comercio_centavos, das_servicos_centavos, das_comercio_servicos_centavos, das_dia_vencimento,
  teto_anual_centavos, teto_mensal_proporcional_centavos, tolerancia_percentual,
  fonte_url, fonte_descricao, conferido_em
) values (
  2026, 162100,
  8205, 8605, 8705, 20,
  8100000, 675000, 20,
  'https://www8.receita.fazenda.gov.br/simplesnacional/noticias/NoticiaCompleta.aspx?id=c3b2044c-ff97-432a-b33c-ecf2a3df6dc3',
  'Receita Federal, "Atualização de valores devidos em 2026" (INSS R$ 81,05 = 5% de R$ 1.621,00; ICMS R$ 1,00; ISS R$ 5,00); '
  || 'salário mínimo: Decreto 12.797/2025 (planalto.gov.br/ccivil_03/_ato2023-2026/2025/decreto/d12797.htm); '
  || 'teto R$ 81.000,00, R$ 6.750,00 por mês de atividade e excesso de até 20%: LC 123/2006, art. 18-A (planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm); '
  || 'vencimento dia 20: Portal do Empreendedor (gov.br/empresas-e-negocios/pt-br/empreendedor).',
  date '2026-12-13'
)
on conflict (ano) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Parâmetros do ano (padrão: o ano de hoje em Brasília), ou nulo
-- ---------------------------------------------------------------------------

create or replace function public.parametros_mei_do_ano(p_ano integer default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(p)
    from public.parametros_mei p
   where p.ano = coalesce(p_ano, extract(year from (now() at time zone 'America/Sao_Paulo'))::integer);
$$;

comment on function public.parametros_mei_do_ano(integer) is
  'Parâmetros do MEI do ano pedido (padrão: o ano corrente em America/Sao_Paulo), ou nulo se o ano não foi cadastrado.';

revoke all on function public.parametros_mei_do_ano(integer) from public, anon;
grant execute on function public.parametros_mei_do_ano(integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. CNPJ opcional no perfil, e o passo novo das boas-vindas
-- ---------------------------------------------------------------------------

alter table public.perfil_usuario
  add column if not exists cnpj              text        null check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  add column if not exists mei_optante       boolean     null,
  add column if not exists mei_desde         date        null,
  add column if not exists data_abertura     date        null,
  add column if not exists atividade_tipo    text        null
    check (atividade_tipo is null or atividade_tipo in ('comercio', 'servicos', 'comercio_servicos')),
  add column if not exists cnpj_conferido_em timestamptz null;

comment on column public.perfil_usuario.cnpj is
  'CNPJ informado pela pessoa (opcional, só dígitos). Da consulta pública guardamos só o que está nesta tabela.';
comment on column public.perfil_usuario.atividade_tipo is
  'Para escolher o DAS: derivado do CNAE ou dito pela pessoa (comércio, serviços ou os dois).';

-- Boas-vindas: 1 apresentação, 2 nome, 3 o que vende, 4 fiado, 5 CNPJ, 6 teste.
alter table public.perfil_usuario drop constraint if exists perfil_usuario_boas_vindas_passo_check;
alter table public.perfil_usuario
  add constraint perfil_usuario_boas_vindas_passo_check check (boas_vindas_passo between 1 and 6);

-- Quem estava no passo de teste (o antigo 5) continua no teste (o novo 6).
update public.perfil_usuario set boas_vindas_passo = 6 where boas_vindas_passo = 5;

-- ---------------------------------------------------------------------------
-- 4. Contas do mês
-- ---------------------------------------------------------------------------

create table if not exists public.contas_recorrentes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  nome            text not null check (char_length(btrim(nome)) between 1 and 60),
  -- null = o valor muda todo mês (luz, água). O DAS também fica null: o valor
  -- vem de parametros_mei do ano da competência, nunca fixo aqui.
  valor_centavos  integer null check (valor_centavos is null or valor_centavos between 1 and 100000000),
  -- 29 a 31 em mês curto = último dia do mês (regra do app).
  dia_vencimento  integer not null check (dia_vencimento between 1 and 31),
  forma_pagamento text null check (forma_pagamento in ('pix', 'dinheiro', 'cartao', 'outro')),
  tipo            text not null default 'conta' check (tipo in ('conta', 'das')),
  ativa           boolean not null default true,
  criada_em       timestamptz not null default now(),
  encerrada_em    timestamptz null,
  check (ativa = (encerrada_em is null)),
  check (tipo <> 'das' or valor_centavos is null)
);

comment on table public.contas_recorrentes is
  'Contas que vencem todo mês (aluguel, luz, DAS). Encerrar só marca encerrada_em: o histórico fica.';

create index if not exists contas_recorrentes_user_idx on public.contas_recorrentes (user_id) where ativa;
-- Um DAS ativo por pessoa.
create unique index if not exists contas_recorrentes_um_das_idx
  on public.contas_recorrentes (user_id) where tipo = 'das' and ativa;

create table if not exists public.contas_pagamentos (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  conta_id       uuid not null references public.contas_recorrentes (id) on delete cascade,
  -- Mês da conta ('YYYY-MM'). Conta comum: o mês do vencimento. DAS: o mês de
  -- apuração (o DAS de novembro vence em 20 de dezembro).
  competencia    text not null check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- A saída no caixa. Anular essa saída (Desfazer) faz a competência voltar a
  -- "não paga"; pagar de novo troca o lançamento nesta mesma linha.
  lancamento_id  uuid not null references public.lancamentos (id) on delete cascade,
  valor_centavos integer not null check (valor_centavos > 0),
  pago_em        timestamptz not null default now(),
  unique (conta_id, competencia)
);

comment on table public.contas_pagamentos is
  'Uma linha por conta e competência paga, ligada à saída que foi lançada no caixa.';

create index if not exists contas_pagamentos_user_idx on public.contas_pagamentos (user_id, competencia);

alter table public.contas_recorrentes enable row level security;
alter table public.contas_pagamentos  enable row level security;

drop policy if exists "contas: dono lê" on public.contas_recorrentes;
create policy "contas: dono lê" on public.contas_recorrentes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "contas: dono insere" on public.contas_recorrentes;
create policy "contas: dono insere" on public.contas_recorrentes
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "contas: dono altera" on public.contas_recorrentes;
create policy "contas: dono altera" on public.contas_recorrentes
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "pagamentos: dono lê" on public.contas_pagamentos;
create policy "pagamentos: dono lê" on public.contas_pagamentos
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "pagamentos: dono insere" on public.contas_pagamentos;
create policy "pagamentos: dono insere" on public.contas_pagamentos
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "pagamentos: dono altera" on public.contas_pagamentos;
create policy "pagamentos: dono altera" on public.contas_pagamentos
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Sem convite, nada (mesma política restritiva da 0012).
drop policy if exists "só com convite" on public.contas_recorrentes;
create policy "só com convite" on public.contas_recorrentes as restrictive for all to authenticated
  using ((select public.acesso_liberado())) with check ((select public.acesso_liberado()));
drop policy if exists "só com convite" on public.contas_pagamentos;
create policy "só com convite" on public.contas_pagamentos as restrictive for all to authenticated
  using ((select public.acesso_liberado())) with check ((select public.acesso_liberado()));

revoke all on table public.contas_recorrentes from public, anon;
revoke all on table public.contas_pagamentos  from public, anon;
revoke delete on table public.contas_recorrentes from authenticated;
revoke delete on table public.contas_pagamentos  from authenticated;
grant select, insert, update on table public.contas_recorrentes to authenticated;
grant select, insert, update on table public.contas_pagamentos  to authenticated;
grant select, insert, update, delete on table public.contas_recorrentes to service_role;
grant select, insert, update, delete on table public.contas_pagamentos  to service_role;

-- ---------------------------------------------------------------------------
-- 5. Pagar uma conta: lançamento + pagamento, atômico e idempotente
-- ---------------------------------------------------------------------------
-- Roda com as permissões de quem chama (RLS do dono). Devolve
--   { ja_pago: bool, lancamento: {...}, pagamento: {...} }
-- ja_pago = true: a competência já estava paga (com a saída valendo); nada é criado.
-- A linha da conta fica travada durante a chamada: dois toques ao mesmo tempo
-- entram em fila e o segundo acha o pagamento do primeiro.

create or replace function public.pagar_conta(
  p_conta uuid,
  p_competencia text,
  p_valor_centavos integer,
  p_forma text,
  p_data date
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user  uuid := (select auth.uid());
  v_conta public.contas_recorrentes;
  v_pag   public.contas_pagamentos;
  v_lanc  public.lancamentos;
begin
  if v_user is null then
    raise exception 'pagar_conta: sem usuário logado' using errcode = '42501';
  end if;
  if p_competencia is null or p_competencia !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception 'pagar_conta: competência inválida (%)', p_competencia using errcode = '22023';
  end if;
  if p_valor_centavos is null or p_valor_centavos <= 0 or p_valor_centavos > 100000000 then
    raise exception 'pagar_conta: valor inválido' using errcode = '22023';
  end if;
  if p_forma is not null and p_forma not in ('pix', 'dinheiro', 'cartao', 'outro') then
    raise exception 'pagar_conta: forma inválida (%)', p_forma using errcode = '22023';
  end if;
  if p_data is null then
    raise exception 'pagar_conta: data vazia' using errcode = '22023';
  end if;

  select * into v_conta
    from public.contas_recorrentes c
   where c.id = p_conta and c.user_id = v_user
   for update;
  if not found then
    raise exception 'pagar_conta: conta não encontrada' using errcode = 'P0002';
  end if;

  select * into v_pag
    from public.contas_pagamentos pg
   where pg.conta_id = p_conta and pg.competencia = p_competencia;

  if found then
    select * into v_lanc from public.lancamentos l where l.id = v_pag.lancamento_id;
    if found and v_lanc.anulado_em is null then
      return jsonb_build_object('ja_pago', true, 'lancamento', to_jsonb(v_lanc), 'pagamento', to_jsonb(v_pag));
    end if;
  end if;

  insert into public.lancamentos (user_id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data)
  values (v_user, 'saida', 'despesa', p_valor_centavos, v_conta.nome, p_forma, null, p_data)
  returning * into v_lanc;

  if v_pag.id is not null then
    -- A saída de antes foi desfeita: a competência volta a valer com a nova.
    update public.contas_pagamentos
       set lancamento_id = v_lanc.id, valor_centavos = p_valor_centavos, pago_em = now()
     where id = v_pag.id
    returning * into v_pag;
  else
    insert into public.contas_pagamentos (user_id, conta_id, competencia, lancamento_id, valor_centavos)
    values (v_user, p_conta, p_competencia, v_lanc.id, p_valor_centavos)
    returning * into v_pag;
  end if;

  return jsonb_build_object('ja_pago', false, 'lancamento', to_jsonb(v_lanc), 'pagamento', to_jsonb(v_pag));
end;
$$;

comment on function public.pagar_conta(uuid, text, integer, text, date) is
  'Paga a competência de uma conta: cria a saída no caixa e o pagamento na mesma transação. Já paga = devolve o que existe, sem duplicar.';

revoke all on function public.pagar_conta(uuid, text, integer, text, date) from public, anon;
grant execute on function public.pagar_conta(uuid, text, integer, text, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Faturamento do ano (para o teto do MEI)
-- ---------------------------------------------------------------------------
-- Vendas não anuladas do ano, inclusive fiado (conta no dia da venda). Fora:
-- caixa inicial (aporte), recebimento de fiado (já contou na venda), retirada
-- e despesas. É uma ESTIMATIVA pelo que a pessoa anotou (docs/mei/teto.md).

create or replace function public.faturamento_do_ano(p_ano integer)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(l.valor_centavos::bigint), 0)::bigint
    from public.lancamentos l
   where l.user_id = (select auth.uid())
     and l.anulado_em is null
     and l.natureza = 'venda'
     and l.data >= make_date(p_ano, 1, 1)
     and l.data <  make_date(p_ano + 1, 1, 1);
$$;

comment on function public.faturamento_do_ano(integer) is
  'Soma das vendas não anuladas do ano (inclusive fiado), de quem está logado. Base da estimativa do teto do MEI.';

revoke all on function public.faturamento_do_ano(integer) from public, anon;
grant execute on function public.faturamento_do_ano(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Lembretes de conta usam as pendências da 0009
-- ---------------------------------------------------------------------------

alter table public.pendencias_estoque drop constraint if exists pendencias_estoque_tipo_check;
alter table public.pendencias_estoque
  add constraint pendencias_estoque_tipo_check check (tipo in ('contagem', 'preco', 'parecido', 'conta'));

notify pgrst, 'reload schema';

commit;
