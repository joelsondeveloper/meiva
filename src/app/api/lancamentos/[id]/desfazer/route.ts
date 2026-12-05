import { z } from "zod";
import { anexarItens } from "@/lib/estoque/com-estoque";
import { ecoDasPecas } from "@/lib/estoque/rota";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { anularLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaDesfazer } from "@/lib/lancamentos/tipos";
import { rateLimitDesfazer, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/lancamentos/:id/desfazer  (na tela: "Anular" e o "Desfazer" do comprovante)
 * Anula o lançamento (soft delete: a linha fica, com anulado_em preenchido).
 * Idempotente: anular de novo devolve 200 com o mesmo lançamento, sem mudar nada.
 * 401 sem sessão
 * 200 { lancamento, resumo } · 400 id inválido · 404 não existe
 * 429 muitas requisições (30 / 10 min por pessoa) · 500 falha no banco
 */

export async function POST(request: Request, ctx: RouteContext<"/api/lancamentos/[id]/desfazer">) {
  const sessao = await contextoDaRequisicao();
  if (!sessao) return respostaNaoAutorizado();

  const limite = rateLimitDesfazer.verificar(sessao.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ error: "Id de lançamento inválido." }, { status: 400 });
  }

  // Repositório da conta logada: id de outra conta é "não existe" (404).
  const repo = sessao.repo;
  try {
    const lancamento = await anularLancamento(repo, id);
    if (!lancamento) return Response.json({ error: "Esta anotação não existe mais." }, { status: 404 });
    const [comItens] = await anexarItens(sessao.estoque, [lancamento]);
    const pecas = await ecoDasPecas(sessao, id, "anulou");
    const body: RespostaDesfazer = { lancamento: comItens, resumo: await montarResumoCaixa(repo), ...(pecas.length ? { pecas } : {}) };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao anular. Tente de novo." }, { status: 500 });
  }
}
