import { z } from "zod";
import { ehHabilidadePronta } from "@/lib/habilidades/catalogo";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/habilidades/:id  { acao: "ligar" | "desligar" }
 * Botões Ligar/Desligar do menu Mais, do cartão de funções no chat e da tela
 * "Os Fiados estão desligados". Ligar vale em qualquer estado (é pedido da
 * pessoa; origem 'menu'). Desligar só esconde: nenhum dado muda.
 * Idempotente. 200 { perfil, habilidades, legado } · 400 ação inválida
 * 401 sem sessão · 404 função que não existe · 429 · 503
 */
const Corpo = z.object({ acao: z.enum(["ligar", "desligar"]) });

export async function POST(request: Request, rota: RouteContext<"/api/habilidades/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    if (!ehHabilidadePronta(id)) return erroJson("Esta função não existe.", 404);
    const pedido = Corpo.safeParse(corpo);
    if (!pedido.success) return erroJson("Diga se é para ligar ou desligar.", 400);
    if (pedido.data.acao === "ligar") await ctx.habilidades.ligar(id, "menu");
    else await ctx.habilidades.desligar(id);
  });
}
