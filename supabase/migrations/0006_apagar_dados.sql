-- 0006_apagar_dados: "Começar do zero" e "Apagar minha conta" (LGPD).
--
-- Esta migração NÃO apaga nada. Ela:
--   1. garante que toda tabela pública com user_id aponta para auth.users com
--      ON DELETE CASCADE (assim, apagar a conta leva junto todos os dados);
--   2. cria a função zerar_dados_da_conta, usada pelo "Começar do zero".
--
-- Esta migração SÓ ADICIONA: o app que está no ar não muda. Aplicar ANTES do
-- deploy do código novo (sem ela, "Começar do zero" responde erro; "Apagar
-- minha conta" já funciona). Depois, rodar supabase/tests/apagar-dados.sql.
--
-- Estes são os ÚNICOS dois caminhos que apagam linhas de verdade. No uso
-- normal continua valendo o soft delete (anulado_em): authenticated segue sem
-- permissão de DELETE.

begin;

-- ---------------------------------------------------------------------------
-- 1. FK com cascade em toda tabela com dono
-- ---------------------------------------------------------------------------
-- Em dez/2026 as cinco tabelas com user_id (lancamentos, uso_diario,
-- perfil_usuario, habilidades_usuario, sugestoes_log) já nasceram assim, então
-- o bloco não muda nada nelas. Ele cobre tabelas criadas depois (ex.: estoque)
-- ou ajustadas à mão. Se houver linha com dono que não existe, o ALTER falha e
-- nada é alterado: confira essas linhas antes de decidir o que fazer com elas.

do $$
declare
  t       record;
  fk      record;
  tem_ok  boolean;
begin
  for t in
    select c.oid, c.relname, a.attnum
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relispartition
       and a.attname = 'user_id'
       and not a.attisdropped
  loop
    tem_ok := false;
    for fk in
      select conname, confdeltype
        from pg_catalog.pg_constraint
       where conrelid = t.oid
         and contype = 'f'
         and confrelid = 'auth.users'::regclass
         and conkey = array[t.attnum]::smallint[]
    loop
      if fk.confdeltype = 'c' and not tem_ok then
        tem_ok := true;
      else
        -- Sem cascade (ou repetida): travaria a exclusão da conta.
        execute format('alter table public.%I drop constraint %I', t.relname, fk.conname);
        raise notice 'public.%: removida a FK % (sem cascade ou repetida)', t.relname, fk.conname;
      end if;
    end loop;

    if not tem_ok then
      execute format(
        'alter table public.%I add constraint %I foreign key (user_id) references auth.users (id) on delete cascade',
        t.relname, t.relname || '_user_id_fkey');
      raise notice 'public.%: FK de user_id criada com on delete cascade', t.relname;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Começar do zero
-- ---------------------------------------------------------------------------
-- Apaga as linhas da pessoa em toda tabela pública com user_id (inclusive as
-- que vierem depois, como as do estoque), MENOS uso_diario: zerar não pode
-- renovar a cota do dia. Mantém a conta em auth.users e o e-mail em
-- convidados. Uma chamada = uma transação: ou apaga tudo, ou nada.
--
-- uso_diario só some ao apagar a conta (cascade). Limitação conhecida: quem
-- apaga a conta e entra de novo ganha outro user_id e começa com a cota cheia.
--
-- Ordem das FKs: se uma tabela ainda é referenciada por outra (sem cascade), o
-- delete dela falha, fica para a volta seguinte e entra depois da filha. Se uma
-- volta inteira não conseguir apagar nada, a função falha e desfaz tudo.
--
-- Só a service_role chama (o servidor passa o id da sessão). Se authenticated
-- pudesse chamar, daria para apagar tudo direto do navegador, sem o limite de
-- taxa da rota.

create or replace function public.zerar_dados_da_conta(p_user_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_pendentes text[];
  v_restantes text[];
  v_tabela    text;
  v_erro      text;
begin
  if p_user_id is null then
    raise exception 'zerar_dados_da_conta: p_user_id vazio';
  end if;

  select coalesce(array_agg(c.relname::text order by c.relname), '{}')
    into v_pendentes
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
   where n.nspname = 'public'
     and c.relkind in ('r', 'p')
     and not c.relispartition
     and a.attname = 'user_id'
     and a.atttypid = 'uuid'::regtype
     and not a.attisdropped
     and c.relname <> 'uso_diario';  -- a cota do dia continua valendo

  while cardinality(v_pendentes) > 0 loop
    v_restantes := '{}';
    foreach v_tabela in array v_pendentes loop
      begin
        execute format('delete from public.%I where user_id = $1', v_tabela) using p_user_id;
      exception when foreign_key_violation or restrict_violation then
        v_restantes := v_restantes || v_tabela;
        v_erro := sqlerrm;
      end;
    end loop;

    if cardinality(v_restantes) = cardinality(v_pendentes) then
      raise exception 'zerar_dados_da_conta: não consegui apagar % (%)', v_restantes, v_erro;
    end if;
    v_pendentes := v_restantes;
  end loop;
end;
$$;

comment on function public.zerar_dados_da_conta(uuid) is
  '"Começar do zero": apaga as linhas da pessoa em toda tabela pública com user_id, menos uso_diario. Mantém a conta. Só service_role.';

revoke all on function public.zerar_dados_da_conta(uuid) from public, anon, authenticated;
grant execute on function public.zerar_dados_da_conta(uuid) to service_role;

-- A função roda com as permissões de quem chama (service_role), então ela
-- precisa de DELETE nas tabelas com dono. As cinco atuais já têm; isto cobre
-- as que vierem sem o grant.
do $$
declare
  t record;
begin
  for t in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid
     where n.nspname = 'public'
       and c.relkind in ('r', 'p')
       and not c.relispartition
       and a.attname = 'user_id'
       and not a.attisdropped
  loop
    execute format('grant select, delete on table public.%I to service_role', t.relname);
  end loop;
end;
$$;

commit;
