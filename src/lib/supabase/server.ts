import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { chavePublicaSupabase, urlSupabase } from "./env";

/**
 * Cliente Supabase com o LOGIN DA PESSOA (cookies da sessão), para páginas,
 * route handlers e server actions. Usa a chave pública: o banco enxerga o
 * papel "authenticated" e o auth.uid() da pessoa, e o RLS vale de verdade.
 *
 * Crie um por requisição (nunca guarde em variável de módulo).
 *
 * Em Server Components o Next não deixa gravar cookie: aí o setAll falha em
 * silêncio, o que é seguro porque o proxy (src/proxy.ts) já renovou a sessão
 * antes da página renderizar.
 */
export async function criarClienteSupabase(): Promise<SupabaseClient> {
  const loja = await cookies();
  return createServerClient(urlSupabase(), chavePublicaSupabase(), {
    cookies: {
      getAll: () => loja.getAll(),
      setAll(lista) {
        try {
          for (const { name, value, options } of lista) loja.set(name, value, options);
        } catch {
          // Server Component: só leitura. O proxy cuida da renovação.
        }
      },
    },
  });
}

/**
 * Id da pessoa logada (o "sub" do JWT), ou null. getClaims() confere a
 * assinatura do token; getSession() sozinho não é confiável no servidor.
 */
export async function idDoUsuario(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}
