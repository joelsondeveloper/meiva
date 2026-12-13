import { redirect } from "next/navigation";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { contextoDaRequisicao, type Contexto } from "./contexto";
import { PAGINA_ENTRAR } from "./rotas";

/**
 * Repositório da conta logada para páginas (Server Components). Sem sessão,
 * convite ou aceite, manda para /entrar (o proxy já faz isso antes; aqui é a
 * segunda tranca).
 */
export async function repositorioDaPagina(): Promise<RepositorioLancamentos> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) redirect(PAGINA_ENTRAR);
  return ctx.repo;
}

/** Contexto completo da conta logada para páginas (lançamentos e habilidades). */
export async function contextoDaPagina(): Promise<Contexto> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) redirect(PAGINA_ENTRAR);
  return ctx;
}
