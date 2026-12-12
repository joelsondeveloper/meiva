import { semAcento } from "./normalizacao";
import type { Peca, ProdutoComPecas, UsoProduto } from "./tipos";

/** Leituras para a tela Produtos e para o agente. Funções puras. */

export const pecaAcabando = (p: Peca) =>
  p.contagem !== null && p.estoque_minimo !== null && p.contagem <= p.estoque_minimo;

export type SituacaoProduto = {
  /** Soma das peças contadas; null = nenhuma é contada. */
  total: number | null;
  acabando: boolean;
  conferir: boolean;
};

export function situacao(produto: ProdutoComPecas): SituacaoProduto {
  return {
    total: produto.total,
    acabando: produto.pecas.some(pecaAcabando),
    conferir: produto.pecas.some((p) => p.conferir),
  };
}

export type FiltroProdutos = "todos" | "acabando" | "conferir";

export function filtrarProdutos(
  produtos: readonly ProdutoComPecas[],
  { busca = "", filtro = "todos" as FiltroProdutos, arquivados = false } = {},
): ProdutoComPecas[] {
  const q = semAcento(busca.trim().toLowerCase());
  return produtos
    .filter((p) => Boolean(p.arquivado_em) === arquivados)
    .filter((p) => !q || semAcento(p.nome.toLowerCase()).includes(q) || p.nome_normalizado.includes(q))
    .filter((p) => filtro === "todos" || situacao(p)[filtro])
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

const TAMANHOS = ["PP", "P", "M", "G", "GG"];

/** PP, P, M, G, GG; depois números; depois o resto. */
export function ordenarPecas(pecas: readonly Peca[]): Peca[] {
  const posicao = (t: string | null) => {
    if (t === null) return -1;
    const i = TAMANHOS.indexOf(t);
    if (i >= 0) return i;
    const n = Number(t);
    return Number.isFinite(n) ? 100 + n : 10_000;
  };
  return [...pecas].sort(
    (a, b) => posicao(a.tamanho) - posicao(b.tamanho) || (a.cor ?? "").localeCompare(b.cor ?? "", "pt-BR"),
  );
}

/** A peça padrão vazia (nunca contada) some quando o produto já tem tamanhos ou cores. */
export function pecasVisiveis(produto: ProdutoComPecas): Peca[] {
  const temVariacao = produto.pecas.some((p) => p.tamanho || p.cor);
  return ordenarPecas(produto.pecas.filter((p) => !temVariacao || p.tamanho || p.cor || p.contagem !== null));
}

/** Até quanto tempo depois do produto a venda ainda conta como "a venda que o criou". */
const JANELA_NASCEU_NA_VENDA_MS = 5 * 60_000;

/**
 * Renomear é seguro (não afeta histórico de verdade)? Sim quando o produto nasceu
 * na venda que se está corrigindo e não tem outra venda, chegada, contagem nem
 * ajuste. Com histórico, o agente pergunta antes de mudar o nome em todas as vendas.
 */
export function semHistorico(produto: ProdutoComPecas, uso: UsoProduto): boolean {
  if (uso.movimentos_proprios > 0 || uso.vendas_ativas > 1) return false;
  if (produto.pecas.some((p) => p.contagem !== null)) return false;
  if (uso.vendas_ativas === 0 || !uso.primeira_venda_em) return true;
  return Math.abs(Date.parse(uso.primeira_venda_em) - Date.parse(produto.criado_em)) <= JANELA_NASCEU_NA_VENDA_MS;
}

/** O produto ficou sem nenhuma venda válida nem histórico de estoque (pode ser arquivado sozinho)? */
export const semUsoNenhum = (produto: ProdutoComPecas, uso: UsoProduto): boolean =>
  uso.vendas_ativas === 0 && uso.movimentos_proprios === 0 && produto.pecas.every((p) => p.contagem === null);

// --- a linha de cada produto na lista (no máximo 3 linhas, sem cortar texto) ------

const unicos = (valores: readonly (string | null)[]): string[] => [...new Set(valores.filter((v): v is string => Boolean(v)))];

/** "P · M · G · azul, preta": tamanhos e depois as cores. null se o produto não tem nenhum. */
export function variacoesDoProduto(produto: ProdutoComPecas): string | null {
  const pecas = pecasVisiveis(produto);
  const tamanhos = unicos(pecas.map((p) => p.tamanho));
  const cores = unicos(pecas.map((p) => p.cor));
  if (!tamanhos.length && !cores.length) return null;
  return [...tamanhos, ...(cores.length ? [cores.join(", ")] : [])].join(" · ");
}

/** O que precisa de atenção, por extenso: "M: 2 (acabando)", "Conferir contagem". */
export function atencaoDoProduto(produto: ProdutoComPecas): string[] {
  const acabando = pecasVisiveis(produto)
    .filter(pecaAcabando)
    .map((p) => `${[p.tamanho, p.cor].filter(Boolean).join(" ") || "Sem tamanho"}: ${p.contagem} (acabando)`);
  return [...acabando, ...(produto.pecas.some((p) => p.conferir) ? ["Conferir contagem"] : [])];
}

const pecas = (n: number) => (n === 1 ? "1 peça" : `${n} peças`);

/** "vendeu 5 este mês" (somado no banco). null = o banco ainda não manda esse número. */
export function vendasDoMes(produto: ProdutoComPecas): string | null {
  if (produto.vendido_mes === undefined) return null;
  return produto.vendido_mes === 0 ? "não vendeu este mês" : `vendeu ${produto.vendido_mes} este mês`;
}

/**
 * Terceira linha: com o Estoque ligado, o total de peças, o que precisa de
 * atenção e as vendas do mês; desligado, só as vendas do mês. Vazio = sem terceira linha.
 */
export function detalhesDoProduto(produto: ProdutoComPecas, comEstoque: boolean): string[] {
  const vendas = vendasDoMes(produto);
  if (!comEstoque) return vendas ? [vendas] : [];
  const total = produto.total === null ? "Ainda não conto as peças" : `Tem ${pecas(produto.total)}`;
  return [total, ...atencaoDoProduto(produto), ...(vendas ? [vendas] : [])];
}
