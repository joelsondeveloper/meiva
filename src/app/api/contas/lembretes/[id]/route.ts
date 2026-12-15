import { z } from "zod";
import { CorpoForma, rotaDeContas } from "@/lib/contas/rota";

/**
 * POST /api/contas/lembretes/:id  { acao: "paguei" | "ainda_nao", valor?, forma? }
 * Botões do lembrete no chat. Só a primeira resposta vale (o banco fecha antes
 * de agir). "paguei" anota a saída e o pagamento juntos, uma vez por mês.
 * "O valor mudou" é "paguei" com `valor`.
 * 200 { desfecho, lancamento? } · 400 · 404 · 409 já respondido
 * 422 { error, falta: "valor" | "forma" | "portal" }: a tela pergunta e manda de novo
 */
const Corpo = z.strictObject({
  acao: z.enum(["paguei", "ainda_nao"]),
  valor: z.number().int().min(1).max(100_000_000).optional(),
  forma: CorpoForma.optional(),
});

export async function POST(request: Request, rota: RouteContext<"/api/contas/lembretes/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeContas(request, { corpo: Corpo, id }, async (ctx, c) => {
    const r = await ctx.contas.responderLembrete(id, c.acao, { valor: c.valor, forma: c.forma });
    if (r.ok) return { desfecho: r.desfecho, lancamento: r.pago && !r.pago.jaPago ? r.pago.lancamento : null };
    if (r.motivo === "nao_existe") return null;
    if (r.motivo === "fechado") return Response.json({ error: r.desfecho, desfecho: r.desfecho }, { status: 409 });
    const falta = r.motivo === "precisa_forma" ? "forma" : r.motivo === "sem_parametros" ? "portal" : "valor";
    return Response.json({ error: r.desfecho, falta }, { status: 422 });
  });
}

