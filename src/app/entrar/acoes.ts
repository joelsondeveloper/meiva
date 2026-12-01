"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { criarClienteSupabase } from "@/lib/supabase/server";
import { MENSAGENS, type ResultadoEntrar } from "./mensagens";

/**
 * Ação "Continuar com Google" da tela /entrar (server action: o POST vai para
 * /entrar, que é rota pública no proxy). O código por e-mail fica nas rotas
 * /auth/codigo (lib/auth/codigo.ts), atrás de MEIVA_LOGIN_EMAIL.
 */

/** Endereço do app nesta requisição (produção, preview da Vercel ou localhost). */
async function origemDoApp(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const protocolo = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocolo}://${host}`;
}

/**
 * "Continuar com Google": pede ao Supabase o endereço do Google e manda a
 * pessoa para lá. O Supabase só aceita voltar para endereços da lista de
 * redirecionamento do painel (docs/auth/configuracao.md), então um host
 * forjado não leva a sessão para fora.
 */
export async function entrarComGoogle(): Promise<ResultadoEntrar> {
  let url: string | undefined;
  try {
    const supabase = await criarClienteSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${await origemDoApp()}/auth/callback`, queryParams: { prompt: "select_account" } },
    });
    if (error) throw error;
    url = data.url ?? undefined;
  } catch (e) {
    console.error("Falha ao abrir o Google:", e instanceof Error ? e.message : e);
  }
  if (!url) return { ok: false, motivo: "falha", mensagem: MENSAGENS.falhaGoogle };
  redirect(url);
}
