-- 0005_habilidades: boas-vindas, habilidades (funções extras que a pessoa liga)
-- e o registro das sugestões da MEIva.
--
-- Esta migração SÓ ADICIONA (tabelas novas + uma função de preenchimento).
-- O app que está no ar hoje não lê nada daqui, então ela pode ser aplicada
-- ANTES do merge. O código novo, se não encontrar as tabelas, cai num modo
-- de segurança (sem boas-vindas, com todas as funções prontas ligadas e sem
-- sugestões), mas o certo é aplicar esta migração antes do deploy.
--
-- Ordem: aplicar esta migração -> rodar supabase/tests/habilidades.sql ->
-- testar o preview -> merge.
--
-- Decisões:
--   * as regras de sugestão (recusas, bloqueio de 60 dias, pausa depois de 2
--     sugestões ignoradas, no máximo 1 sugestão por resposta) são aplicadas no
--     SERVIDOR (src/lib/habilidades/). Aqui só ficam os dados e o RLS por dono;
--   * desligar uma habilidade só esconde: nenhum dado de lançamentos muda;
--   * nada é apagado pelo app: sem DELETE para authenticated.

-- ---------------------------------------------------------------------------
-- 1. Perfil da pessoa (boas-vindas, preferências e marcos)
-- ---------------------------------------------------------------------------

create table if not exists public.perfil_usuario (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  -- Dito nas boas-vindas. Texto livre, curto.
  nome                     text null check (nome is null or char_length(nome) between 1 and 80),
  -- "O que você vende?": roupas, comida ou o que a pessoa escreveu.
  segmento                 text null check (segmento is null or char_length(segmento) between 1 and 80),
  -- Preenchido quando a primeira venda de teste é anotada, ou ao tocar em "Pular".
  -- Preenchido = as boas-vindas nunca mais aparecem.
  boas_vindas_concluida_em timestamptz null,
  -- Em que passo a pessoa parou (1 a 5), para continuar depois.
  boas_vindas_passo        integer not null default 1 check (boas_vindas_passo between 1 and 5),
  -- "Sugestões da MEIva" no menu Mais. false = nenhuma sugestão.
  sugestoes_ligadas        boolean not null default true,
  -- Quantas sugestões seguidas a pessoa deixou sem resposta (zera ao responder).
  ignoradas_seguidas       integer not null default 0 check (ignoradas_seguidas >= 0),
  -- Dia (Brasília) em que as sugestões pausaram por 2 ignoradas seguidas.
  -- A pausa vale só nesse dia: no dia seguinte volta sozinha.
  sugestoes_pausadas_em    date null,
  -- Marcos de uso: {"primeira_venda": "...", "primeira_despesa": "...",
  -- "primeira_pergunta": "...", "escondido": false}. Marcados pelo servidor.
  marcos                   jsonb not null default '{}'::jsonb check (jsonb_typeof(marcos) = 'object'),
  criado_em                timestamptz not null default now(),
  atualizado_em            timestamptz not null default now()
);

comment on table public.perfil_usuario is
  'Boas-vindas, preferências de sugestão e marcos de uso de cada pessoa (uma linha por conta).';

-- ---------------------------------------------------------------------------
-- 2. Habilidades de cada pessoa
-- ---------------------------------------------------------------------------
-- A lista de habilidades (nomes, textos, se está pronta) fica no código:
-- src/lib/habilidades/catalogo.ts. Aqui só o estado de cada uma por pessoa.

create table if not exists public.habilidades_usuario (
  user_id             uuid not null references auth.users (id) on delete cascade,
  habilidade          text not null check (habilidade ~ '^[a-z][a-z_]{1,39}$'),
  ligada              boolean not null default false,
  ligada_em           timestamptz null,
  origem              text null check (origem in ('boas_vindas', 'sugestao', 'pedido', 'menu', 'migracao')),
  recusas             integer not null default 0 check (recusas >= 0),
  ultima_recusa_em    timestamptz null,
  -- 2ª recusa: bloqueada para sugestão até esta data (recusa + 60 dias).
  -- O bloqueio vale só para SUGERIR; pedido da pessoa sempre liga.
  bloqueada_ate       timestamptz null,
  ultima_sugestao_em  timestamptz null,
  -- Primeira vez que a pessoa abriu a aba (tira o selo "Novo").
  aba_aberta_em       timestamptz null,
  primary key (user_id, habilidade)
);

comment on table public.habilidades_usuario is
  'Estado de cada habilidade por pessoa: ligada, de onde veio e o histórico de recusas de sugestão.';

-- ---------------------------------------------------------------------------
-- 3. Registro das sugestões (para medir aceitação)
-- ---------------------------------------------------------------------------

create table if not exists public.sugestoes_log (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  habilidade     text not null,
  sugerida_em    timestamptz not null default now(),
  -- null enquanto a pessoa não respondeu. 'ignorou' = mandou outra mensagem
  -- sem responder ao cartão nem aceitar/recusar em texto.
  resposta       text null check (resposta in ('aceitou', 'recusou', 'ignorou')),
  respondida_em  timestamptz null
);

comment on table public.sugestoes_log is
  'Cada sugestão de habilidade feita pela MEIva e o que a pessoa respondeu.';

create index if not exists sugestoes_log_user_idx
  on public.sugestoes_log (user_id, sugerida_em desc);
-- As pendentes são lidas a cada mensagem (para marcar as ignoradas).
create index if not exists sugestoes_log_pendentes_idx
  on public.sugestoes_log (user_id) where resposta is null;

-- ---------------------------------------------------------------------------
-- 4. RLS: cada pessoa lê e escreve só as próprias linhas; anon nada
-- ---------------------------------------------------------------------------
-- "(select auth.uid())" é calculado uma vez por consulta, não por linha.

alter table public.perfil_usuario      enable row level security;
alter table public.habilidades_usuario enable row level security;
alter table public.sugestoes_log       enable row level security;

drop policy if exists "perfil: dono lê" on public.perfil_usuario;
create policy "perfil: dono lê" on public.perfil_usuario
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "perfil: dono insere" on public.perfil_usuario;
create policy "perfil: dono insere" on public.perfil_usuario
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "perfil: dono altera" on public.perfil_usuario;
create policy "perfil: dono altera" on public.perfil_usuario
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "habilidades: dono lê" on public.habilidades_usuario;
create policy "habilidades: dono lê" on public.habilidades_usuario
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "habilidades: dono insere" on public.habilidades_usuario;
create policy "habilidades: dono insere" on public.habilidades_usuario
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "habilidades: dono altera" on public.habilidades_usuario;
create policy "habilidades: dono altera" on public.habilidades_usuario
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "sugestoes: dono lê" on public.sugestoes_log;
create policy "sugestoes: dono lê" on public.sugestoes_log
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "sugestoes: dono insere" on public.sugestoes_log;
create policy "sugestoes: dono insere" on public.sugestoes_log
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "sugestoes: dono altera" on public.sugestoes_log;
create policy "sugestoes: dono altera" on public.sugestoes_log
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Permissões de tabela (a Data API está com o auto-grant desligado).
-- Sem DELETE para authenticated: desligar só esconde, nada some.
grant select, insert, update on table public.perfil_usuario      to authenticated;
grant select, insert, update on table public.habilidades_usuario to authenticated;
grant select, insert, update on table public.sugestoes_log       to authenticated;
grant select, insert, update, delete on table public.perfil_usuario      to service_role;
grant select, insert, update, delete on table public.habilidades_usuario to service_role;
grant select, insert, update, delete on table public.sugestoes_log       to service_role;
revoke delete on table public.perfil_usuario      from authenticated;
revoke delete on table public.habilidades_usuario from authenticated;
revoke delete on table public.sugestoes_log       from authenticated;
revoke all on table public.perfil_usuario      from anon;
revoke all on table public.habilidades_usuario from anon;
revoke all on table public.sugestoes_log       from anon;

-- ---------------------------------------------------------------------------
-- 5. Quem já usa o app (migração de dados)
-- ---------------------------------------------------------------------------
-- Função separada para poder ser testada (supabase/tests/habilidades.sql) e
-- rodada de novo sem estragar nada (idempotente):
--   * quem já anotou fiado (venda fiado ou recebimento de fiado, mesmo
--     anulado) ganha a habilidade 'fiado' ligada, origem 'migracao', e a aba
--     já conta como aberta (sem selo "Novo": a pessoa já conhece);
--   * toda pessoa com algum lançamento ganha as boas-vindas como concluídas
--     (não mostrar boas-vindas a quem já usa) e os marcos escondidos, com os
--     de venda e gasto já marcados pelo que ela anotou.
-- Nunca desliga nada nem desfaz boas-vindas de ninguém.

create or replace function public.migrar_habilidades_existentes()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.habilidades_usuario (user_id, habilidade, ligada, ligada_em, origem, aba_aberta_em)
  select distinct l.user_id, 'fiado', true, now(), 'migracao', now()
    from public.lancamentos l
   where l.user_id is not null
     and (l.forma_pagamento = 'fiado' or l.natureza = 'recebimento_fiado')
  on conflict (user_id, habilidade) do update
    set ligada    = true,
        ligada_em = coalesce(public.habilidades_usuario.ligada_em, excluded.ligada_em),
        origem    = coalesce(public.habilidades_usuario.origem, excluded.origem),
        aba_aberta_em = coalesce(public.habilidades_usuario.aba_aberta_em, excluded.aba_aberta_em)
    where public.habilidades_usuario.ligada = false
      and public.habilidades_usuario.origem is null;

  insert into public.perfil_usuario (user_id, boas_vindas_concluida_em, boas_vindas_passo, marcos)
  select l.user_id,
         now(),
         5,
         jsonb_strip_nulls(jsonb_build_object(
           'escondido', true,
           'primeira_venda',   case when bool_or(l.natureza = 'venda')   then to_jsonb(now()) end,
           'primeira_despesa', case when bool_or(l.natureza = 'despesa') then to_jsonb(now()) end
         ))
    from public.lancamentos l
   where l.user_id is not null
   group by l.user_id
  on conflict (user_id) do update
    set boas_vindas_concluida_em = coalesce(public.perfil_usuario.boas_vindas_concluida_em, excluded.boas_vindas_concluida_em),
        atualizado_em = now()
    where public.perfil_usuario.boas_vindas_concluida_em is null;
end;
$$;

comment on function public.migrar_habilidades_existentes() is
  'Liga o fiado de quem já anotou fiado e conclui as boas-vindas de quem já tem lançamento. Idempotente.';

-- Só quem aplica migrações (o dono do banco) chama.
revoke all on function public.migrar_habilidades_existentes() from public, anon, authenticated;

select public.migrar_habilidades_existentes();
