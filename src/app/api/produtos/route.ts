import { z } from "zod";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho } from "@/lib/estoque/normalizacao";
import { rotaDeEstoque } from "@/lib/estoque/rota";
import { ErroNomeRepetido } from "@/lib/estoque/tipos";

/**
 * POST /api/produtos  { nome, preco_centavos?, tamanho?, cor? }
 * "Adicionar produto" na mão (nada obriga: o produto também nasce da venda).
 * 200 { produto_id } · 409 já existe produto ativo com esse nome
 */
const Corpo = z.object({
  nome: z.string().trim().min(1).max(60),
  preco_centavos: z.number().int().positive().max(100_000_000).nullable().optional(),
  tamanho: z.string().trim().max(20).nullable().optional(),
  cor: z.string().trim().max(30).nullable().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return rotaDeEstoque(request, { corpo: Corpo }, async (ctx, c) => {
    const chave = normalizarProduto(c.nome);
    if ((await ctx.estoque.listar()).some((p) => !p.arquivado_em && p.nome_normalizado === chave)) throw new ErroNomeRepetido();
    const e = await ctx.estoque.criarPeca({
      nome: nomeDeProduto(c.nome),
      nome_normalizado: chave,
      tamanho: normalizarTamanho(c.tamanho),
      cor: normalizarCor(c.cor),
      preco_produto_novo: c.preco_centavos ?? null,
    });
    return { produto_id: e.produto_id };
  });
}
