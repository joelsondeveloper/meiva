import type { SupabaseClient } from "@supabase/supabase-js";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import {
  ErroEstoque,
  ErroNomeRepetido,
  type EfeitoPeca,
  type ItemVenda,
  type Movimento,
  type Peca,
  type Produto,
  type ProdutoComPecas,
  type RepositorioEstoque,
} from "./tipos";

const COLUNAS_PRODUTO = "id, nome, nome_normalizado, preco_centavos, custo_centavos, arquivado_em, criado_em";
const COLUNAS_PECA = "id, produto_id, tamanho, cor, preco_centavos, contagem, estoque_minimo, conferir";
const COLUNAS_MOVIMENTO = "id, peca_id, tipo, quantidade, contado, lancamento_id, observacao, criado_em";
/** Ids por consulta: uma lista enorme não cabe na URL. */
const MAX_PECAS_NO_HISTORICO = 100;

function falha(acao: string, error: { message: string; code?: string }): never {
  if (error.code === "23505") throw new ErroNomeRepetido();
  throw new ErroEstoque(`Falha ao ${acao}: ${error.message}`, error.code);
}

/**
 * Estoque de UMA pessoa no Supabase, com o login dela (RLS vale). Tudo que
 * mexe em contagem passa por uma função do banco (uma transação por operação).
 */
export function criarRepositorioEstoqueSupabase(supabase: SupabaseClient, userId: string): RepositorioEstoque {
  if (!userId) throw new ErroEstoque("Repositório sem dono: userId vazio.");

  async function chamar<T>(funcao: string, args: Record<string, unknown>, acao: string): Promise<T> {
    const { data, error } = await supabase.rpc(funcao, args);
    if (error) falha(acao, error);
    return data as T;
  }

  type Venda = { lancamento: LancamentoSalvo; efeitos: EfeitoPeca[] } | null;

  return {
    // Leituras: funções que respondem um valor jsonb só (o limite de linhas da
    // Data API não corta), com os totais já somados no banco.
    listar: () => chamar<ProdutoComPecas[]>("estoque_produtos", {}, "listar produtos"),

    async itensDe(ids) {
      if (ids.length === 0) return [];
      return chamar<ItemVenda[]>("estoque_itens_de", { p_lancamentos: ids }, "ler itens das vendas");
    },

    async movimentos(pecaIds, limite) {
      if (pecaIds.length === 0) return [];
      const { data, error } = await supabase
        .from("movimentos_estoque")
        .select(COLUNAS_MOVIMENTO)
        .eq("user_id", userId)
        .in("peca_id", pecaIds.slice(0, MAX_PECAS_NO_HISTORICO))
        .order("criado_em", { ascending: false })
        .limit(limite);
      if (error) falha("ler o histórico", error);
      return (data ?? []) as Movimento[];
    },

    registrarVendas: (vendas) => chamar("estoque_registrar_venda", { p_vendas: vendas }, "salvar a venda"),
    vincularItens: (id, itens) =>
      chamar("estoque_vincular_itens", { p_lancamento: id, p_itens: itens }, "ligar as peças à venda"),
    anularVenda: (id) => chamar<Venda>("estoque_anular_venda", { p_lancamento: id }, "anular a venda"),
    restaurarVenda: (id) => chamar<Venda>("estoque_restaurar_venda", { p_lancamento: id }, "restaurar a venda"),
    substituirVenda: (id, novo, itens) =>
      chamar("estoque_substituir_venda", { p_lancamento: id, p_novo: novo, p_itens: itens }, "corrigir a venda"),
    entrada: (itens, tipo, despesa) =>
      chamar("estoque_entrada", { p_itens: itens, p_tipo: tipo, p_despesa: despesa }, "anotar a chegada"),
    contar: (peca, contagem) => chamar("estoque_contar", { p_item: peca, p_contagem: contagem }, "salvar a contagem"),
    ajustar: (pecaId, delta) => chamar("estoque_ajustar", { p_peca: pecaId, p_delta: delta }, "ajustar a contagem"),
    criarPeca: (peca) => chamar("estoque_criar_peca", { p_item: peca }, "criar o produto"),

    async atualizarProduto(id, campos) {
      const { data, error } = await supabase
        .from("produtos")
        .update({ ...campos, atualizado_em: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", userId)
        .select(COLUNAS_PRODUTO)
        .maybeSingle();
      if (error) falha("salvar o produto", error);
      return (data ?? null) as Produto | null;
    },

    async atualizarPeca(id, campos) {
      const { data, error } = await supabase
        .from("pecas")
        .update({ ...campos, atualizado_em: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", userId)
        .select(COLUNAS_PECA)
        .maybeSingle();
      if (error) falha("salvar a peça", error);
      return (data ?? null) as Peca | null;
    },
  };
}
