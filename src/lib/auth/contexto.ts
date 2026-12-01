import { connection } from "next/server";
import { type Cotas, cotasSupabase, criarCotasMemoria } from "@/lib/cotas";
import { cenarioDemoAtivo, USUARIO_DEMO } from "@/lib/dados/modo-demo";
import { repositorioDemo } from "@/lib/dados/repositorio";
import { criarRepositorioSupabase } from "@/lib/lancamentos/repository";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { criarClienteSupabase, idDoUsuario } from "@/lib/supabase/server";

/**
 * Quem está fazendo a requisição e o que essa pessoa pode acessar.
 *
 * Tudo que é da pessoa sai daqui: o repositório já vem preso ao user_id dela
 * (e usa o cliente com o login dela, então o RLS do banco também vale), e as
 * cotas diárias já vêm contadas por ela. Rotas e páginas nunca montam
 * repositório por conta própria.
 *
 * null = sem sessão válida: a rota responde 401 e a página manda para /entrar.
 * O proxy já barra antes; isto é a segunda tranca, para nenhuma rota ficar
 * aberta se o proxy um dia mudar.
 */
export type Contexto = {
  userId: string;
  repo: RepositorioLancamentos;
  cotas: Cotas;
};

let cotasDemo: ReturnType<typeof criarCotasMemoria> | undefined;

export async function contextoDaRequisicao(): Promise<Contexto | null> {
  // Lê cookies: nunca pode virar conteúdo estático nem cache compartilhado.
  await connection();

  // Só em `next dev` com MEIVA_DADOS_DEMO (nunca em produção nem preview).
  const cenario = cenarioDemoAtivo();
  if (cenario) {
    cotasDemo ??= criarCotasMemoria();
    return { userId: USUARIO_DEMO, repo: repositorioDemo(cenario), cotas: cotasDemo.paraUsuario(USUARIO_DEMO) };
  }

  if (!supabaseConfigurado()) return null;
  const supabase = await criarClienteSupabase();
  const userId = await idDoUsuario(supabase);
  if (!userId) return null;

  return {
    userId,
    repo: criarRepositorioSupabase(supabase, userId),
    cotas: cotasSupabase(getSupabaseAdminClient(), userId),
  };
}

/** 401 em JSON, igual ao do proxy. */
export function respostaNaoAutorizado(): Response {
  return Response.json({ error: "Entre na sua conta para continuar." }, { status: 401 });
}
