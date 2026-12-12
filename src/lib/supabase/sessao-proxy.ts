import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { chavePublicaSupabase, supabaseConfigurado, urlSupabase } from "./env";

/**
 * Renova a sessão no proxy (uma vez por navegação) e diz quem está logado.
 *
 * O padrão do @supabase/ssr: o cliente lê os cookies da requisição; se o
 * token venceu, troca pelo refresh token e grava os cookies novos em DOIS
 * lugares: na requisição (para a página/rota que vem depois já ver o token
 * novo) e na resposta (para o navegador guardar). Junto com os cookies vêm
 * cabeçalhos de "não guardar em cache" (Cache-Control: private, no-store),
 * para nenhuma CDN servir a sessão de uma pessoa para outra.
 *
 * Sessão longa: o access token dura 1 h e é renovado aqui sozinho; o refresh
 * token não vence (padrão do Supabase) e o cookie dura 400 dias (padrão do
 * @supabase/ssr). A pessoa só entra de novo se sair ou ficar 400 dias fora.
 *
 * Sem Supabase configurado, ou se a renovação falhar, devolve sessao null:
 * na dúvida, fechado. Com sessão, devolve também o cliente com o login da
 * pessoa, para o proxy conferir o convite e o aceite.
 */
export async function atualizarSessao(
  request: NextRequest,
): Promise<{ resposta: NextResponse; sessao: { userId: string; supabase: SupabaseClient } | null }> {
  let resposta = NextResponse.next({ request });
  if (!supabaseConfigurado()) return { resposta, sessao: null };

  const supabase = createServerClient(urlSupabase(), chavePublicaSupabase(), {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(lista, cabecalhos) {
        for (const { name, value } of lista) request.cookies.set(name, value);
        resposta = NextResponse.next({ request });
        for (const { name, value, options } of lista) resposta.cookies.set(name, value, options);
        for (const [chave, valor] of Object.entries(cabecalhos ?? {})) resposta.headers.set(chave, valor);
      },
    },
  });

  // Nada entre criar o cliente e getClaims(): é aqui que a renovação acontece.
  try {
    const { data, error } = await supabase.auth.getClaims();
    const userId = !error && typeof data?.claims?.sub === "string" ? data.claims.sub : null;
    return { resposta, sessao: userId ? { userId, supabase } : null };
  } catch (e) {
    console.error("Falha ao conferir a sessão:", e instanceof Error ? e.message : e);
    return { resposta, sessao: null };
  }
}

/**
 * Leva os cookies (e os cabeçalhos de cache) que a renovação gravou para
 * outra resposta, como um redirecionamento. Sem isso, a pessoa perderia a
 * sessão renovada no meio do caminho.
 */
export function copiarSessao(de: NextResponse, para: NextResponse): NextResponse {
  for (const cookie of de.cookies.getAll()) para.cookies.set(cookie);
  for (const chave of ["cache-control", "expires", "pragma"]) {
    const valor = de.headers.get(chave);
    if (valor) para.headers.set(chave, valor);
  }
  return para;
}
