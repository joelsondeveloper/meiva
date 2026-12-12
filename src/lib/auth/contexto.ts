import { cookies } from "next/headers";
import { connection } from "next/server";
import { criarContaMemoria } from "@/lib/conta/memoria";
import { criarContaSupabase } from "@/lib/conta/supabase";
import type { Conta } from "@/lib/conta/tipos";
import { type Cotas, cotasSupabase, criarCotasMemoria } from "@/lib/cotas";
import { cenarioDemoAtivo, USUARIO_DEMO } from "@/lib/dados/modo-demo";
import { estoqueDemo, habilidadesDemo, repositorioDemo } from "@/lib/dados/repositorio";
import { comEstoque } from "@/lib/estoque/com-estoque";
import { criarRepositorioEstoqueSupabase } from "@/lib/estoque/repositorio-supabase";
import type { RepositorioEstoque } from "@/lib/estoque/tipos";
import { criarRepositorioHabilidadesSupabase } from "@/lib/habilidades/repositorio-supabase";
import { criarServicoHabilidades, type ServicoHabilidades } from "@/lib/habilidades/servico";
import { BancoMensagensMemoria, RepositorioMensagensMemoria } from "@/lib/mensagens/memoria";
import { criarRepositorioMensagensSupabase } from "@/lib/mensagens/supabase";
import type { RepositorioMensagens } from "@/lib/mensagens/tipos";
import { criarRepositorioSupabase } from "@/lib/lancamentos/repository";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { criarClienteSupabase, idDoUsuario } from "@/lib/supabase/server";
import { conferirAcesso, ErroDeAcesso } from "./acesso";

/**
 * Quem está fazendo a requisição e o que essa pessoa pode acessar.
 *
 * Tudo que é da pessoa sai daqui: o repositório já vem preso ao user_id dela
 * (e usa o cliente com o login dela, então o RLS do banco também vale), e as
 * cotas diárias já vêm contadas por ela. Rotas e páginas nunca montam
 * repositório por conta própria.
 *
 * null = não pode usar o app: sem sessão, sem convite ou sem aceitar os termos.
 * A rota responde 401 e a página manda para /entrar (de lá o proxy leva cada
 * pessoa para o que falta). O proxy já barra antes, com a resposta certa para
 * cada caso; isto é a segunda tranca, para nenhuma rota ficar aberta se o proxy
 * um dia mudar. Se o banco não responder, lança ErroDeAcesso: ninguém passa.
 */
export type Contexto = {
  userId: string;
  repo: RepositorioLancamentos;
  cotas: Cotas;
  /** Habilidades, boas-vindas e sugestões da pessoa (mesmo cliente, mesmo RLS). */
  habilidades: ServicoHabilidades;
  /** Produtos e estoque (mesmo cliente, mesmo RLS). `repo` já acerta as peças ao anular, restaurar e corrigir. */
  estoque: RepositorioEstoque;
  /** Todos os dados da pessoa de uma vez: contar, exportar, zerar e apagar. */
  conta: Conta;
  /** Mensagens do chat já processadas (reenviar a mesma não grava de novo). */
  mensagens: RepositorioMensagens;
};

let cotasDemo: ReturnType<typeof criarCotasMemoria> | undefined;
const mensagensDemo = new BancoMensagensMemoria();

export async function contextoDaRequisicao(): Promise<Contexto | null> {
  // Lê cookies: nunca pode virar conteúdo estático nem cache compartilhado.
  await connection();

  // Só em `next dev` com MEIVA_DADOS_DEMO (nunca em produção nem preview).
  const cenario = cenarioDemoAtivo();
  if (cenario) {
    cotasDemo ??= criarCotasMemoria();
    const estoque = await estoqueDemo(cenario);
    const repo = repositorioDemo(cenario);
    const habilidades = habilidadesDemo(cenario);
    const cotas = cotasDemo;
    return {
      userId: USUARIO_DEMO,
      repo: comEstoque(repo, estoque),
      estoque,
      cotas: cotas.paraUsuario(USUARIO_DEMO),
      habilidades: criarServicoHabilidades(habilidades),
      conta: criarContaMemoria({ lancamentos: repo, habilidades, apagarCotas: () => cotas.limparDe(USUARIO_DEMO) }),
      mensagens: new RepositorioMensagensMemoria(USUARIO_DEMO, mensagensDemo),
    };
  }

  if (!supabaseConfigurado()) return null;
  const supabase = await criarClienteSupabase();
  const userId = await idDoUsuario(supabase);
  if (!userId) return null;

  const acesso = await conferirAcesso(supabase, userId);
  if (acesso === "indisponivel") throw new ErroDeAcesso();
  if (acesso !== "liberado") return null;

  const estoque = criarRepositorioEstoqueSupabase(supabase, userId);
  const admin = getSupabaseAdminClient();
  return {
    userId,
    repo: comEstoque(criarRepositorioSupabase(supabase, userId), estoque),
    estoque,
    cotas: cotasSupabase(admin, userId),
    conta: criarContaSupabase({ supabase, admin, userId, apagarCookiesDaSessao }),
    habilidades: criarServicoHabilidades(criarRepositorioHabilidadesSupabase(supabase, userId)),
    mensagens: criarRepositorioMensagensSupabase(supabase, userId),
  };
}

/** Tira os cookies de sessão do Supabase (sb-…-auth-token e seus pedaços). */
async function apagarCookiesDaSessao(): Promise<void> {
  const loja = await cookies();
  for (const { name } of loja.getAll()) if (/^sb-.+-auth-token/.test(name)) loja.delete(name);
}

/** 401 em JSON, igual ao do proxy. */
export function respostaNaoAutorizado(): Response {
  return Response.json({ error: "Entre na sua conta para continuar." }, { status: 401 });
}
