import { z } from "zod";
import { ecoDoInformado } from "@/lib/estoque/textos";
import { erroJson, rotaDeEstoque } from "@/lib/estoque/rota";

/**
 * POST /api/pecas/:id/contagem  { contagem }  ("Contei agora" e [Informar] no chat)
 *                              | { delta: 1 | -1 }  (botões [+] e [−])
 * Sempre vira movimento no histórico. 200 { contagem, eco? } · 409 não dá para tirar
 */
const Corpo = z.union([
  z.strictObject({ contagem: z.number().int().min(0).max(100_000) }),
  z.strictObject({ delta: z.union([z.literal(1), z.literal(-1)]) }),
]);

export async function POST(request: Request, rota: RouteContext<"/api/pecas/[id]/contagem">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeEstoque(request, { corpo: Corpo, id, contando: true }, async (ctx, c) => {
    if (!(await ctx.estoque.listar()).some((p) => p.pecas.some((x) => x.id === id))) return null;
    if ("delta" in c) {
      const e = await ctx.estoque.ajustar(id, c.delta);
      return e ? { contagem: e.contagem } : erroJson("Não dá para tirar mais. Use “Contei agora”.", 409);
    }
    const e = await ctx.estoque.contar({ peca_id: id }, c.contagem);
    return { contagem: e.contagem, eco: ecoDoInformado(e).texto };
  });
}
