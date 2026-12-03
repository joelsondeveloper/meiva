import { ehHabilidadePronta } from "@/lib/habilidades/catalogo";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/habilidades/:id/aberta
 * A pessoa abriu a aba pela primeira vez: tira o selo "Novo". Idempotente.
 * 200 { perfil, habilidades, legado } · 401 · 404 função que não existe · 429 · 503
 */
export async function POST(request: Request, rota: RouteContext<"/api/habilidades/[id]/aberta">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeHabilidades(
    request,
    async (ctx) => {
      if (!ehHabilidadePronta(id)) return erroJson("Esta função não existe.", 404);
      await ctx.habilidades.marcarAbaAberta(id);
    },
    { comCorpo: false },
  );
}
