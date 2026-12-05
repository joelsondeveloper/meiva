import {
  contextoDaRequisicao,
  respostaNaoAutorizado,
} from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { gerarCsv, listarFiltrados, nomeDoCsv } from "@/lib/extrato/extrato";
import { lerFiltros } from "@/lib/extrato/filtros";

/**
 * GET /api/extrato/csv?<filtros>
 * Baixa o extrato filtrado em CSV (separador ";", BOM do UTF-8), para abrir
 * no Excel ou no Google Planilhas. Tudo o que passa nos filtros, sem páginas.
 * 200 text/csv · 401 sem sessão · 500 falha no banco. Só a conta logada.
 */
export async function GET(request: Request): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const filtros = lerFiltros(new URL(request.url).searchParams, hojeBR());
  try {
    const csv = gerarCsv(await listarFiltrados(ctx.repo, filtros));
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${nomeDoCsv(filtros.de, filtros.ate)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error(e);
    return Response.json(
      { error: "Falha ao gerar o arquivo." },
      { status: 500 },
    );
  }
}
