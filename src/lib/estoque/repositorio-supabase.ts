import type { SupabaseClient } from "@supabase/supabase-js";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import {
  ErroEstoque,
  ErroNomeRepetido,
  type EfeitoPeca,
  type ItemVenda,
  type Movimento,
  type Peca,
  type Pendencia,
  type Produto,
  type ProdutoComPecas,
  type RepositorioEstoque,
  type UsoProduto,
  PENDENCIA_SUBSTITUIDA,
  VALIDADE_PENDENCIA_MS,
} from "./tipos";

const COLUNAS_PRODUTO = "id, nome, nome_normalizado, preco_centavos, custo_centavos, arquivado_em, criado_em";
const COLUNAS_PECA = "id, produto_id, tamanho, cor, preco_centavos, contagem, estoque_minimo, conferir";
const COLUNAS_PENDENCIA = "id, tipo, chave, lancamento_id, quantidade_dita, dados, estado, desfecho, expira_em";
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

  const pendencias = () => supabase.from("pendencias_estoque");
  // A mesma tabela guarda os lembretes de contas (tipo 'conta', migração 0013):
  // esses são do módulo de contas e nunca aparecem como pergunta do estoque.
  const SO_CONTA = "conta";
  const agora = () => new Date().toISOString();
  const resolver = (desfecho: string) => ({ estado: "resolvida", desfecho, resolvida_em: agora() });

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

    usoDoProduto: (id) => chamar<UsoProduto>("estoque_uso_produto", { p_produto: id }, "ver o uso do produto"),

    renomearProduto: (id, nome, nomeNormalizado) =>
      chamar("estoque_renomear_produto", { p_produto: id, p_nome: nome, p_nome_normalizado: nomeNormalizado }, "mudar o nome do produto"),

    juntarProdutos: (de, para) => chamar("estoque_juntar_produtos", { p_de: de, p_para: para }, "juntar os produtos"),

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

    async criarPendencias(novas) {
      if (novas.length === 0) return [];
      const antigas = await pendencias()
        .update(resolver(PENDENCIA_SUBSTITUIDA))
        .eq("user_id", userId)
        .eq("estado", "aberta")
        .in("chave", novas.map((n) => n.chave));
      if (antigas.error) falha("guardar as perguntas", antigas.error);
      const expira_em = new Date(Date.now() + VALIDADE_PENDENCIA_MS).toISOString();
      const criadas: Pendencia[] = [];
      // Uma por vez: a resposta precisa vir na ordem das perguntas.
      for (const n of novas) {
        const { data, error } = await pendencias()
          .insert({ ...n, user_id: userId, expira_em })
          .select(COLUNAS_PENDENCIA)
          .single();
        if (error) falha("guardar a pergunta", error);
        criadas.push(data as Pendencia);
      }
      return criadas;
    },

    async pendencia(id) {
      const { data, error } = await pendencias()
        .select(COLUNAS_PENDENCIA)
        .eq("id", id)
        .eq("user_id", userId)
        .neq("tipo", SO_CONTA)
        .maybeSingle();
      if (error) falha("ler a pergunta", error);
      return (data ?? null) as Pendencia | null;
    },

    async pendenciasAbertas() {
      const { data, error } = await pendencias()
        .select(COLUNAS_PENDENCIA)
        .eq("user_id", userId)
        .eq("estado", "aberta")
        .neq("tipo", SO_CONTA)
        .gt("expira_em", agora())
        .order("criada_em", { ascending: false })
        .limit(50);
      if (error) falha("ler as perguntas abertas", error);
      return (data ?? []) as Pendencia[];
    },

    async pendenciasDaVenda(lancamentoId) {
      const { data, error } = await pendencias()
        .select(COLUNAS_PENDENCIA)
        .eq("user_id", userId)
        .eq("lancamento_id", lancamentoId)
        .neq("tipo", SO_CONTA)
        .limit(100);
      if (error) falha("ler as perguntas da venda", error);
      return (data ?? []) as Pendencia[];
    },

    async fecharPendencia(id, desfecho) {
      // O filtro por estado faz o banco aceitar só a primeira resposta.
      const { data, error } = await pendencias()
        .update(resolver(desfecho))
        .eq("id", id)
        .eq("user_id", userId)
        .neq("tipo", SO_CONTA)
        .eq("estado", "aberta")
        .gt("expira_em", agora())
        .select("id");
      if (error) falha("fechar a pergunta", error);
      return Boolean(data?.length);
    },

    async concluirPendencia(id, desfecho) {
      const { error } = await pendencias().update({ desfecho }).eq("id", id).eq("user_id", userId);
      if (error) falha("fechar a pergunta", error);
    },

    async reabrirPendencia(id) {
      const { error } = await pendencias()
        .update({ estado: "aberta", desfecho: null, resolvida_em: null })
        .eq("id", id)
        .eq("user_id", userId);
      if (error) falha("reabrir a pergunta", error);
    },

    async moverPendencias(de, para) {
      const { error } = await pendencias().update({ lancamento_id: para }).eq("user_id", userId).eq("lancamento_id", de);
      if (error) falha("mover as perguntas", error);
    },
  };
}
