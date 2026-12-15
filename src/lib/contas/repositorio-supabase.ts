import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUNAS_LANCAMENTO } from "@/lib/lancamentos/repository";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { ErroContas, type Conta, type Lembrete, type Pagamento, type RepositorioContas } from "./tipos";

const COLUNAS_CONTA = "id, nome, valor_centavos, dia_vencimento, forma_pagamento, tipo, ativa, criada_em, encerrada_em";
const COLUNAS_LEMBRETE = "id, chave, dados, estado, desfecho, criada_em, expira_em";

/**
 * Contas do mês no Supabase, com o login da pessoa (o RLS vale). Toda consulta
 * filtra por user_id e toda escrita grava o user_id explícito, como nos
 * outros repositórios. Os lembretes usam a tabela de pendências da 0009
 * (tipo 'conta').
 */
export function criarRepositorioContasSupabase(supabase: SupabaseClient, userId: string): RepositorioContas {
  if (!userId) throw new ErroContas("Repositório sem dono: userId vazio.");
  const falha = (acao: string, error: { message: string }): never => {
    throw new ErroContas(`Falha ao ${acao}: ${error.message}`);
  };
  const contas = () => supabase.from("contas_recorrentes");
  const lembretes = () => supabase.from("pendencias_estoque");
  const agora = () => new Date().toISOString();

  return {
    async listar(incluirEncerradas = false) {
      let q = contas().select(COLUNAS_CONTA).eq("user_id", userId);
      if (!incluirEncerradas) q = q.eq("ativa", true);
      const { data, error } = await q.order("criada_em", { ascending: true }).limit(200);
      if (error) falha("ler as contas", error);
      return (data ?? []) as Conta[];
    },

    async criar(nova) {
      const { data, error } = await contas().insert({ ...nova, user_id: userId }).select(COLUNAS_CONTA).single();
      if (error) falha("guardar a conta", error);
      return data as Conta;
    },

    async atualizar(id, campos) {
      const { data, error } = await contas()
        .update(campos)
        .eq("id", id)
        .eq("user_id", userId)
        .eq("ativa", true)
        .select(COLUNAS_CONTA)
        .maybeSingle();
      if (error) falha("mudar a conta", error);
      return (data ?? null) as Conta | null;
    },

    async encerrar(id) {
      const { data, error } = await contas()
        .update({ ativa: false, encerrada_em: agora() })
        .eq("id", id)
        .eq("user_id", userId)
        .eq("ativa", true)
        .select(COLUNAS_CONTA)
        .maybeSingle();
      if (error) falha("encerrar a conta", error);
      return (data ?? null) as Conta | null;
    },

    async pagamentos(desde) {
      const { data, error } = await supabase
        .from("contas_pagamentos")
        .select("id, conta_id, competencia, lancamento_id, valor_centavos, pago_em, lancamentos(anulado_em)")
        .eq("user_id", userId)
        .gte("competencia", desde)
        .limit(1000);
      if (error) falha("ler os pagamentos", error);
      return ((data ?? []) as unknown as (Omit<Pagamento, "anulado"> & { lancamentos: { anulado_em: string | null } | null })[]).map(
        ({ lancamentos, ...p }) => ({ ...p, anulado: !lancamentos || lancamentos.anulado_em !== null }),
      );
    },

    async pagar(contaId, competencia, valor, forma, data) {
      const { data: r, error } = await supabase.rpc("pagar_conta", {
        p_conta: contaId,
        p_competencia: competencia,
        p_valor_centavos: valor,
        p_forma: forma,
        p_data: data,
      });
      if (error) falha("anotar o pagamento", error);
      const res = r as { ja_pago: boolean; lancamento: Record<string, unknown>; pagamento: Omit<Pagamento, "anulado"> };
      // Só as colunas que o app usa (a função devolve a linha inteira, com user_id).
      const colunas = COLUNAS_LANCAMENTO.split(", ");
      const lancamento = Object.fromEntries(colunas.map((c) => [c, res.lancamento[c] ?? null])) as LancamentoSalvo;
      return { jaPago: res.ja_pago, lancamento, pagamento: res.pagamento };
    },

    async lembretesDesde(desdeISO) {
      const { data, error } = await lembretes()
        .select(COLUNAS_LEMBRETE)
        .eq("user_id", userId)
        .eq("tipo", "conta")
        .gte("criada_em", desdeISO)
        .limit(200);
      if (error) falha("ler os lembretes", error);
      return (data ?? []) as Lembrete[];
    },

    async lembretesAbertos() {
      const { data, error } = await lembretes()
        .select(COLUNAS_LEMBRETE)
        .eq("user_id", userId)
        .eq("tipo", "conta")
        .eq("estado", "aberta")
        .gt("expira_em", agora())
        .order("criada_em", { ascending: true })
        .limit(50);
      if (error) falha("ler os lembretes", error);
      return (data ?? []) as Lembrete[];
    },

    async criarLembrete(chave, dados, expiraEm) {
      const { data, error } = await lembretes()
        .insert({ user_id: userId, tipo: "conta", chave, dados, expira_em: expiraEm })
        .select(COLUNAS_LEMBRETE)
        .single();
      if (error) falha("guardar o lembrete", error);
      return data as Lembrete;
    },

    async lembrete(id) {
      const { data, error } = await lembretes()
        .select(COLUNAS_LEMBRETE)
        .eq("id", id)
        .eq("user_id", userId)
        .eq("tipo", "conta")
        .maybeSingle();
      if (error) falha("ler o lembrete", error);
      return (data ?? null) as Lembrete | null;
    },

    async fecharLembrete(id, desfecho) {
      // O filtro por estado faz o banco aceitar só a primeira resposta (como na 0009).
      const { data, error } = await lembretes()
        .update({ estado: "resolvida", desfecho, resolvida_em: agora() })
        .eq("id", id)
        .eq("user_id", userId)
        .eq("tipo", "conta")
        .eq("estado", "aberta")
        .gt("expira_em", agora())
        .select("id");
      if (error) falha("fechar o lembrete", error);
      return Boolean(data?.length);
    },

    async concluirLembrete(id, desfecho) {
      const { error } = await lembretes().update({ desfecho }).eq("id", id).eq("user_id", userId).eq("tipo", "conta");
      if (error) falha("fechar o lembrete", error);
    },

    async reabrirLembrete(id) {
      const { error } = await lembretes()
        .update({ estado: "aberta", desfecho: null, resolvida_em: null })
        .eq("id", id)
        .eq("user_id", userId)
        .eq("tipo", "conta");
      if (error) falha("reabrir o lembrete", error);
    },
  };
}
