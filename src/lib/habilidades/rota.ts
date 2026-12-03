import { contextoDaRequisicao, respostaNaoAutorizado, type Contexto } from "@/lib/auth/contexto";
import { rateLimitHabilidades, respostaLimiteExcedido } from "@/lib/rate-limit";
import { ErroHabilidades, type Visao } from "./servico";

/**
 * Molde das rotas de habilidades (/api/perfil, /api/boas-vindas,
 * /api/habilidades/..., /api/sugestoes, /api/preferencias): exige sessão,
 * aplica o limite curto, lê o corpo JSON e devolve sempre a visão atualizada
 * ({ perfil, habilidades, legado }), para a tela não precisar de outra chamada.
 *
 * 401 sem sessão · 400 corpo inválido · 429 muitas ações · 503 funções extras
 * indisponíveis (modo de segurança) · 500 falha no banco
 */
export type RespostaVisao = Visao;

export const erroJson = (mensagem: string, status: number) => Response.json({ error: mensagem }, { status });

export async function rotaDeHabilidades(
  request: Request,
  agir: (ctx: Contexto, corpo: unknown) => Promise<Response | void>,
  { comLimite = true, comCorpo = true } = {},
): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  if (comLimite) {
    const limite = rateLimitHabilidades.verificar(ctx.userId);
    if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos, "ações");
  }

  let corpo: unknown = {};
  if (comCorpo) {
    try {
      const texto = await request.text();
      corpo = texto.trim() ? JSON.parse(texto) : {};
    } catch {
      return erroJson("Corpo da requisição não é um JSON válido.", 400);
    }
  }

  try {
    const resposta = await agir(ctx, corpo);
    if (resposta) return resposta;
    const body: RespostaVisao = await ctx.habilidades.visao();
    return Response.json(body);
  } catch (e) {
    if (e instanceof ErroHabilidades) return erroJson(e.message, 503);
    console.error(e);
    return erroJson("Não deu certo agora. Tente de novo.", 500);
  }
}
