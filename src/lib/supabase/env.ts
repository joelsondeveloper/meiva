/**
 * Endereço e chave pública do Supabase. A chave "anon" (ou "publishable",
 * nome novo no painel) é pública por definição: a segurança dos dados vem do
 * RLS no banco, não de esconder essa chave.
 *
 * Lidas por nome literal (process.env.NEXT_PUBLIC_...) para o Next conseguir
 * embutir os valores no código do navegador.
 */

export function urlSupabase(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL não definida (veja .env.example).");
  return url;
}

export function chavePublicaSupabase(): string {
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!chave) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY não definida (veja .env.example).");
  return chave;
}

/** true quando dá para falar com o Supabase (sem isso, ninguém fica logado). */
export function supabaseConfigurado(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  );
}
