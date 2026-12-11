-- 0010_mensagens_processadas: o chat nunca grava a mesma mensagem duas vezes.
--
-- A tela manda um id (uuid) por mensagem e reenvia o MESMO id se tentar de novo
-- (a IA falhou, a conexão caiu depois de gravar...). O servidor reserva o id
-- antes de chamar a IA:
--   * 'processando' há menos de 90 s  -> a rota responde 409 ("ainda estou anotando");
--   * 'processando' há mais de 90 s    -> abandonada (a requisição morreu): retoma;
--   * 'concluida'                      -> devolve a resposta guardada, sem IA e sem gastar cota.
--
-- Aplicar DEPOIS da 0009. Só adiciona (uma tabela e uma função). Sem ela o chat
-- continua funcionando (a rota registra o erro e segue sem a proteção contra
-- repetição), mas reenviar uma mensagem pode gravar duas vezes.
--
-- Decisões:
--   * chave primária (user_id, chave): a chave só vale dentro da conta;
--   * user_id com cascade: "Começar do zero" e "Apagar minha conta" (0006) acham
--     a tabela sozinhos (apagam toda tabela pública com user_id);
--   * a limpeza (> 2 dias) roda dentro de reservar_mensagem, para a tabela não crescer;
--   * a função é security invoker: vale o RLS do dono (auth.uid()).

create table if not exists public.mensagens_processadas (
  user_id   uuid not null references auth.users (id) on delete cascade,
  chave     uuid not null,
  estado    text not null default 'processando' check (estado in ('processando', 'concluida')),
  -- O corpo que a rota devolveu (a tela mostra de novo, sem chamar a IA).
  resposta  jsonb null check (resposta is null or jsonb_typeof(resposta) = 'object'),
  criada_em timestamptz not null default now(),
  primary key (user_id, chave)
);
comment on table public.mensagens_processadas is
  'Mensagens do chat já recebidas (idempotência): reenviar o mesmo id não grava de novo.';

create index if not exists mensagens_processadas_criada_idx
  on public.mensagens_processadas (user_id, criada_em);

alter table public.mensagens_processadas enable row level security;

drop policy if exists "mensagens: dono lê" on public.mensagens_processadas;
create policy "mensagens: dono lê" on public.mensagens_processadas
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "mensagens: dono insere" on public.mensagens_processadas;
create policy "mensagens: dono insere" on public.mensagens_processadas
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "mensagens: dono altera" on public.mensagens_processadas;
create policy "mensagens: dono altera" on public.mensagens_processadas
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Delete do dono: liberar a chave quando a tentativa falhou sem gravar nada, e limpar as velhas.
drop policy if exists "mensagens: dono apaga" on public.mensagens_processadas;
create policy "mensagens: dono apaga" on public.mensagens_processadas
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on table public.mensagens_processadas from anon;
grant select, insert, update, delete on table public.mensagens_processadas to authenticated;
grant select, insert, update, delete on table public.mensagens_processadas to service_role;

-- Reserva atômica. Devolve:
--   r_resultado = 'nova'        -> pode processar (inserida agora, ou reserva abandonada retomada);
--   r_resultado = 'concluida'   -> r_resposta é a resposta guardada;
--   r_resultado = 'processando' -> outra requisição desta mensagem está rodando.
create or replace function public.reservar_mensagem(p_chave uuid)
returns table (r_resultado text, r_resposta jsonb)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user  uuid := (select auth.uid());
  v_linha public.mensagens_processadas;
begin
  if v_user is null then
    raise exception 'reservar_mensagem: sem usuário logado';
  end if;

  delete from public.mensagens_processadas
   where user_id = v_user and criada_em < now() - interval '2 days';

  insert into public.mensagens_processadas (user_id, chave)
  values (v_user, p_chave)
  on conflict (user_id, chave) do nothing
  returning * into v_linha;
  if found then
    return query select 'nova'::text, null::jsonb;
    return;
  end if;

  select * into v_linha
    from public.mensagens_processadas
   where user_id = v_user and chave = p_chave;
  if not found then
    -- Apagada entre os dois passos (limpeza ou liberação): a tela tenta de novo.
    return query select 'processando'::text, null::jsonb;
    return;
  end if;

  if v_linha.estado = 'concluida' then
    return query select 'concluida'::text, v_linha.resposta;
    return;
  end if;

  -- Abandonada (a requisição morreu antes de concluir): retoma. O update
  -- condicional garante que só UMA requisição retome.
  update public.mensagens_processadas
     set criada_em = now()
   where user_id = v_user and chave = p_chave
     and estado = 'processando'
     and criada_em < now() - interval '90 seconds';
  if found then
    return query select 'nova'::text, null::jsonb;
    return;
  end if;

  return query select 'processando'::text, null::jsonb;
end;
$$;

revoke all on function public.reservar_mensagem(uuid) from public, anon;
grant execute on function public.reservar_mensagem(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
