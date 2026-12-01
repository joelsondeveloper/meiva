-- 0004_contas_apertar: cada MEI com o seu caixa (migração B, "apertar").
--
-- ATENÇÃO: só aplique DEPOIS que o código novo (login por conta) estiver em
-- produção. Antes disso, o app antigo ainda grava linhas sem dono, e o
-- NOT NULL abaixo faria cada venda anotada falhar.
--
-- O que faz:
--   1. APAGA todas as linhas de lançamentos sem dono (user_id nulo). São os
--      dados fictícios de antes do login, e também o que o app antigo gravou
--      entre a migração A e o deploy. Não tem volta.
--   2. Torna user_id obrigatório.
--   3. Tira o default auth.uid(): o app sempre envia o user_id de forma
--      explícita, e um default escondido mascararia um bug de inserção (pela
--      service_role ele seria nulo e o insert falharia mesmo assim).

begin;

-- Mostra no log quantas linhas vão embora (confira antes de dar commit, se
-- estiver rodando à mão no SQL Editor).
do $$
declare
  n integer;
begin
  select count(*) into n from public.lancamentos where user_id is null;
  raise notice 'Apagando % lançamento(s) sem dono (dados fictícios).', n;
end;
$$;

delete from public.lancamentos where user_id is null;

alter table public.lancamentos
  alter column user_id set not null,
  alter column user_id drop default;

-- Os índices da 0003 ficam: o índice simples por user_id atende o extrato do
-- dia, que também lê os anulados (os índices parciais não cobrem anulados).

commit;
