import { BancoMemoria, RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { Contexto } from "@/lib/auth/contexto";
import { criarCotasMemoria, type Limites } from "@/lib/cotas";

/**
 * Sessão falsa para os testes das rotas: troca o contextoDaRequisicao (que
 * leria os cookies e o Supabase) por contas em memória que dividem o mesmo
 * "banco", como no Supabase com RLS.
 *
 * Uso no teste:
 *   vi.mock("@/lib/auth/contexto", async (original) => ({
 *     ...(await original<typeof import("@/lib/auth/contexto")>()),
 *     contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
 *   }));
 */

export const USUARIO_A = "aaaaaaaa-0000-4000-8000-00000000000a";
export const USUARIO_B = "bbbbbbbb-0000-4000-8000-00000000000b";

export const sessaoFalsa = {
  /** Quem está logado agora (null = sem sessão). */
  userId: USUARIO_A as string | null,
  banco: new BancoMemoria(),
  cotas: criarCotasMemoria({ mensagens: 200, audios: 30 }),
};

/** Começa do zero: banco vazio, A logado, cotas zeradas (com estes limites). */
export function reiniciarSessao(limites: Limites = { mensagens: 200, audios: 30 }, agora?: () => number) {
  sessaoFalsa.userId = USUARIO_A;
  sessaoFalsa.banco = new BancoMemoria();
  sessaoFalsa.cotas = criarCotasMemoria(limites, agora);
}

/** Repositório de uma conta no banco compartilhado. */
export const repoDe = (userId: string) => new RepositorioMemoria([], { banco: sessaoFalsa.banco, userId });

export function contextoFalso(): Contexto | null {
  const { userId } = sessaoFalsa;
  if (!userId) return null;
  return { userId, repo: repoDe(userId), cotas: sessaoFalsa.cotas.paraUsuario(userId) };
}
