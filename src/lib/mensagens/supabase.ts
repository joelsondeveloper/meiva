import type { SupabaseClient } from "@supabase/supabase-js";
import type { RepositorioMensagens, Reserva } from "./tipos";

/**
 * Mensagens processadas no Supabase (migração 0010). Reservar é UMA função do
 * banco (reservar_mensagem): limpa as velhas, tenta inserir e, se a chave já
 * existe, diz em que pé está, tudo atômico. Usa o cliente com o login da pessoa
 * (RLS por dono).
 */
export function criarRepositorioMensagensSupabase(supabase: SupabaseClient, userId: string): RepositorioMensagens {
  const tabela = () => supabase.from("mensagens_processadas");

  return {
    async reservar(chave): Promise<Reserva> {
      const { data, error } = await supabase.rpc("reservar_mensagem", { p_chave: chave });
      if (error) throw new Error(`reservar mensagem: ${error.message}`);
      const linha = (Array.isArray(data) ? data[0] : data) as { r_resultado?: string; r_resposta?: unknown } | undefined;
      if (linha?.r_resultado === "nova") return { estado: "nova" };
      if (linha?.r_resultado === "concluida") return { estado: "concluida", resposta: linha.r_resposta };
      return { estado: "processando" };
    },

    async concluir(chave, resposta) {
      const { error } = await tabela().update({ estado: "concluida", resposta }).eq("user_id", userId).eq("chave", chave);
      if (error) throw new Error(`guardar resposta: ${error.message}`);
    },

    async liberar(chave) {
      const { error } = await tabela().delete().eq("user_id", userId).eq("chave", chave).eq("estado", "processando");
      if (error) throw new Error(`liberar mensagem: ${error.message}`);
    },
  };
}
