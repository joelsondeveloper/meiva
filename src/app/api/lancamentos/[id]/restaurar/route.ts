import { z } from "zod";
import { anexarItens } from "@/lib/estoque/com-estoque";
import { ecoDasPecas } from "@/lib/estoque/rota";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { restaurarLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaRestaurar } from "@/lib/lancamentos/tipos";
import { rateLimitRestaurar, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/lancamentos/:id/restaurar  (na tela: "Restaurar" e o "Desfazer" do aviso)
 * Tira a marca de anulado: o lançamento volta a contar como antes.
 * Idempotente: restaurar o que já está ativo devolve 200 sem mudar nada.
 * 401 sem sessão
 * 200 { lancamento, resumo } · 400 id inválido · 404 não existe
 * 429 muitas requisições (30 / 10 min por pessoa) · 500 falha no banco
 */

export async function POST(request: Request, ctx: RouteContext<"/api/lancamentos/[id]/restaurar">) {
  const sessao = await contextoDaRequisicao();
  if (!sessao) return respostaNaoAutorizado();

  const limite = rateLimitRestaurar.verificar(sessao.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ error: "Id de lançamento inválido." }, { status: 400 });
  }

  // Repositório da conta logada: id de outra conta é "não existe" (404).
  const repo = sessao.repo;
  try {
    const lancamento = await restaurarLancamento(repo, id);
    if (!lancamento) return Response.json({ error: "Esta anotação não existe mais." }, { status: 404 });
    const [comItens] = await anexarItens(sessao.estoque, [lancamento]);
    const pecas = await ecoDasPecas(sessao, id, "restaurou");
    const body: RespostaRestaurar = { lancamento: comItens, resumo: await montarResumoCaixa(repo), ...(pecas.length ? { pecas } : {}) };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao restaurar. Tente de novo." }, { status: 500 });
  }
}
