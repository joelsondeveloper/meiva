import { z } from "zod";
import { funcoesDeProdutos, retornoDaVenda } from "@/lib/agente/ferramentas-estoque";
import { hojeBR } from "@/lib/datas";
import { erroJson, rotaDeEstoque } from "@/lib/estoque/rota";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho } from "@/lib/estoque/normalizacao";
import { refDoItem } from "@/lib/estoque/venda";

/**
 * POST /api/estoque/vincular  (botões de "é o mesmo produto?")
 * { lancamentoId, produtoId | null (null = é outro produto), nome, tamanho, cor, quantidade, precoUnit }
 * Liga o item à venda já anotada. 200 { ecos, perguntas } · 409 já ligado ou venda desfeita
 */
const Corpo = z.object({
  lancamentoId: z.uuid(),
  produtoId: z.uuid().nullable(),
  nome: z.string().trim().min(1).max(60),
  tamanho: z.string().max(20).nullable(),
  cor: z.string().max(30).nullable(),
  quantidade: z.number().int().positive().max(10_000),
  precoUnit: z.number().int().min(0).max(100_000_000),
});

export async function POST(request: Request): Promise<Response> {
  return rotaDeEstoque(request, { corpo: Corpo }, async (ctx, c) => {
    const f = await funcoesDeProdutos({ repo: ctx.repo, hoje: hojeBR(), estoque: ctx.estoque, habilidades: { servico: ctx.habilidades, resposta: { sugeriu: false } } });
    const venda = await ctx.repo.buscarPorId(c.lancamentoId);
    if (!f || !venda) return null;
    const produto = c.produtoId ? f.produtos.find((p) => p.id === c.produtoId) : null;
    if (c.produtoId && !produto) return null;
    const tamanho = normalizarTamanho(c.tamanho);
    const cor = normalizarCor(c.cor);

    // Dois toques no botão não ligam duas vezes.
    const alvo = produto ? produto.id : f.produtos.find((p) => !p.arquivado_em && p.nome_normalizado === normalizarProduto(c.nome))?.id;
    const itens = await ctx.estoque.itensDe([venda.id]);
    if (itens.some((i) => i.produto_id === alvo && i.tamanho === tamanho && i.cor === cor)) {
      return erroJson("Isso já foi anotado.", 409);
    }

    const r = await ctx.estoque.vincularItens(venda.id, [
      {
        ...refDoItem(nomeDeProduto(c.nome), produto ?? null, tamanho, cor, c.precoUnit || null),
        quantidade: c.quantidade,
        preco_unit_centavos: c.precoUnit,
      },
    ]);
    if (!r) return erroJson("Essa venda foi desfeita.", 409);
    return retornoDaVenda(r.efeitos, [], f).estoque;
  });
}
