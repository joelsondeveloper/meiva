import { connection } from "next/server";
import { type Cotas, cotasSupabase, criarCotasMemoria } from "@/lib/cotas";
import { cenarioDemoAtivo, USUARIO_DEMO } from "@/lib/dados/modo-demo";
import { estoqueDemo, habilidadesDemo, repositorioDemo } from "@/lib/dados/repositorio";
import { comEstoque } from "@/lib/estoque/com-estoque";
import { criarRepositorioEstoqueSupabase } from "@/lib/estoque/repositorio-supabase";
import type { RepositorioEstoque } from "@/lib/estoque/tipos";
import { criarRepositorioHabilidadesSupabase } from "@/lib/habilidades/repositorio-supabase";
import { criarServicoHabilidades, type ServicoHabilidades } from "@/lib/habilidades/servico";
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
  /** Habilidades, boas-vindas e sugestões da pessoa (mesmo cliente, mesmo RLS). */
  habilidades: ServicoHabilidades;
  /** Produtos e estoque (mesmo cliente, mesmo RLS). `repo` já acerta as peças ao anular, restaurar e corrigir. */
  estoque: RepositorioEstoque;
};

let cotasDemo: ReturnType<typeof criarCotasMemoria> | undefined;

export async function contextoDaRequisicao(): Promise<Contexto | null> {
  // Lê cookies: nunca pode virar conteúdo estático nem cache compartilhado.
  await connection();

  // Só em `next dev` com MEIVA_DADOS_DEMO (nunca em produção nem preview).
  const cenario = cenarioDemoAtivo();
  if (cenario) {
    cotasDemo ??= criarCotasMemoria();
    const estoque = await estoqueDemo(cenario);
    return {
      userId: USUARIO_DEMO,
      repo: comEstoque(repositorioDemo(cenario), estoque),
      estoque,
      cotas: cotasDemo.paraUsuario(USUARIO_DEMO),
      habilidades: criarServicoHabilidades(habilidadesDemo(cenario)),
    };
  }

  if (!supabaseConfigurado()) return null;
  const supabase = await criarClienteSupabase();
  const userId = await idDoUsuario(supabase);
  if (!userId) return null;

  const estoque = criarRepositorioEstoqueSupabase(supabase, userId);
  return {
    userId,
    repo: comEstoque(criarRepositorioSupabase(supabase, userId), estoque),
    estoque,
    cotas: cotasSupabase(getSupabaseAdminClient(), userId),
    habilidades: criarServicoHabilidades(criarRepositorioHabilidadesSupabase(supabase, userId)),
  };
}

/** 401 em JSON, igual ao do proxy. */
export function respostaNaoAutorizado(): Response {
  return Response.json({ error: "Entre na sua conta para continuar." }, { status: 401 });
}
