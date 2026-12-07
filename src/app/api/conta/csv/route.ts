import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { gerarCsv } from "@/lib/extrato/extrato";

/**
 * GET /api/conta/csv
 * "Baixar meus dados antes": todos os lançamentos da conta logada, de qualquer
 * data, no mesmo formato do CSV do extrato.
 * 200 text/csv · 401 · 500
 */
export async function GET(): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();
  try {
    return new Response(gerarCsv(await ctx.conta.lancamentos()), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="meiva-meus-dados-${hojeBR()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao gerar o arquivo." }, { status: 500 });
  }
}
