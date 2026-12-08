import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { gerarCsv } from "@/lib/extrato/extrato";
import type { FiltroDoExtrato } from "@/lib/lancamentos/tipos";

/** Sem filtro nenhum: qualquer data, entrou e saiu, todas as formas. */
const TUDO: FiltroDoExtrato = { de: "1900-01-01", ate: "2999-12-31", tipo: "tudo", formas: [], busca: "" };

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
    // Linhas: tudo da conta (anuladas marcadas). Rodapé: somado no banco, sem anuladas.
    const [linhas, totais] = await Promise.all([ctx.conta.lancamentos(), ctx.repo.totaisDoExtrato(TUDO)]);
    return new Response(gerarCsv(linhas, totais), {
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
