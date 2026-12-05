import type { SupabaseClient } from "@supabase/supabase-js";
import { hojeBR } from "@/lib/datas";
import { segundosAteMeiaNoiteBR } from "@/lib/rate-limit";

/**
 * Cota diária por pessoa: quantas mensagens (agente) e quantos áudios
 * (transcrição) cada conta pode usar por dia. Zera à meia-noite de Brasília.
 * Protege o gasto com a IA; o limite curto (rajada) continua em rate-limit.ts.
 *
 * No banco: tabela uso_diario + função consumir_cota (migração 0003), chamadas
 * com a service_role. Nos testes e no modo demonstração: em memória.
 */

export type TipoCota = "mensagens" | "audios";

export type ResultadoCota = { ok: boolean; tenteEmSegundos: number };

/** Cotas de UMA pessoa. `consumir` gasta 1 se ainda houver, atomicamente. */
export interface Cotas {
  consumir(tipo: TipoCota): Promise<ResultadoCota>;
}

export type Limites = Record<TipoCota, number>;

export const LIMITES_PADRAO: Limites = { mensagens: 200, audios: 30 };

const lerInteiro = (valor: string | undefined, padrao: number) => {
  const n = Number(valor);
  return valor?.trim() && Number.isInteger(n) && n >= 0 ? n : padrao;
};

/** MEIVA_LIMITE_MENSAGENS_DIA e MEIVA_LIMITE_AUDIOS_DIA (valor inválido = padrão). */
export function lerLimites(env: Record<string, string | undefined> = process.env): Limites {
  return {
    mensagens: lerInteiro(env.MEIVA_LIMITE_MENSAGENS_DIA, LIMITES_PADRAO.mensagens),
    audios: lerInteiro(env.MEIVA_LIMITE_AUDIOS_DIA, LIMITES_PADRAO.audios),
  };
}

/** Cota no Supabase. `admin` é o cliente service_role (uso_diario é fechada para os outros papéis). */
export function cotasSupabase(admin: SupabaseClient, userId: string, limites: Limites = lerLimites()): Cotas {
  return {
    async consumir(tipo) {
      const agora = Date.now();
      const { data, error } = await admin.rpc("consumir_cota", {
        p_user_id: userId,
        p_dia: hojeBR(new Date(agora)),
        p_tipo: tipo,
        p_limite: limites[tipo],
      });
      if (error) throw new Error(`Falha ao conferir a cota: ${error.message}`, { cause: error });
      const linha = (Array.isArray(data) ? data[0] : data) as { permitido?: boolean } | null;
      return linha?.permitido
        ? { ok: true, tenteEmSegundos: 0 }
        : { ok: false, tenteEmSegundos: segundosAteMeiaNoiteBR(agora) };
    },
  };
}

/**
 * Cotas em memória, com o mesmo comportamento do banco: contam por pessoa e
 * por dia de Brasília. `agora` é injetável para testar a virada do dia.
 */
export function criarCotasMemoria(limites: Limites = lerLimites(), agora: () => number = Date.now) {
  const usados = new Map<string, number>();
  return {
    paraUsuario(userId: string): Cotas {
      return {
        async consumir(tipo) {
          const t = agora();
          const chave = `${userId}|${hojeBR(new Date(t))}|${tipo}`;
          const atual = usados.get(chave) ?? 0;
          if (atual >= limites[tipo]) return { ok: false, tenteEmSegundos: segundosAteMeiaNoiteBR(t) };
          usados.set(chave, atual + 1);
          return { ok: true, tenteEmSegundos: 0 };
        },
      };
    },
    limpar() {
      usados.clear();
    },
    limparDe(userId: string) {
      for (const chave of usados.keys()) if (chave.startsWith(`${userId}|`)) usados.delete(chave);
    },
  };
}

/** Texto e status combinados: "Você chegou ao limite de hoje. Volta amanhã." (429). */
export const MENSAGEM_LIMITE_DIA = "Você chegou ao limite de hoje. Volta amanhã.";

export function respostaLimiteDoDia(tenteEmSegundos: number): Response {
  return Response.json(
    { error: MENSAGEM_LIMITE_DIA },
    { status: 429, headers: { "retry-after": String(tenteEmSegundos) } },
  );
}
