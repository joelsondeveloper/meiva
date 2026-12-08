import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaginaDeDias, Totais } from "@/lib/extrato/extrato";
import { type ContaDaPessoa, MAX_COMPRAS_NA_MENSAGEM } from "@/lib/fiados/cobranca";
import { lerEmLotes } from "./lotes";
import type {
  AReceberPorPessoa,
  FiltroDoExtrato,
  LancamentoSalvo,
  OpcoesDaLista,
  RepositorioLancamentos,
  SomaDoPeriodo,
} from "./tipos";

/**
 * Parte do repositório do Supabase que chama as funções do banco (migração
 * 0007). Todas são SECURITY INVOKER e filtram pelo JWT: o RLS separa as
 * contas, e nenhuma recebe user_id daqui. As somas são feitas lá, sobre todas
 * as linhas; nada é somado no código.
 */

type Somas = Pick<
  RepositorioLancamentos,
  | "somarPeriodo"
  | "aReceber"
  | "listarFiadosDaPessoa"
  | "contaEmAberto"
  | "totaisDoExtrato"
  | "paginaDoExtrato"
  | "listarExtrato"
>;

const filtros = (f: FiltroDoExtrato) => ({
  p_de: f.de,
  p_ate: f.ate,
  p_tipo: f.tipo,
  p_formas: f.formas,
  p_busca: f.busca,
});

export function somasSupabase(
  supabase: SupabaseClient,
  colunas: string,
  falha: (acao: string, error: { message: string }) => never,
): Somas {
  /** Função que responde um valor só (jsonb): o limite de linhas não corta. */
  async function valor<T>(acao: string, funcao: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await supabase.rpc(funcao, args);
    if (error) falha(acao, error);
    if (!data) falha(acao, { message: `${funcao} não devolveu nada.` });
    return data as T;
  }

  /** Função que devolve linhas: o limite vale, então quem chama pagina. */
  async function linhas(
    acao: string,
    pedido: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  ): Promise<LancamentoSalvo[]> {
    const { data, error } = await pedido;
    if (error) falha(acao, error);
    return (data ?? []) as LancamentoSalvo[];
  }

  return {
    somarPeriodo: (de, ate) => valor<SomaDoPeriodo>("somar o caixa", "resumo_do_periodo", { p_de: de, p_ate: ate }),

    aReceber: () => valor<AReceberPorPessoa>("somar os fiados", "a_receber", {}),

    contaEmAberto: (chave) =>
      valor<ContaDaPessoa>("somar a conta do fiado", "conta_em_aberto", {
        p_chave: chave,
        p_recentes: MAX_COMPRAS_NA_MENSAGEM,
      }),

    totaisDoExtrato: (f) => valor<Totais>("somar o extrato", "extrato_totais", filtros(f)),

    paginaDoExtrato: (f, antes, porPagina) =>
      valor<PaginaDeDias>("listar o extrato", "extrato_pagina", {
        ...filtros(f),
        p_antes: antes,
        p_por_pagina: porPagina,
      }),

    listarFiadosDaPessoa: (chave) =>
      lerEmLotes((inicio, fim) =>
        linhas(
          "listar os fiados da pessoa",
          supabase
            .rpc("fiados_da_pessoa", { p_chave: chave })
            .select(colunas)
            .order("data", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(inicio, fim),
        ),
      ),

    async listarExtrato(f: FiltroDoExtrato, opcoes: OpcoesDaLista = {}) {
      const consulta = () =>
        supabase
          .rpc("extrato_linhas", { ...filtros(f), p_incluir_anulados: opcoes.incluirAnulados ?? true })
          .select(colunas)
          .order("data", { ascending: false })
          .order("created_at", { ascending: false })
          // No mesmo instante (corrigido), o que vale (anulado_em nulo) vem antes.
          .order("anulado_em", { ascending: false, nullsFirst: true })
          .order("id", { ascending: true });
      if (opcoes.limite !== undefined) return linhas("listar o extrato", consulta().limit(opcoes.limite));
      return lerEmLotes((inicio, fim) => linhas("listar o extrato", consulta().range(inicio, fim)));
    },
  };
}
