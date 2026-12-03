import type { SupabaseClient } from "@supabase/supabase-js";
import { ehIdHabilidade, type IdHabilidade } from "./catalogo";
import type {
  LinhaHabilidade,
  Perfil,
  RegistroSugestao,
  RepositorioHabilidades,
  RespostaSugestao,
} from "./tipos";

/** Falha de leitura/escrita nas tabelas de habilidades. */
export class ErroRepositorioHabilidades extends Error {
  constructor(
    message: string,
    /** Código do Postgres/PostgREST (ex.: 42P01 = tabela não existe: migração 0005 não aplicada). */
    readonly codigo?: string,
  ) {
    super(message);
    this.name = "ErroRepositorioHabilidades";
  }
}

function falha(acao: string, error: { message: string; code?: string }): never {
  throw new ErroRepositorioHabilidades(`Falha ao ${acao}: ${error.message}`, error.code);
}

const COLUNAS_PERFIL =
  "nome, segmento, boas_vindas_concluida_em, boas_vindas_passo, sugestoes_ligadas, ignoradas_seguidas, sugestoes_pausadas_em, marcos";
const COLUNAS_HABILIDADE =
  "habilidade, ligada, ligada_em, origem, recusas, ultima_recusa_em, bloqueada_ate, ultima_sugestao_em, aba_aberta_em";
const COLUNAS_SUGESTAO = "id, habilidade, sugerida_em, resposta, respondida_em";

/**
 * Repositório de habilidades de UMA pessoa no Supabase, com o cliente do
 * login dela (o RLS vale). Como no repositório de lançamentos, toda consulta
 * também filtra por user_id e toda escrita grava o user_id explícito.
 */
export function criarRepositorioHabilidadesSupabase(supabase: SupabaseClient, userId: string): RepositorioHabilidades {
  if (!userId) throw new ErroRepositorioHabilidades("Repositório sem dono: userId vazio.");

  return {
    async lerPerfil() {
      const { data, error } = await supabase
        .from("perfil_usuario")
        .select(COLUNAS_PERFIL)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) falha("ler o perfil", error);
      return (data ?? null) as Perfil | null;
    },

    async salvarPerfil(campos) {
      const { error } = await supabase
        .from("perfil_usuario")
        .upsert({ ...campos, user_id: userId, atualizado_em: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) falha("salvar o perfil", error);
    },

    async listar() {
      const { data, error } = await supabase.from("habilidades_usuario").select(COLUNAS_HABILIDADE).eq("user_id", userId);
      if (error) falha("listar habilidades", error);
      // Linha de habilidade que o código não conhece mais é ignorada.
      return ((data ?? []) as LinhaHabilidade[]).filter((l) => ehIdHabilidade(l.habilidade));
    },

    async salvar(linha: LinhaHabilidade) {
      const { error } = await supabase
        .from("habilidades_usuario")
        .upsert({ ...linha, user_id: userId }, { onConflict: "user_id,habilidade" });
      if (error) falha("salvar habilidade", error);
    },

    async registrarSugestao(habilidade: IdHabilidade, sugeridaEm: string) {
      const { data, error } = await supabase
        .from("sugestoes_log")
        .insert({ user_id: userId, habilidade, sugerida_em: sugeridaEm })
        .select(COLUNAS_SUGESTAO)
        .single();
      if (error) falha("registrar sugestão", error);
      return data as RegistroSugestao;
    },

    async pendentes() {
      const { data, error } = await supabase
        .from("sugestoes_log")
        .select(COLUNAS_SUGESTAO)
        .eq("user_id", userId)
        .is("resposta", null)
        .order("sugerida_em", { ascending: true });
      if (error) falha("listar sugestões pendentes", error);
      return (data ?? []) as RegistroSugestao[];
    },

    async ultimaSugestao(habilidade: IdHabilidade) {
      const { data, error } = await supabase
        .from("sugestoes_log")
        .select(COLUNAS_SUGESTAO)
        .eq("user_id", userId)
        .eq("habilidade", habilidade)
        .order("sugerida_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) falha("ler a última sugestão", error);
      return (data ?? null) as RegistroSugestao | null;
    },

    async responderSugestao(id: string, resposta: RespostaSugestao, respondidaEm: string) {
      const { error } = await supabase
        .from("sugestoes_log")
        .update({ resposta, respondida_em: respondidaEm })
        .eq("id", id)
        .eq("user_id", userId);
      if (error) falha("responder sugestão", error);
    },
  };
}
