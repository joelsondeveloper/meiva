import type { TipoMovimento } from "./tipos";

/**
 * O que cada operação faz com a contagem. Funções puras; o banco repete as
 * mesmas regras nas funções da migração 0008 (uma transação por operação).
 *
 *   * a venda nunca é barrada: a contagem pode ficar negativa, e aí a peça
 *     fica marcada para conferir;
 *   * peça não contada (contagem null) só ganha histórico;
 *   * anular, restaurar e corrigir só mexem na contagem dos itens que a
 *     baixaram quando a venda foi anotada (`contada`).
 */

/** Um movimento a gravar. `quantidade` com sinal; `contado` = mexe na contagem. */
export type Passo = { peca_id: string; tipo: TipoMovimento; quantidade: number; contado: boolean };

export type ItemBaixado = { peca_id: string; quantidade: number; contada: boolean };

/** Contagem e marca de conferir depois de um movimento. */
export function aplicar(
  contagem: number | null,
  conferir: boolean,
  passo: Pick<Passo, "quantidade" | "contado">,
): { contagem: number | null; conferir: boolean } {
  if (!passo.contado || contagem === null) return { contagem, conferir };
  const nova = contagem + passo.quantidade;
  return { contagem: nova, conferir: conferir || nova < 0 };
}

/** A mesma peça duas vezes numa venda: soma, com o preço médio por peça (como estoque__gravar_item). */
export function juntarItens<T extends { quantidade: number; preco_unit_centavos: number }>(a: T, b: T): T {
  const quantidade = a.quantidade + b.quantidade;
  const total = a.quantidade * a.preco_unit_centavos + b.quantidade * b.preco_unit_centavos;
  return { ...a, quantidade, preco_unit_centavos: Math.round(total / quantidade) };
}

export function aoVender(peca_id: string, contagem: number | null, quantidade: number): Passo {
  return { peca_id, tipo: "venda", quantidade: -quantidade, contado: contagem !== null };
}

export const aoAnular = (itens: readonly ItemBaixado[]): Passo[] =>
  itens.map((i) => ({ peca_id: i.peca_id, tipo: "anulacao_venda", quantidade: i.quantidade, contado: i.contada }));

export const aoRestaurar = (itens: readonly ItemBaixado[]): Passo[] =>
  itens.map((i) => ({ peca_id: i.peca_id, tipo: "restauracao_venda", quantidade: -i.quantidade, contado: i.contada }));

/**
 * Itens da venda corrigida: peça que já estava na venda mantém o que valia;
 * peça nova baixa se está sendo contada agora.
 */
export function contadaNaCorrecao(antigos: readonly ItemBaixado[], peca_id: string, contagemAtual: number | null): boolean {
  const dela = antigos.filter((i) => i.peca_id === peca_id);
  return dela.length ? dela.some((i) => i.contada) : contagemAtual !== null;
}

/** Só a diferença entre a venda antiga e a corrigida, peça por peça. */
export function aoCorrigir(antigos: readonly ItemBaixado[], novos: readonly ItemBaixado[]): Passo[] {
  const ids = [...new Set([...antigos, ...novos].map((i) => i.peca_id))].sort();
  return ids.flatMap((peca_id) => {
    const soma = (l: readonly ItemBaixado[]) => l.filter((i) => i.peca_id === peca_id).reduce((s, i) => s + i.quantidade, 0);
    const delta = soma(antigos) - soma(novos);
    if (delta === 0) return [];
    const contado = [...antigos, ...novos].some((i) => i.peca_id === peca_id && i.contada);
    return [{ peca_id, tipo: "correcao_venda" as const, quantidade: delta, contado }];
  });
}

export const aoChegar = (
  peca_id: string,
  contagem: number | null,
  quantidade: number,
  tipo: "entrada" | "devolucao",
): Passo => ({ peca_id, tipo, quantidade, contado: contagem !== null });

/** "Tenho 8": primeira vez começa a contar; depois é ajuste. Sempre conta. */
export const aoContar = (peca_id: string, contagem: number | null, informada: number): Passo => ({
  peca_id,
  tipo: contagem === null ? "contagem_inicial" : "ajuste",
  quantidade: informada - (contagem ?? 0),
  contado: true,
});

/** [−] [+]: só em peça contada, e o [−] não passa de zero. */
export const podeAjustar = (contagem: number | null, delta: number) =>
  contagem !== null && delta !== 0 && !(delta < 0 && contagem + delta < 0);
