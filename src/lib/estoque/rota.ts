import { z } from "zod";
import { contextoDaRequisicao, respostaNaoAutorizado, type Contexto } from "@/lib/auth/contexto";
import { rateLimitProdutos, respostaLimiteExcedido } from "@/lib/rate-limit";
import { rotuloPeca } from "./normalizacao";
import { ErroNomeRepetido, semEstoqueNoBanco } from "./tipos";

/**
 * Molde das rotas de produtos e estoque (botões da tela Produtos e das
 * perguntas no chat): exige sessão, a função ligada, aplica o limite curto e
 * valida o corpo. Tudo pelo repositório da conta logada (id de outra conta é
 * "não existe").
 *
 * 401 sem sessão · 400 corpo ou id inválido · 403 função desligada
 * 404 não existe · 409 nome repetido · 429 · 503 estoque indisponível · 500
 */
export const erroJson = (mensagem: string, status: number) => Response.json({ error: mensagem }, { status });

export async function rotaDeEstoque<T>(
  request: Request,
  opcoes: { corpo: z.ZodType<T>; contando?: boolean; id?: string },
  agir: (ctx: Contexto, corpo: T) => Promise<Response | object | null>,
): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const limite = rateLimitProdutos.verificar(ctx.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos, "ações");

  if (opcoes.id !== undefined && !z.uuid().safeParse(opcoes.id).success) return erroJson("Id inválido.", 400);
  const corpo = opcoes.corpo.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return erroJson("Confira os campos e tente de novo.", 400);

  try {
    if (!(await ctx.habilidades.ligada("produtos"))) return erroJson("Ligue Produtos e preços no menu Mais.", 403);
    if (opcoes.contando && !(await ctx.habilidades.ligada("estoque"))) return erroJson("Ligue o Estoque no menu Mais.", 403);
    const r = await agir(ctx, corpo.data);
    if (r instanceof Response) return r;
    return r ? Response.json(r) : erroJson("Não achei. Atualize a tela.", 404);
  } catch (e) {
    if (e instanceof ErroNomeRepetido) return erroJson(e.message, 409);
    console.error(e);
    return semEstoqueNoBanco(e)
      ? erroJson("Os produtos ainda não estão disponíveis. Tente mais tarde.", 503)
      : erroJson("Não deu certo agora. Tente de novo.", 500);
  }
}

/**
 * Depois de anular ou restaurar pela tela: o que aconteceu com as peças
 * ("Devolvi 2 Blusa M, ficam 10"). Vazio sem o Estoque ligado. Nunca derruba a
 * ação, que já foi feita.
 */
export async function ecoDasPecas(ctx: Contexto, lancamentoId: string, feito: "anulou" | "restaurou"): Promise<string[]> {
  try {
    if (!(await ctx.habilidades.ligada("estoque"))) return [];
    const itens = (await ctx.estoque.itensDe([lancamentoId])).filter((i) => i.contada);
    if (!itens.length) return [];
    const pecas = (await ctx.estoque.listar()).flatMap((p) => p.pecas);
    return itens.map((i) => {
      const n = pecas.find((p) => p.id === i.peca_id)?.contagem ?? 0;
      const verbo = feito === "anulou" ? "Devolvi" : "Tirei";
      return `${verbo} ${i.quantidade} ${rotuloPeca(i.produto_nome, i.tamanho, i.cor)}, ${n === 1 ? "fica 1" : `ficam ${n}`}`;
    });
  } catch (e) {
    console.error("[estoque] sem eco das peças", e);
    return [];
  }
}
