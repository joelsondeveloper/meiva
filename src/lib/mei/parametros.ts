import type { AtividadeTipo } from "./cnae";

/**
 * Parâmetros legais do MEI de um ano (tabela parametros_mei, migração 0013).
 * NENHUM valor legal (DAS, teto, salário mínimo, vencimento) fica escrito no
 * código: tudo vem da linha do ano no banco. Sem linha para o ano, o app não
 * mostra número nenhum e manda conferir no Portal do Empreendedor.
 * Como cadastrar o ano novo: docs/mei/parametros.md.
 */
export type ParametrosMei = {
  ano: number;
  salario_minimo_centavos: number;
  das_comercio_centavos: number;
  das_servicos_centavos: number;
  das_comercio_servicos_centavos: number;
  das_dia_vencimento: number;
  teto_anual_centavos: number;
  teto_mensal_proporcional_centavos: number;
  tolerancia_percentual: number;
  fonte_url: string;
  fonte_descricao: string;
  /** YYYY-MM-DD */
  conferido_em: string;
};

/** Endereços oficiais (não são valores legais: são para onde mandar a pessoa). */
export const PORTAL_EMPREENDEDOR = "https://www.gov.br/empresas-e-negocios/pt-br/empreendedor";
export const PGMEI = "https://www8.receita.fazenda.gov.br/SimplesNacional/Aplicacoes/ATSPO/pgmei.app/Identificacao";

export const TEXTO_SEM_PARAMETROS = "Confira o valor no Portal do Empreendedor.";

export function dasDoTipo(p: ParametrosMei, tipo: AtividadeTipo): number {
  if (tipo === "comercio") return p.das_comercio_centavos;
  if (tipo === "servicos") return p.das_servicos_centavos;
  return p.das_comercio_servicos_centavos;
}

/** Converte a linha do banco (bigint pode vir como texto) e recusa linha incompleta. */
export function lerParametrosDoBanco(bruto: unknown): ParametrosMei | null {
  if (!bruto || typeof bruto !== "object") return null;
  const r = bruto as Record<string, unknown>;
  const n = (k: string) => {
    const v = typeof r[k] === "string" ? Number(r[k]) : r[k];
    return typeof v === "number" && Number.isFinite(v) ? v : NaN;
  };
  const p: ParametrosMei = {
    ano: n("ano"),
    salario_minimo_centavos: n("salario_minimo_centavos"),
    das_comercio_centavos: n("das_comercio_centavos"),
    das_servicos_centavos: n("das_servicos_centavos"),
    das_comercio_servicos_centavos: n("das_comercio_servicos_centavos"),
    das_dia_vencimento: n("das_dia_vencimento"),
    teto_anual_centavos: n("teto_anual_centavos"),
    teto_mensal_proporcional_centavos: n("teto_mensal_proporcional_centavos"),
    tolerancia_percentual: n("tolerancia_percentual"),
    fonte_url: String(r.fonte_url ?? ""),
    fonte_descricao: String(r.fonte_descricao ?? ""),
    conferido_em: String(r.conferido_em ?? "").slice(0, 10),
  };
  const numeros = Object.entries(p).filter(([, v]) => typeof v === "number");
  if (numeros.some(([, v]) => !Number.isInteger(v) || (v as number) < 0)) return null;
  if (numeros.some(([k, v]) => k !== "tolerancia_percentual" && v === 0)) return null;
  if (!p.fonte_url.startsWith("https://") || !/^\d{4}-\d{2}-\d{2}$/.test(p.conferido_em)) return null;
  return p;
}

/** "13/12/2026". */
export function dataCurta(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}
