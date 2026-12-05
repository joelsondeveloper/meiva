import { z } from "zod";
import { normalizarCor, normalizarTamanho } from "@/lib/estoque/normalizacao";
import { erroJson, rotaDeEstoque } from "@/lib/estoque/rota";

/** POST /api/produtos/:id/pecas  { tamanho?, cor? } — novo tamanho ou cor de um produto. */
const Corpo = z.object({
  tamanho: z.string().trim().max(20).nullable().optional(),
  cor: z.string().trim().max(30).nullable().optional(),
});

export async function POST(request: Request, rota: RouteContext<"/api/produtos/[id]/pecas">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeEstoque(request, { corpo: Corpo, id }, async (ctx, c) => {
    const tamanho = normalizarTamanho(c.tamanho);
    const cor = normalizarCor(c.cor);
    if (!tamanho && !cor) return erroJson("Escreva o tamanho ou a cor.", 400);
    if (!(await ctx.estoque.listar()).some((p) => p.id === id)) return null;
    const e = await ctx.estoque.criarPeca({ produto_id: id, tamanho, cor });
    return e.peca_criada ? { peca_id: e.peca_id } : erroJson("Esse tamanho ou cor já existe.", 409);
  });
}
