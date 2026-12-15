import { z } from "zod";
import { CorpoForma, erroJson, rotaDeContas } from "@/lib/contas/rota";

/**
 * POST /api/contas/:id  (botões da tela Contas do mês)
 *   { acao: "pagar", competencia?, valor?, forma? }  anota a saída e o pagamento (uma vez por mês)
 *   { acao: "valor", valor | null }                   muda o valor daqui para a frente
 *   { acao: "encerrar" }                              "não pago mais": some da lista, histórico fica
 * 200 { conta?, lancamento?, mensagem } · 400 · 404 · 409 · 422 { falta }
 */
const Corpo = z.discriminatedUnion("acao", [
  z.strictObject({
    acao: z.literal("pagar"),
    competencia: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    valor: z.number().int().min(1).max(100_000_000).optional(),
    forma: CorpoForma.optional(),
  }),
  z.strictObject({ acao: z.literal("valor"), valor: z.number().int().min(1).max(100_000_000).nullable() }),
  z.strictObject({ acao: z.literal("encerrar") }),
]);

export async function POST(request: Request, rota: RouteContext<"/api/contas/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeContas(request, { corpo: Corpo, id }, async (ctx, c) => {
    const conta = (await ctx.contas.listar()).find((x) => x.id === id);
    if (!conta) return null;
    if (c.acao === "encerrar") {
      await ctx.contas.encerrar(conta);
      return { mensagem: `Pronto: não vou mais lembrar de ${conta.nome.toLowerCase()}.` };
    }
    if (c.acao === "valor") {
      const nova = await ctx.contas.atualizar(conta, { valor: c.valor });
      return { conta: nova, mensagem: "Valor mudado daqui para a frente." };
    }
    const r = await ctx.contas.pagar(conta, { competencia: c.competencia, valor: c.valor, forma: c.forma });
    if (r.ok) {
      return {
        lancamento: r.jaPago ? null : r.lancamento,
        mensagem: r.jaPago ? "Já estava pago." : `Anotei: ${conta.nome} pago.`,
      };
    }
    if (r.motivo === "ja_pago") return { lancamento: null, mensagem: "Já estava pago este mês." };
    if (r.motivo === "nada_a_pagar") return erroJson("Não tem nada em aberto dessa conta.", 409);
    const falta = r.motivo === "precisa_forma" ? "forma" : r.motivo === "sem_parametros" ? "portal" : "valor";
    return Response.json({ error: falta === "forma" ? "Como você pagou?" : "Qual foi o valor?", falta }, { status: 422 });
  });
}
