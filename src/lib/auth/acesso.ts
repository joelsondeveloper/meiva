import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { aceitouTudo, type Aceite } from "@/lib/legal/versoes";

/**
 * Quem tem sessão pode USAR o app? (convite + aceite dos termos)
 *
 * A resposta vem do banco (public.meu_acesso, migração 0012), com o login da
 * própria pessoa. É conferida em três lugares: no proxy, em contexto.ts (toda
 * rota e página) e, para o convite, no RLS de cada tabela.
 */
export type Acesso =
  | "liberado"
  | "sem-convite"
  | "sem-aceite"
  /** O banco não respondeu: ninguém passa, mas também não dá para dizer o que falta. */
  | "indisponivel";

const MeuAcesso = z.object({
  liberado: z.boolean(),
  aceites: z.array(z.object({ documento: z.string(), versao: z.string() })),
});

export type SituacaoAcesso = { acesso: Acesso; aceites: Aceite[] };

/** Só o "liberado" fica guardado, e por pouco tempo: quem acaba de ser liberado entra na hora. */
const VALIDADE_MS = 60 * 1000;
const MAX_GUARDADOS = 10_000;
const liberadosAte = new Map<string, number>();

/** Lê a situação direto do banco. */
export async function lerAcesso(supabase: SupabaseClient): Promise<SituacaoAcesso> {
  try {
    const { data, error } = await supabase.rpc("meu_acesso");
    if (error) throw new Error(error.message);
    const { liberado, aceites } = MeuAcesso.parse(data);
    if (!liberado) return { acesso: "sem-convite", aceites };
    return { acesso: aceitouTudo(aceites) ? "liberado" : "sem-aceite", aceites };
  } catch (e) {
    console.error("Falha ao conferir o acesso:", e instanceof Error ? e.message : e);
    return { acesso: "indisponivel", aceites: [] };
  }
}

/**
 * O mesmo, guardando o "liberado" por 1 minuto na memória deste servidor: cada
 * navegação passa por aqui mais de uma vez. Tirar alguém de convidados leva até
 * 1 minuto para valer no app (no banco, vale na hora). Versão nova dos termos
 * chega com um deploy, que começa com a memória vazia.
 */
export async function conferirAcesso(supabase: SupabaseClient, userId: string, agora = Date.now()): Promise<Acesso> {
  if ((liberadosAte.get(userId) ?? 0) > agora) return "liberado";
  liberadosAte.delete(userId);
  const { acesso } = await lerAcesso(supabase);
  if (acesso === "liberado") {
    if (liberadosAte.size >= MAX_GUARDADOS) liberadosAte.clear();
    liberadosAte.set(userId, agora + VALIDADE_MS);
  }
  return acesso;
}

/**
 * Sem usar o "liberado" guardado. É o que decide para qual tela a pessoa vai:
 * se a memória do proxy dissesse "liberado" e a página não, as duas ficariam se
 * mandando uma para a outra.
 */
export function conferirAcessoDeNovo(supabase: SupabaseClient, userId: string): Promise<Acesso> {
  liberadosAte.delete(userId);
  return conferirAcesso(supabase, userId);
}

/** Só para os testes. */
export const esquecerAcessos = () => liberadosAte.clear();

/** Lançado quando não dá para conferir o acesso: a rota falha fechada e a página mostra "não abriu". */
export class ErroDeAcesso extends Error {
  constructor() {
    super("Não deu para conferir o acesso.");
    this.name = "ErroDeAcesso";
  }
}
