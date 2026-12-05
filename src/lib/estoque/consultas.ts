import { semAcento } from "./normalizacao";
import type { Peca, ProdutoComPecas } from "./tipos";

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
  const contadas = produto.pecas.filter((p) => p.contagem !== null);
  return {
    total: contadas.length ? contadas.reduce((s, p) => s + p.contagem!, 0) : null,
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
