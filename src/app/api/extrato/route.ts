import {
  contextoDaRequisicao,
  respostaNaoAutorizado,
} from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { montarExtrato } from "@/lib/extrato/extrato";
import { ehData, lerFiltros } from "@/lib/extrato/filtros";

/**
 * GET /api/extrato?<filtros>&antes=AAAA-MM-DD
 * "Carregar mais" do Extrato completo: a próxima página de dias inteiros,
 * anteriores a `antes`, com os mesmos filtros da URL da tela.
 * 200 { dias, totais, proximo } · 401 sem sessão · 500 falha no banco
 * Filtro inválido volta ao padrão (não dá erro). Só a conta logada.
 */
export async function GET(request: Request): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const params = new URL(request.url).searchParams;
  const filtros = lerFiltros(params, hojeBR());
  const antes = params.get("antes");

  try {
    return Response.json(
      await montarExtrato(ctx.repo, filtros, ehData(antes) ? antes : null, ctx.estoque),
    );
  } catch (e) {
    console.error(e);
    return Response.json(
      { error: "Falha ao carregar o extrato." },
      { status: 500 },
    );
  }
}
