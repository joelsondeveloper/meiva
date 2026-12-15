import type { ParametrosMei } from "@/lib/mei/parametros";

/**
 * Parâmetros SÓ PARA TESTE. Os números de 2026 repetem a migração 0013 (para
 * os textos baterem com a tela); 2030 tem números inventados e diferentes de
 * propósito, para provar que o DAS segue o ano da competência.
 */
export const PARAMETROS_2026: ParametrosMei = {
  ano: 2026,
  salario_minimo_centavos: 162100,
  das_comercio_centavos: 8205,
  das_servicos_centavos: 8605,
  das_comercio_servicos_centavos: 8705,
  das_dia_vencimento: 20,
  teto_anual_centavos: 8100000,
  teto_mensal_proporcional_centavos: 675000,
  tolerancia_percentual: 20,
  fonte_url: "https://www8.receita.fazenda.gov.br/simplesnacional/noticias/NoticiaCompleta.aspx?id=c3b2044c-ff97-432a-b33c-ecf2a3df6dc3",
  fonte_descricao: "teste",
  conferido_em: "2026-12-13",
};

export const PARAMETROS_FICTICIOS_2030: ParametrosMei = {
  ...PARAMETROS_2026,
  ano: 2030,
  das_comercio_centavos: 11111,
  das_servicos_centavos: 22222,
  das_comercio_servicos_centavos: 33333,
  das_dia_vencimento: 15,
  conferido_em: "2030-01-05",
};
