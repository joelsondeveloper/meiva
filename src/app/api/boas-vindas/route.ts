import { avancarBoasVindas, EntradaBoasVindas } from "@/lib/habilidades/boas-vindas";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/boas-vindas  (respostas do roteiro de primeiro acesso)
 * Corpo: { acao: "entendi" } | { acao: "nome", nome } | { acao: "segmento", segmento }
 *      | { acao: "fiado", resposta: "sim" | "as_vezes" | "nao" } | { acao: "pular" }
 * 200 { perfil, habilidades, legado } · 400 resposta inválida ou fora de ordem
 * 401 sem sessão · 429 muitas ações · 503 indisponível
 * Depois de concluídas, as boas-vindas não mudam mais (nunca se repetem).
 */
export async function POST(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    const entrada = EntradaBoasVindas.safeParse(corpo);
    if (!entrada.success) return erroJson(entrada.error.issues[0]?.message ?? "Resposta inválida.", 400);

    const { perfil } = await ctx.habilidades.carregar();
    const resultado = avancarBoasVindas(perfil, entrada.data, new Date().toISOString());
    if ("erro" in resultado) return erroJson(resultado.erro, 400);

    if (resultado.ligarFiado) await ctx.habilidades.ligar("fiado", "boas_vindas");
    if (Object.keys(resultado.campos).length > 0) await ctx.habilidades.salvarPerfil(resultado.campos);
  });
}
