import { z } from "zod";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { resumoDoDia } from "@/lib/lancamentos/resumo";

/**
 * GET /api/lancamentos?data=YYYY-MM-DD  (padrão: hoje em Brasília)
 * 200 { lancamentos, resumo } · 401 sem sessão · 400 data inválida · 500 falha no banco
 * Só os lançamentos da conta logada.
 * "lancamentos" traz também os anulados do dia (com anulado_em), para o extrato
 * mostrar riscados com "Restaurar". Eles não contam no "resumo".
 */

const DataSchema = z.iso.date();

export async function GET(request: Request): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const param = new URL(request.url).searchParams.get("data");
  const data = DataSchema.safeParse(param ?? hojeBR());
  if (!data.success) {
    return Response.json({ error: "Data inválida: use YYYY-MM-DD." }, { status: 400 });
  }

  try {
    return Response.json(await resumoDoDia(ctx.repo, data.data, ctx.estoque));
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao carregar os lançamentos." }, { status: 500 });
  }
}
