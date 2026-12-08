import { z } from "zod";
import { rotaDeEstoque } from "@/lib/estoque/rota";

/** PATCH /api/pecas/:id  { estoque_minimo?, preco_centavos? } — mínimo e preço próprio de um tamanho ou cor. */
const Corpo = z
  .object({
    estoque_minimo: z.number().int().min(0).max(10_000).nullable().optional(),
    preco_centavos: z.number().int().positive().max(100_000_000).nullable().optional(),
  })
  .refine((c) => Object.keys(c).length > 0);

export async function PATCH(request: Request, rota: RouteContext<"/api/pecas/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeEstoque(request, { corpo: Corpo, id }, async (ctx, campos) => {
    const peca = await ctx.estoque.atualizarPeca(id, campos);
    return peca && { peca };
  });
}
