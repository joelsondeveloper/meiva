import type { ParametrosMei } from "./parametros";

/**
 * Teto de faturamento do MEI: ESTIMATIVA pelo que a pessoa anotou.
 * Regra completa e o que precisa de validação de contador: docs/mei/teto.md.
 *
 *   * faturamento = vendas não anuladas do ano, inclusive fiado no dia da
 *     venda (função faturamento_do_ano, no banco);
 *   * limite = teto anual; se o CNPJ abriu NESTE ano, o proporcional: meses
 *     desde o mês de abertura (inclusive) × valor mensal;
 *   * faixas: até 79% normal; 80% "atenção"; acima de 100% "passou";
 *     acima de 100% + tolerância "passou muito".
 * Todos os números vêm de parametros_mei do ano.
 */

export type Faixa = "normal" | "atencao" | "passou" | "passou_muito";

export type Teto = {
  ano: number;
  faturamento: number;
  limite: number;
  /** Arredondado para baixo (não diz 100% antes de chegar lá). */
  percentual: number;
  faixa: Faixa;
  /** Aberto no ano: limite proporcional. */
  proporcional: boolean;
  meses: number;
  /** Quanto falta para o limite (0 se passou). */
  falta: number;
  tolerancia: number;
};

export const FAIXA_ATENCAO = 80;

/** Meses de atividade no ano: do mês de abertura (inclusive) a dezembro; 12 se abriu antes. null se abriu depois. */
export function mesesNoAno(ano: number, dataAbertura: string | null): number | null {
  if (!dataAbertura) return 12;
  const anoAbertura = Number(dataAbertura.slice(0, 4));
  if (anoAbertura < ano) return 12;
  if (anoAbertura > ano) return null;
  return 12 - Number(dataAbertura.slice(5, 7)) + 1;
}

export function calcularTeto(p: ParametrosMei, faturamento: number, dataAbertura: string | null): Teto | null {
  const meses = mesesNoAno(p.ano, dataAbertura);
  if (meses === null) return null;
  const proporcional = meses < 12;
  const limite = proporcional ? meses * p.teto_mensal_proporcional_centavos : p.teto_anual_centavos;
  const percentual = Math.floor((faturamento * 100) / limite);
  const comTolerancia = limite + Math.floor((limite * p.tolerancia_percentual) / 100);
  const faixa: Faixa =
    faturamento > comTolerancia ? "passou_muito" : faturamento > limite ? "passou" : percentual >= FAIXA_ATENCAO ? "atencao" : "normal";
  return {
    ano: p.ano,
    faturamento,
    limite,
    percentual,
    faixa,
    proporcional,
    meses,
    falta: Math.max(0, limite - faturamento),
    tolerancia: p.tolerancia_percentual,
  };
}

/** Frase da faixa, para o cartão e para o agente. */
export function textoDaFaixa(t: Pick<Teto, "faixa" | "tolerancia">): string {
  switch (t.faixa) {
    case "normal":
      return "Dentro do limite.";
    case "atencao":
      return "Atenção: perto do limite.";
    case "passou":
      return "Passou do limite: converse com um contador.";
    case "passou_muito":
      return `Passou mais de ${t.tolerancia}%: procure um contador logo.`;
  }
}
