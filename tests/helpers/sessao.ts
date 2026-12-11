import { BancoMemoria, RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { Contexto } from "@/lib/auth/contexto";
import { criarContaMemoria } from "@/lib/conta/memoria";
import { criarCotasMemoria, type Limites } from "@/lib/cotas";
import { comEstoque } from "@/lib/estoque/com-estoque";
import { BancoEstoqueMemoria, RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { BancoHabilidadesMemoria, RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";
import { BancoMensagensMemoria, RepositorioMensagensMemoria } from "@/lib/mensagens/memoria";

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
  habilidades: new BancoHabilidadesMemoria(),
  estoque: new BancoEstoqueMemoria(),
  mensagens: new BancoMensagensMemoria(),
  /** Relógio em ms das mensagens processadas (testes de 90 s). */
  relogioMensagens: () => Date.now(),
  /** Relógio das habilidades (testes de 30/60 dias e virada do dia). */
  agora: () => new Date(),
};

/** Começa do zero: banco vazio, A logado, cotas zeradas (com estes limites). */
export function reiniciarSessao(limites: Limites = { mensagens: 200, audios: 30 }, agora?: () => number) {
  sessaoFalsa.userId = USUARIO_A;
  sessaoFalsa.banco = new BancoMemoria();
  sessaoFalsa.cotas = criarCotasMemoria(limites, agora);
  sessaoFalsa.habilidades = new BancoHabilidadesMemoria();
  sessaoFalsa.estoque = new BancoEstoqueMemoria();
  sessaoFalsa.mensagens = new BancoMensagensMemoria();
  sessaoFalsa.relogioMensagens = () => Date.now();
  sessaoFalsa.agora = () => new Date();
}

/** Habilidades de uma conta no banco compartilhado. */
export const habilidadesDe = (userId: string) => new RepositorioHabilidadesMemoria(userId, sessaoFalsa.habilidades);

/** Estoque de uma conta no banco compartilhado. */
export const estoqueDe = (userId: string) => new RepositorioEstoqueMemoria(repoDe(userId), sessaoFalsa.estoque);

/** Repositório de uma conta no banco compartilhado. */
export const repoDe = (userId: string) => new RepositorioMemoria([], { banco: sessaoFalsa.banco, userId });

export function contextoFalso(): Contexto | null {
  const { userId } = sessaoFalsa;
  if (!userId) return null;
  const cotas = sessaoFalsa.cotas;
  return {
    userId,
    // O userId continua à vista no embrulho, para os testes conferirem de quem é o repositório.
    repo: Object.assign(comEstoque(repoDe(userId), estoqueDe(userId)), { userId }),
    estoque: estoqueDe(userId),
    cotas: cotas.paraUsuario(userId),
    conta: criarContaMemoria({
      lancamentos: repoDe(userId),
      habilidades: habilidadesDe(userId),
      apagarCotas: () => cotas.limparDe(userId),
      encerrar: () => {
        sessaoFalsa.userId = null;
      },
    }),
    habilidades: criarServicoHabilidades(habilidadesDe(userId), { agora: () => sessaoFalsa.agora() }),
    mensagens: new RepositorioMensagensMemoria(userId, sessaoFalsa.mensagens, () => sessaoFalsa.relogioMensagens()),
  };
}
