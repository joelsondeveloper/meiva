import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { resumirDados } from "@/lib/conta/tipos";

/**
 * GET /api/conta
 * Quanto a conta logada tem guardado, para a tela de confirmação.
 * 200 { anotacoes, fiados, produtos } · 401 · 500
 */
export async function GET(): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();
  try {
    const [lancamentos, produtos] = await Promise.all([ctx.conta.lancamentos(), ctx.conta.contarProdutos()]);
    return Response.json(resumirDados(lancamentos, produtos), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Não consegui contar agora." }, { status: 500 });
  }
}
