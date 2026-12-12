import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { COOKIE_CONVITE } from "@/lib/auth/codigo-convite";
import { codigoGuardado, criarPortariaSupabase, resgatarDoLink } from "@/lib/auth/portaria";
import { destinoSeguro, PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { criarClienteSupabase } from "@/lib/supabase/server";
import type { ErroDaUrl } from "@/app/entrar/mensagens";

/**
 * GET /auth/callback  (rota pública)
 *
 * Volta do Google (?code=, fluxo PKCE) e dos links de e-mail
 * (?token_hash=&type=). Troca o que veio por uma sessão (cookies) e manda
 * para a Conversa, ou para ?proximo= se for um caminho interno.
 *
 * Entrar não exige convite (migração 0012); usar o app, sim. Se a pessoa veio
 * pelo link do QR (/c/<CODIGO>), o código está num cookie e é resgatado aqui:
 * ela nem vê a tela /convite. Sem código, o proxy manda para lá.
 *
 * Se algo falha, volta para /entrar com ?erro= de uma lista fechada (a tela
 * nunca mostra texto vindo da URL).
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const voltar = (erro: ErroDaUrl) => NextResponse.redirect(new URL(`${PAGINA_ENTRAR}?erro=${erro}`, url.origin));

  if (url.searchParams.get("error_description") ?? url.searchParams.get("error")) return voltar("google");

  const supabase = await criarClienteSupabase();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const tipo = url.searchParams.get("type") as EmailOtpType | null;
  const destino = destinoSeguro(url.searchParams.get("proximo"));

  try {
    let usuario: { id: string; email?: string } | null;
    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return voltar("google");
      usuario = data.user;
    } else if (tokenHash && tipo) {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
      if (error) return voltar("link");
      usuario = data.user;
    } else {
      return voltar("link");
    }

    const codigo = usuario && (await codigoGuardado());
    if (!usuario || !codigo) return NextResponse.redirect(new URL(destino, url.origin));

    const r = await resgatarDoLink(criarPortariaSupabase(supabase, usuario.id, usuario.email ?? null), codigo, destino);
    const resposta = NextResponse.redirect(new URL(r.destino, url.origin));
    if (r.resolvido) resposta.cookies.delete(COOKIE_CONVITE);
    return resposta;
  } catch (e) {
    console.error("Falha no retorno do login:", e instanceof Error ? e.message : e);
    return voltar(code ? "google" : "link");
  }
}
