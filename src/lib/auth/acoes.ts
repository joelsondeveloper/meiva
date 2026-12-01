"use server";

import { redirect } from "next/navigation";
import { criarClienteSupabase } from "@/lib/supabase/server";
import { PAGINA_ENTRAR } from "./rotas";

/**
 * "Sair": encerra a sessão (apaga os cookies) e volta para /entrar.
 * scope "local": sai só deste aparelho; o celular da loja continua logado.
 * O que fica no aparelho (conversa da aba, chave Pix) o botão limpa antes.
 */
export async function sair(): Promise<void> {
  try {
    const supabase = await criarClienteSupabase();
    await supabase.auth.signOut({ scope: "local" });
  } catch (e) {
    console.error("Falha ao sair:", e instanceof Error ? e.message : e);
  }
  redirect(PAGINA_ENTRAR);
}
