import type { Lancamento } from "@/lib/interpreter/schema";

/**
 * "Como o dinheiro entrou": entradas do período separadas por forma de
 * pagamento, como num extrato. Função pura, valores em centavos.
 */

/** Formas mostradas no Resumo. "sem_forma" é o lançamento sem forma informada. */
export type FormaDoResumo = "pix" | "dinheiro" | "cartao" | "outro" | "sem_forma";

export const ROTULO_DA_FORMA: Record<FormaDoResumo, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  outro: "Outra forma",
  sem_forma: "Sem forma informada",
};

/** Desempate quando dois valores são iguais (ordem estável e previsível). */
const ORDEM: readonly FormaDoResumo[] = ["pix", "dinheiro", "cartao", "outro", "sem_forma"];

export type LinhaForma = {
  forma: FormaDoResumo;
  rotulo: string;
  valor_centavos: number;
  /** Percentual inteiro do total de entradas; a soma das linhas é 100. */
  percentual: number;
};

export type EntradasPorForma = {
  /** Total que entrou no caixa (o mesmo "Entrou" do Resumo). */
  total: number;
  /** Só as formas com valor > 0, do maior para o menor. */
  formas: LinhaForma[];
  /** Vendido fiado no período: fora do total e do saldo. */
  aReceber: number;
};

type LancamentoParaForma = Pick<Lancamento, "tipo" | "natureza" | "valor_centavos" | "forma_pagamento"> & {
  anulado_em?: string | null;
};

/**
 * Agrupa as entradas por forma de pagamento.
 *
 * Regras (as mesmas de calcularSaldo, para o total bater com o "Entrou"):
 *  - anulados (desfeitos) não contam;
 *  - fiado não entrou no caixa: venda fiado vai para `aReceber`, fora do total;
 *    despesa fiado (compra a prazo) fica de fora de tudo;
 *  - entradas = vendas à vista, recebimentos de fiado e caixa inicial (aporte);
 *  - forma nula vira "Sem forma informada".
 */
export function agruparEntradasPorForma(lancamentos: readonly LancamentoParaForma[]): EntradasPorForma {
  const soma = new Map<FormaDoResumo, number>();
  let aReceber = 0;

  for (const l of lancamentos) {
    if (l.anulado_em) continue;
    if (l.forma_pagamento === "fiado") {
      if (l.natureza === "venda") aReceber += l.valor_centavos;
      continue;
    }
    if (l.tipo !== "entrada") continue;
    const forma: FormaDoResumo = l.forma_pagamento ?? "sem_forma";
    soma.set(forma, (soma.get(forma) ?? 0) + l.valor_centavos);
  }

  return montarEntradasPorForma(Object.fromEntries(soma), aReceber);
}

/** Monta as linhas da tela a partir das somas por forma (no app, feitas no banco). */
export function montarEntradasPorForma(
  somas: Partial<Record<FormaDoResumo, number>>,
  aReceber: number,
): EntradasPorForma {
  const comValor = ORDEM.filter((f) => (somas[f] ?? 0) > 0)
    .map((forma) => ({ forma, valor_centavos: somas[forma] ?? 0 }))
    .sort((a, b) => b.valor_centavos - a.valor_centavos || ORDEM.indexOf(a.forma) - ORDEM.indexOf(b.forma));

  const total = comValor.reduce((s, f) => s + f.valor_centavos, 0);
  const percentuais = percentuaisInteiros(comValor.map((f) => f.valor_centavos));

  return {
    total,
    formas: comValor.map((f, i) => ({ ...f, rotulo: ROTULO_DA_FORMA[f.forma], percentual: percentuais[i] })),
    aReceber,
  };
}

/**
 * Percentuais inteiros que somam exatamente 100 (método do maior resto):
 * arredonda tudo para baixo e dá o ponto que falta a quem perdeu mais no
 * arredondamento. Assim a soma nunca passa de 100 nem fica em 99.
 * Lista vazia ou total zero devolve zeros.
 */
export function percentuaisInteiros(valores: readonly number[]): number[] {
  const total = valores.reduce((s, v) => s + v, 0);
  if (total <= 0) return valores.map(() => 0);

  const exatos = valores.map((v) => (v * 100) / total);
  const base = exatos.map(Math.floor);
  let faltam = 100 - base.reduce((s, v) => s + v, 0);

  const porResto = exatos
    .map((e, i) => ({ i, resto: e - Math.floor(e) }))
    .sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of porResto) {
    if (faltam <= 0) break;
    base[i] += 1;
    faltam -= 1;
  }
  return base;
}
