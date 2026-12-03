import { z } from "zod";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/preferencias  { sugestoes?: boolean, marcosEscondidos?: boolean }
 * Interruptor "Sugestões da MEIva" e esconder/mostrar o cartão de marcos.
 * 200 { perfil, habilidades, legado } · 400 · 401 · 429 · 503
 */
const Corpo = z
  .object({ sugestoes: z.boolean().optional(), marcosEscondidos: z.boolean().optional() })
  .refine((c) => c.sugestoes !== undefined || c.marcosEscondidos !== undefined, "Nada para mudar.");

export async function POST(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    const pedido = Corpo.safeParse(corpo);
    if (!pedido.success) return erroJson(pedido.error.issues[0]?.message ?? "Pedido inválido.", 400);
    const { sugestoes, marcosEscondidos } = pedido.data;
    if (sugestoes !== undefined) await ctx.habilidades.definirSugestoes(sugestoes);
    if (marcosEscondidos !== undefined) {
      const { perfil } = await ctx.habilidades.carregar();
      await ctx.habilidades.salvarPerfil({ marcos: { ...perfil.marcos, escondido: marcosEscondidos } });
    }
  });
}
