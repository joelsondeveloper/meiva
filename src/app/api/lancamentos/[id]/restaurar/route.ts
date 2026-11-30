import { z } from "zod";
import { repositorioDasPaginas } from "@/lib/dados/repositorio";
import { restaurarLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaRestaurar } from "@/lib/lancamentos/tipos";
import { ipDaRequisicao, rateLimitRestaurar, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/lancamentos/:id/restaurar  (na tela: "Restaurar" e o "Desfazer" do aviso)
 * Tira a marca de anulado: o lançamento volta a contar como antes.
 * Idempotente: restaurar o que já está ativo devolve 200 sem mudar nada.
 * 200 { lancamento, resumo } · 400 id inválido · 404 não existe
 * 429 muitas requisições (30 / 10 min por IP) · 500 falha no banco
 */

export async function POST(request: Request, ctx: RouteContext<"/api/lancamentos/[id]/restaurar">) {
  const limite = rateLimitRestaurar.verificar(ipDaRequisicao(request));
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ error: "Id de lançamento inválido." }, { status: 400 });
  }

  const repo = repositorioDasPaginas();
  try {
    const lancamento = await restaurarLancamento(repo, id);
    if (!lancamento) return Response.json({ error: "Esta anotação não existe mais." }, { status: 404 });
    const body: RespostaRestaurar = { lancamento, resumo: await montarResumoCaixa(repo) };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao restaurar. Tente de novo." }, { status: 500 });
  }
}
