-- 0009_pendencias: cada cartão com ação do estoque ("atualizar o preço?",
-- "é o mesmo produto?", "quantas tem agora?") vira uma pendência no servidor.
--
-- Aplicar DEPOIS da 0008. Só adiciona (uma tabela nova). Sem ela, o app
-- continua anotando as vendas, mas não mostra os cartões com botões.
--
-- Decisões:
--   * a pendência é fechada UMA vez (o app faz update ... where estado =
--     'aberta'): dois toques, ou toque e resposta por texto, não aplicam duas vezes;
--   * vence sozinha (expira_em); vencida não vale mais;
--   * lancamento_id sem chave estrangeira: corrigir a venda cria outro id e o
--     app move as pendências para ele;
--   * nada é apagado pelo app: sem DELETE para authenticated ("Começar do zero"
--     e "Apagar minha conta" apagam pelo servidor, como nas outras tabelas).

create table if not exists public.pendencias_estoque (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  tipo            text not null check (tipo in ('contagem', 'preco', 'parecido')),
  -- Mesma chave = mesma pergunta: a nova fecha a antiga.
  chave           text not null check (char_length(chave) between 1 and 120),
  lancamento_id   uuid null,
  -- Quantas peças a pessoa disse nessa venda: os itens nunca passam disso.
  quantidade_dita integer null check (quantidade_dita > 0),
  -- O cartão como foi mostrado (e o preço guardado na hora da pergunta).
  dados           jsonb not null check (jsonb_typeof(dados) = 'object'),
  estado          text not null default 'aberta' check (estado in ('aberta', 'resolvida')),
  desfecho        text null check (desfecho is null or char_length(desfecho) <= 200),
  criada_em       timestamptz not null default now(),
  expira_em       timestamptz not null,
  resolvida_em    timestamptz null
);
comment on table public.pendencias_estoque is
  'Perguntas de produtos e estoque esperando resposta (ou já resolvidas).';

create index if not exists pendencias_estoque_abertas_idx
  on public.pendencias_estoque (user_id, expira_em) where estado = 'aberta';
create index if not exists pendencias_estoque_venda_idx
  on public.pendencias_estoque (user_id, lancamento_id);

alter table public.pendencias_estoque enable row level security;

drop policy if exists "pendencias: dono lê" on public.pendencias_estoque;
create policy "pendencias: dono lê" on public.pendencias_estoque
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "pendencias: dono insere" on public.pendencias_estoque;
create policy "pendencias: dono insere" on public.pendencias_estoque
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "pendencias: dono altera" on public.pendencias_estoque;
create policy "pendencias: dono altera" on public.pendencias_estoque
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on table public.pendencias_estoque from anon;
revoke delete on table public.pendencias_estoque from authenticated;
grant select, insert, update on table public.pendencias_estoque to authenticated;
grant select, insert, update, delete on table public.pendencias_estoque to service_role;

notify pgrst, 'reload schema';
