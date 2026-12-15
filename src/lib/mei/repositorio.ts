import type { SupabaseClient } from "@supabase/supabase-js";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { ehAtividadeTipo } from "./cnae";
import { CAMPOS_MEI_VAZIOS, type CamposMei } from "./consulta";
import { lerParametrosDoBanco, type ParametrosMei } from "./parametros";

/**
 * Dados do MEI de UMA pessoa: as colunas de CNPJ em perfil_usuario, os
 * parâmetros legais do ano e o faturamento do ano (para o teto).
 * Separado do repositório de habilidades de propósito: se a migração 0013
 * não estiver aplicada, só o MEI fica indisponível; o resto do app segue.
 */
export interface RepositorioMei {
  lerCampos(): Promise<CamposMei>;
  salvarCampos(campos: Partial<CamposMei>): Promise<void>;
  parametros(ano: number): Promise<ParametrosMei | null>;
  /** Vendas não anuladas do ano (inclusive fiado), em centavos. */
  faturamento(ano: number): Promise<number>;
}

export class ErroMei extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroMei";
  }
}

const COLUNAS = "cnpj, mei_optante, mei_desde, data_abertura, atividade_tipo, cnpj_conferido_em";

function normalizar(bruto: Record<string, unknown> | null): CamposMei {
  if (!bruto) return { ...CAMPOS_MEI_VAZIOS };
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    cnpj: texto(bruto.cnpj),
    mei_optante: typeof bruto.mei_optante === "boolean" ? bruto.mei_optante : null,
    mei_desde: texto(bruto.mei_desde)?.slice(0, 10) ?? null,
    data_abertura: texto(bruto.data_abertura)?.slice(0, 10) ?? null,
    atividade_tipo: ehAtividadeTipo(bruto.atividade_tipo) ? bruto.atividade_tipo : null,
    cnpj_conferido_em: texto(bruto.cnpj_conferido_em),
  };
}

export function criarRepositorioMeiSupabase(supabase: SupabaseClient, userId: string): RepositorioMei {
  if (!userId) throw new ErroMei("Repositório sem dono: userId vazio.");
  const falha = (acao: string, error: { message: string }): never => {
    throw new ErroMei(`Falha ao ${acao}: ${error.message}`);
  };
  return {
    async lerCampos() {
      const { data, error } = await supabase.from("perfil_usuario").select(COLUNAS).eq("user_id", userId).maybeSingle();
      if (error) falha("ler o CNPJ", error);
      return normalizar(data as Record<string, unknown> | null);
    },
    async salvarCampos(campos) {
      const { error } = await supabase
        .from("perfil_usuario")
        .upsert({ ...campos, user_id: userId, atualizado_em: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) falha("salvar o CNPJ", error);
    },
    async parametros(ano) {
      const { data, error } = await supabase.rpc("parametros_mei_do_ano", { p_ano: ano });
      if (error) falha("ler os valores do MEI", error);
      return lerParametrosDoBanco(data);
    },
    async faturamento(ano) {
      const { data, error } = await supabase.rpc("faturamento_do_ano", { p_ano: ano });
      if (error) falha("somar o faturamento", error);
      const n = Number(data ?? 0);
      return Number.isFinite(n) ? n : 0;
    },
  };
}

/** Em memória (testes e modo demonstração). Os parâmetros são passados por quem cria. */
export function criarRepositorioMeiMemoria(
  lancamentos: RepositorioLancamentos,
  parametros: readonly ParametrosMei[] = [],
  inicial: Partial<CamposMei> = {},
): RepositorioMei & { campos: CamposMei } {
  const estado = { campos: { ...CAMPOS_MEI_VAZIOS, ...inicial } };
  return {
    get campos() {
      return estado.campos;
    },
    async lerCampos() {
      return { ...estado.campos };
    },
    async salvarCampos(campos) {
      estado.campos = { ...estado.campos, ...campos };
    },
    async parametros(ano) {
      return parametros.find((p) => p.ano === ano) ?? null;
    },
    async faturamento(ano) {
      const todos = await lancamentos.listar({ de: `${ano}-01-01`, ate: `${ano}-12-31` });
      return todos.filter((l) => l.natureza === "venda" && !l.anulado_em).reduce((s, l) => s + l.valor_centavos, 0);
    },
  };
}
