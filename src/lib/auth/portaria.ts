import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { z } from "zod";
import { cenarioDemoAtivo, USUARIO_DEMO } from "@/lib/dados/modo-demo";
import { DOCUMENTOS, NOMES_DOCUMENTOS, type Aceite } from "@/lib/legal/versoes";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { criarClienteSupabase } from "@/lib/supabase/server";
import { lerAcesso, type SituacaoAcesso } from "./acesso";
import { COOKIE_CONVITE, convitePassou, lerCodigoConvite, RESULTADOS_CONVITE, type ResultadoConvite } from "./codigo-convite";
import { PAGINA_CONVERSA, PAGINA_CONVITE } from "./rotas";

/**
 * O que dá para fazer entre entrar com o Google e usar o app: resgatar o
 * convite e aceitar os termos. Separado do Contexto de propósito: quem ainda
 * não foi liberado só alcança isto, nunca os repositórios de dados.
 */
export type Portaria = {
  userId: string;
  email: string | null;
  situacao(): Promise<SituacaoAcesso>;
  resgatar(codigo: string): Promise<ResultadoConvite>;
  /** Grava o aceite da versão atual dos dois documentos. Repetir não muda nada. */
  aceitar(): Promise<void>;
};

const Resultado = z.enum(RESULTADOS_CONVITE);

export function criarPortariaSupabase(supabase: SupabaseClient, userId: string, email: string | null): Portaria {
  return {
    userId,
    email,
    situacao: () => lerAcesso(supabase),
    async resgatar(codigo) {
      const { data, error } = await supabase.rpc("resgatar_convite", { p_codigo: codigo });
      if (error) throw new Error(`Falha ao resgatar o convite: ${error.message}`, { cause: error });
      return Resultado.parse(data);
    },
    async aceitar() {
      const linhas = NOMES_DOCUMENTOS.map((documento) => ({
        user_id: userId,
        documento,
        versao: DOCUMENTOS[documento].versao,
      }));
      const { error } = await supabase
        .from("aceites")
        .upsert(linhas, { onConflict: "user_id,documento,versao", ignoreDuplicates: true });
      if (error) throw new Error(`Falha ao gravar o aceite: ${error.message}`, { cause: error });
    },
  };
}

/** Só no `next dev` com MEIVA_DADOS_DEMO: as telas abrem sem login, para os screenshots. */
function portariaDemo(): Portaria {
  const aceites: Aceite[] = [];
  return {
    userId: USUARIO_DEMO,
    email: "maria@example.test",
    situacao: async () => ({ acesso: "sem-convite", aceites }),
    resgatar: async (codigo) => (codigo === "FEIRA-2026" ? "liberado" : "invalido"),
    aceitar: async () => {},
  };
}

/** null = sem sessão. Não confere convite nem aceite: quem chama é que resolve isso. */
export async function portariaDaRequisicao(): Promise<Portaria | null> {
  await connection();
  if (cenarioDemoAtivo()) return portariaDemo();
  if (!supabaseConfigurado()) return null;
  const supabase = await criarClienteSupabase();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) return null;
  return criarPortariaSupabase(supabase, userId, data.claims.email ?? null);
}

/**
 * Resgata o código do link do QR e diz para onde ir. `resolvido` false = o
 * banco não respondeu: o cookie fica, e a tela /convite já vem com o código.
 */
export async function resgatarDoLink(
  portaria: Pick<Portaria, "resgatar">,
  codigo: string,
  destino: string = PAGINA_CONVERSA,
): Promise<{ destino: string; resolvido: boolean }> {
  try {
    const r = await portaria.resgatar(codigo);
    return { destino: convitePassou(r) ? destino : `${PAGINA_CONVITE}?motivo=${r}`, resolvido: true };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { destino: `${PAGINA_CONVITE}?motivo=falha`, resolvido: false };
  }
}

/** Código guardado pelo link do QR (/c/<CODIGO>), se ainda houver. */
export async function codigoGuardado(): Promise<string | null> {
  return lerCodigoConvite((await cookies()).get(COOKIE_CONVITE)?.value);
}
