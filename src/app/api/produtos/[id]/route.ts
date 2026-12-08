import { z } from "zod";
import { nomeDeProduto, normalizarProduto } from "@/lib/estoque/normalizacao";
import { rotaDeEstoque } from "@/lib/estoque/rota";

/**
 * PATCH /api/produtos/:id  { nome?, preco_centavos?, custo_centavos?, arquivado? }
 * Editar na tela do produto, "Atualizar" preço no chat e arquivar / trazer de
 * volta. Arquivar só esconde: nada é apagado.
 */
const Valor = z.number().int().positive().max(100_000_000).nullable();
const Corpo = z
  .object({
    nome: z.string().trim().min(1).max(60).optional(),
    preco_centavos: Valor.optional(),
    custo_centavos: Valor.optional(),
    arquivado: z.boolean().optional(),
  })
  .refine((c) => Object.keys(c).length > 0);

export async function PATCH(request: Request, rota: RouteContext<"/api/produtos/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeEstoque(request, { corpo: Corpo, id }, async (ctx, { nome, arquivado, ...valores }) => {
    const produto = await ctx.estoque.atualizarProduto(id, {
      ...valores,
      ...(nome ? { nome: nomeDeProduto(nome), nome_normalizado: normalizarProduto(nome) } : {}),
      ...(arquivado === undefined ? {} : { arquivado_em: arquivado ? new Date().toISOString() : null }),
    });
    return produto && { produto };
  });
}
