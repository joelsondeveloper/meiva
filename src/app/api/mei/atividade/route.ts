import { z } from "zod";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";
import type { AtividadeTipo } from "@/lib/mei/cnae";

/**
 * POST /api/mei/atividade  { tipo }  ("Você vende produtos, serviços ou os dois?")
 * Define qual valor do DAS vale para a pessoa (com ou sem CNPJ).
 * 200 { perfil, habilidades, legado } · 400 · 401 · 429
 */
const Corpo = z.strictObject({ tipo: z.enum(["comercio", "servicos", "comercio_servicos"]) });

export async function POST(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    const c = Corpo.safeParse(corpo);
    if (!c.success) return erroJson("Escolha produtos, serviços ou os dois.", 400);
    await ctx.mei.definirAtividade(c.data.tipo as AtividadeTipo);
  });
}
