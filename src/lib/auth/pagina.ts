import { redirect } from "next/navigation";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { contextoDaRequisicao } from "./contexto";
import { PAGINA_ENTRAR } from "./rotas";

/**
 * Repositório da conta logada para páginas (Server Components). Sem sessão,
 * manda para /entrar (o proxy já faz isso antes; aqui é a segunda tranca).
 */
export async function repositorioDaPagina(): Promise<RepositorioLancamentos> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) redirect(PAGINA_ENTRAR);
  return ctx.repo;
}
