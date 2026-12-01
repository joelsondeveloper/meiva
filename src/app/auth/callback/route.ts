import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { estaConvidado } from "@/lib/auth/convite";
import { destinoSeguro, PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { criarClienteSupabase } from "@/lib/supabase/server";
import type { ErroDaUrl } from "@/app/entrar/mensagens";

/**
 * GET /auth/callback  (rota pública)
 *
 * Volta do Google (?code=, fluxo PKCE) e dos links de e-mail
 * (?token_hash=&type=). Troca o que veio por uma sessão (cookies) e manda
 * para a Conversa, ou para ?proximo= se for um caminho interno.
 *
 * Se algo falha, volta para /entrar com ?erro= de uma lista fechada (a tela
 * nunca mostra texto vindo da URL). O Supabase devolve ?error_description=
 * quando o gatilho de convidados barra o cadastro pelo Google.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const voltar = (erro: ErroDaUrl) => NextResponse.redirect(new URL(`${PAGINA_ENTRAR}?erro=${erro}`, url.origin));

  const descricao = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (descricao) {
    // O gatilho do banco barrou (e-mail fora da lista): o Supabase diz "Database error saving new user".
    return voltar(/database error|saving new user|nao_convidado/i.test(descricao) ? "nao-liberado" : "google");
  }

  const supabase = await criarClienteSupabase();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const tipo = url.searchParams.get("type") as EmailOtpType | null;

  let email: string | undefined;
  try {
    if (code) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) return voltar("google");
      email = data.user?.email;
    } else if (tokenHash && tipo) {
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
      if (error) return voltar("link");
      email = data.user?.email;
    } else {
      return voltar("link");
    }

    // Segunda tranca: se o gatilho do banco não estiver ativo, quem não está
    // na lista ainda assim não fica logado.
    if (!email || !(await estaConvidado(getSupabaseAdminClient(), email))) {
      await supabase.auth.signOut();
      return voltar("nao-liberado");
    }
  } catch (e) {
    console.error("Falha no retorno do login:", e instanceof Error ? e.message : e);
    return voltar(code ? "google" : "link");
  }

  return NextResponse.redirect(new URL(destinoSeguro(url.searchParams.get("proximo")), url.origin));
}
