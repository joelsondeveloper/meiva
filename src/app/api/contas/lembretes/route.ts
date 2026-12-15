import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { tiposLigados } from "@/lib/contas/rota";

/**
 * POST /api/contas/lembretes  (a Conversa abriu)
 * Cria os lembretes de hoje (vence hoje, venceu e não foi paga, vence amanhã)
 * que ainda não apareceram hoje, e devolve os abertos. Sem push: só no app.
 * 200 { lembretes: [{ id, dados }] } · 401
 */
export async function POST(): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();
  try {
    const tipos = await tiposLigados(ctx);
    const lembretes = await ctx.contas.prepararLembretes(tipos);
    return Response.json({ lembretes: lembretes.map((l) => ({ id: l.id, dados: l.dados })) });
  } catch (e) {
    // Lembrete nunca derruba a Conversa.
    console.error("[contas] lembretes", e);
    return Response.json({ lembretes: [] });
  }
}

