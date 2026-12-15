import { tipoDasAtividades, type AtividadeTipo } from "./cnae";
import { cnpjValido, formatarCnpj, somenteDigitos } from "./cnpj";

/**
 * Consulta do CNPJ em API pública de dados abertos da Receita, SÓ no servidor.
 *   1. BrasilAPI (https://brasilapi.com.br/api/cnpj/v1/{cnpj});
 *   2. CNPJá aberto (https://open.cnpja.com/office/{cnpj}), se a primeira falhar.
 * Sem chave, com tempo curto. A resposta inteira fica só na memória desta
 * função: daqui sai SÓ o que a tela mostra para a pessoa confirmar (nome
 * empresarial, atividade, abertura, se é MEI) e o que pode ser guardado
 * (camposParaGuardar). Endereço, sócios, telefone e e-mail são descartados aqui.
 * Nada disto vai para o modelo de IA: ele recebe só resumoParaIA.
 */

export const URL_BRASILAPI = "https://brasilapi.com.br/api/cnpj/v1/";
export const URL_CNPJA = "https://open.cnpja.com/office/";
/** Por tentativa. Duas fontes: no pior caso, ~2 × isto. */
export const TEMPO_CONSULTA_MS = 4_000;

/** O que a tela mostra para a pessoa conferir ("É você?"). Não é guardado. */
export type DadosConsulta = {
  cnpj: string;
  nomeEmpresarial: string;
  atividadePrincipal: string;
  /** YYYY-MM-DD */
  dataAbertura: string | null;
  /** null = a fonte não disse. */
  meiOptante: boolean | null;
  meiDesde: string | null;
  /** O CNPJ já foi MEI e saiu. */
  meiExcluido: boolean;
  situacao: string | null;
  /** null = não deu para saber pelo CNAE: perguntar. */
  atividadeTipo: AtividadeTipo | null;
  fonte: "brasilapi" | "cnpja";
};

export type ResultadoConsulta =
  | { ok: true; dados: DadosConsulta }
  | { ok: false; motivo: "invalido" | "nao_encontrado" | "indisponivel" };

export const TEXTO_INDISPONIVEL = "Não consegui consultar agora. Quer tentar depois?";
export const TEXTO_NAO_ENCONTRADO = "Não achei esse CNPJ. Confira os números e tente de novo.";
export const TEXTO_INVALIDO = "Esse CNPJ não está certo. Confira os 14 números.";

type Fetch = typeof fetch;

const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const data = (v: unknown): string | null => {
  const s = texto(v);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};
const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});

/** BrasilAPI → só os campos permitidos. */
export function lerBrasilApi(cnpj: string, j: unknown): DadosConsulta | null {
  const r = obj(j);
  const nome = texto(r.razao_social);
  if (!nome) return null;
  const secundarios = Array.isArray(r.cnaes_secundarios) ? r.cnaes_secundarios.map((c) => obj(c).codigo as number | string) : [];
  const exclusao = data(r.data_exclusao_do_mei);
  const optante = typeof r.opcao_pelo_mei === "boolean" ? r.opcao_pelo_mei : null;
  return {
    cnpj,
    nomeEmpresarial: nome,
    atividadePrincipal: texto(r.cnae_fiscal_descricao) ?? "Não informada",
    dataAbertura: data(r.data_inicio_atividade),
    meiOptante: optante,
    meiDesde: optante ? data(r.data_opcao_pelo_mei) : null,
    meiExcluido: optante === false && exclusao !== null,
    situacao: texto(r.descricao_situacao_cadastral),
    atividadeTipo: tipoDasAtividades([r.cnae_fiscal as number | string, ...secundarios].filter((c) => c !== undefined && c !== null)),
    fonte: "brasilapi",
  };
}

/** CNPJá aberto → só os campos permitidos. */
export function lerCnpja(cnpj: string, j: unknown): DadosConsulta | null {
  const r = obj(j);
  const empresa = obj(r.company);
  const nome = texto(empresa.name);
  if (!nome) return null;
  const principal = obj(r.mainActivity);
  const secundarias = Array.isArray(r.sideActivities) ? r.sideActivities.map((a) => obj(a).id as number | string) : [];
  const simei = obj(empresa.simei);
  const optante = typeof simei.optant === "boolean" ? simei.optant : null;
  const historico = Array.isArray(simei.history) ? simei.history : [];
  return {
    cnpj,
    nomeEmpresarial: nome,
    atividadePrincipal: texto(principal.text) ?? "Não informada",
    dataAbertura: data(r.founded),
    meiOptante: optante,
    meiDesde: optante ? data(simei.since) : null,
    meiExcluido: optante === false && historico.length > 0,
    situacao: texto(obj(r.status).text),
    atividadeTipo: tipoDasAtividades([principal.id as number | string, ...secundarias].filter((c) => c !== undefined && c !== null)),
    fonte: "cnpja",
  };
}

type Tentativa = { dados: DadosConsulta } | { naoExiste: true } | { falhou: true };

async function tentar(
  fetcher: Fetch,
  url: string,
  ler: (cnpj: string, j: unknown) => DadosConsulta | null,
  cnpj: string,
  tempoMs: number,
): Promise<Tentativa> {
  try {
    const r = await fetcher(url + cnpj, {
      headers: { accept: "application/json", "user-agent": "meiva" },
      signal: AbortSignal.timeout(tempoMs),
      cache: "no-store",
    });
    if (r.status === 404) return { naoExiste: true };
    if (!r.ok) return { falhou: true };
    const dados = ler(cnpj, await r.json());
    return dados ? { dados } : { falhou: true };
  } catch {
    return { falhou: true };
  }
}

/** Resultados recentes (mesma instância): a confirmação não consulta de novo. Só o que já foi filtrado. */
const recentes = new Map<string, { quando: number; dados: DadosConsulta }>();
const VALIDADE_CACHE_MS = 10 * 60 * 1000;

export function limparCacheConsulta() {
  recentes.clear();
}

export async function consultarCnpj(
  entrada: string,
  { fetcher = fetch, tempoMs = TEMPO_CONSULTA_MS, agora = Date.now }: { fetcher?: Fetch; tempoMs?: number; agora?: () => number } = {},
): Promise<ResultadoConsulta> {
  const cnpj = somenteDigitos(entrada);
  if (!cnpjValido(cnpj)) return { ok: false, motivo: "invalido" };

  const guardado = recentes.get(cnpj);
  if (guardado && agora() - guardado.quando < VALIDADE_CACHE_MS) return { ok: true, dados: guardado.dados };

  let naoExiste = 0;
  for (const [url, ler] of [
    [URL_BRASILAPI, lerBrasilApi],
    [URL_CNPJA, lerCnpja],
  ] as const) {
    const t = await tentar(fetcher, url, ler, cnpj, tempoMs);
    if ("dados" in t) {
      if (recentes.size > 500) recentes.clear();
      recentes.set(cnpj, { quando: agora(), dados: t.dados });
      return { ok: true, dados: t.dados };
    }
    if ("naoExiste" in t) naoExiste++;
  }
  return { ok: false, motivo: naoExiste === 2 ? "nao_encontrado" : "indisponivel" };
}

export const textoDoMotivo = (m: "invalido" | "nao_encontrado" | "indisponivel") =>
  m === "invalido" ? TEXTO_INVALIDO : m === "nao_encontrado" ? TEXTO_NAO_ENCONTRADO : TEXTO_INDISPONIVEL;

/** É MEI agora? (optante e não excluído). null = a fonte não disse. */
export const ehMei = (d: Pick<DadosConsulta, "meiOptante">): boolean | null => d.meiOptante;

/**
 * As ÚNICAS colunas que vão para perfil_usuario. Qualquer outro dado da
 * consulta (nome, endereço, sócios, telefone, e-mail) nunca sai daqui.
 */
export type CamposMei = {
  cnpj: string | null;
  mei_optante: boolean | null;
  mei_desde: string | null;
  data_abertura: string | null;
  atividade_tipo: AtividadeTipo | null;
  cnpj_conferido_em: string | null;
};

export const CAMPOS_MEI_VAZIOS: CamposMei = {
  cnpj: null,
  mei_optante: null,
  mei_desde: null,
  data_abertura: null,
  atividade_tipo: null,
  cnpj_conferido_em: null,
};

export function camposParaGuardar(d: DadosConsulta, atividade: AtividadeTipo | null, agoraISO: string): CamposMei {
  return {
    cnpj: d.cnpj,
    mei_optante: d.meiOptante,
    mei_desde: d.meiDesde,
    data_abertura: d.dataAbertura,
    atividade_tipo: atividade ?? d.atividadeTipo,
    cnpj_conferido_em: agoraISO,
  };
}

/**
 * O que a tela mostra no "É você?". Não é guardado em lugar nenhum (nem no
 * histórico do chat no aparelho) e não vai para a IA.
 */
export type EmpresaConsultada = {
  cnpj: string;
  cnpjFormatado: string;
  nomeEmpresarial: string;
  atividadePrincipal: string;
  dataAbertura: string | null;
  meiOptante: boolean | null;
  meiExcluido: boolean;
  atividadeTipo: AtividadeTipo | null;
};

export function paraTela(d: DadosConsulta): EmpresaConsultada {
  return {
    cnpj: d.cnpj,
    cnpjFormatado: formatarCnpj(d.cnpj),
    nomeEmpresarial: d.nomeEmpresarial,
    atividadePrincipal: d.atividadePrincipal,
    dataAbertura: d.dataAbertura,
    meiOptante: d.meiOptante,
    meiExcluido: d.meiExcluido,
    atividadeTipo: d.atividadeTipo,
  };
}

/** O que o modelo de IA pode saber da consulta: só o derivado. */
export function resumoParaIA(d: DadosConsulta) {
  return {
    eh_mei: d.meiOptante,
    tipo_atividade: d.atividadeTipo,
    ano_abertura: d.dataAbertura ? Number(d.dataAbertura.slice(0, 4)) : null,
  };
}
