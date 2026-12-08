import type { Lancamento } from "@/lib/interpreter/schema";
import type { CamposCorrecao, LancamentoSalvo, RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { resumoDosItens } from "./textos";
import { semEstoqueNoBanco, type ItemNovo, type ItemVenda, type RepositorioEstoque } from "./tipos";

/**
 * Anular, restaurar e corrigir uma venda COM itens mexem também nas peças,
 * numa operação só. Este embrulho faz isso para todo mundo (botões da tela e
 * agente) sem eles precisarem saber. Venda sem itens, ou banco sem a migração
 * 0008, segue exatamente como antes.
 */

async function itensDaVenda(estoque: RepositorioEstoque, id: string): Promise<ItemVenda[]> {
  try {
    return await estoque.itensDe([id]);
  } catch (e) {
    if (semEstoqueNoBanco(e)) return [];
    throw e;
  }
}

/** Itens da venda corrigida: os mesmos; com um item só, o preço unitário acompanha o valor. */
export function itensCorrigidos(antigos: readonly ItemVenda[], valor: number): ItemNovo[] {
  const total = antigos.reduce((s, i) => s + i.quantidade * i.preco_unit_centavos, 0);
  return antigos.map((i) => ({
    peca_id: i.peca_id,
    quantidade: i.quantidade,
    preco_unit_centavos: antigos.length === 1 && total !== valor ? Math.round(valor / i.quantidade) : i.preco_unit_centavos,
  }));
}

export const conteudo = (l: LancamentoSalvo, campos: CamposCorrecao = {}): Lancamento => ({
  tipo: l.tipo,
  natureza: l.natureza,
  valor_centavos: l.valor_centavos,
  descricao: l.descricao,
  forma_pagamento: l.forma_pagamento,
  pessoa: l.pessoa,
  data: l.data,
  ...campos,
});

export function comEstoque(repo: RepositorioLancamentos, estoque: RepositorioEstoque): RepositorioLancamentos {
  const substituir: RepositorioLancamentos["substituir"] = async (id, novo) => {
    const antigos = await itensDaVenda(estoque, id);
    if (!antigos.length) return repo.substituir(id, novo);
    const feito = await estoque.substituirVenda(id, novo, itensCorrigidos(antigos, novo.valor_centavos));
    return feito && { anulado: feito.anulado, criado: feito.criado };
  };

  return {
    inserir: (l) => repo.inserir(l),
    listar: (f) => repo.listar(f),
    // Somas, extrato e fiados continuam sendo feitos pelo repositório (no banco).
    somarPeriodo: (de, ate) => repo.somarPeriodo(de, ate),
    aReceber: () => repo.aReceber(),
    listarFiadosDaPessoa: (chave) => repo.listarFiadosDaPessoa(chave),
    contaEmAberto: (chave) => repo.contaEmAberto(chave),
    totaisDoExtrato: (f) => repo.totaisDoExtrato(f),
    paginaDoExtrato: (f, antes, porPagina) => repo.paginaDoExtrato(f, antes, porPagina),
    listarExtrato: (f, opcoes) => repo.listarExtrato(f, opcoes),
    ultimos: (n) => repo.ultimos(n),
    buscarPorId: (id) => repo.buscarPorId(id),
    async anular(id) {
      if (!(await itensDaVenda(estoque, id)).length) return repo.anular(id);
      return (await estoque.anularVenda(id))?.lancamento ?? null;
    },
    async restaurar(id) {
      if (!(await itensDaVenda(estoque, id)).length) return repo.restaurar(id);
      return (await estoque.restaurarVenda(id))?.lancamento ?? null;
    },
    substituir,
    /** Com itens, corrigir no lugar apagaria o histórico: vira anular + criar (o id muda). */
    async atualizar(id, campos) {
      if (!(await itensDaVenda(estoque, id)).length) return repo.atualizar(id, campos);
      const atual = await repo.buscarPorId(id);
      if (!atual || atual.anulado_em) return null;
      return (await substituir(id, conteudo(atual, campos)))?.criado ?? null;
    },
  };
}

/**
 * Põe em cada venda o resumo do que foi vendido ("2 Blusa M"), para a lista de
 * hoje e o extrato. Se o estoque não puder ser lido, a lista vem sem isso.
 */
export async function anexarItens<T extends LancamentoSalvo>(estoque: RepositorioEstoque, lista: readonly T[]): Promise<T[]> {
  const ids = lista.filter((l) => l.natureza === "venda").map((l) => l.id);
  if (!ids.length) return [...lista];
  try {
    const itens = await estoque.itensDe(ids);
    return lista.map((l) => {
      const dela = itens.filter((i) => i.lancamento_id === l.id);
      return dela.length ? { ...l, itens: resumoDosItens(dela) } : l;
    });
  } catch (e) {
    console.error("[estoque] lista sem os itens", e);
    return [...lista];
  }
}
