import { z } from "zod";
import { ehHabilidadePronta } from "@/lib/habilidades/catalogo";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/sugestoes  { habilidade, aceitou }
 * Botões [Sim, quero] e [Agora não] do cartão de sugestão. Mesma lógica da
 * ferramenta responder_sugestao (texto ou voz): o sim liga (origem
 * 'sugestao'); o não conta uma recusa (2 recusas bloqueiam por 60 dias).
 * 200 { perfil, habilidades, legado } · 400 · 401 · 404 · 429 · 503
 */
const Corpo = z.object({ habilidade: z.string(), aceitou: z.boolean() });

export async function POST(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    const pedido = Corpo.safeParse(corpo);
    if (!pedido.success) return erroJson("Resposta inválida.", 400);
    const { habilidade, aceitou } = pedido.data;
    if (!ehHabilidadePronta(habilidade)) return erroJson("Esta função não existe.", 404);
    await ctx.habilidades.responder(habilidade, aceitou);
  });
}
