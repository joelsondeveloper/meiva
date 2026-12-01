import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente Supabase para o NAVEGADOR (componentes "use client"), com a sessão
 * nos mesmos cookies que o servidor lê. Hoje o app não fala com o banco pelo
 * navegador (tudo passa pelo servidor); fica pronto para quando precisar.
 * A chave é pública: quem protege os dados é o RLS.
 */

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient {
  if (browserClient) return browserClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !chave) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY não definidas (veja .env.example).");
  }

  browserClient = createBrowserClient(url, chave);
  return browserClient;
}
