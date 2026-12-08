import { z } from "zod";
import { funcoesDeProdutos, retornoDaVenda } from "@/lib/agente/ferramentas-estoque";
import { hojeBR } from "@/lib/datas";
import { responderPendencia } from "@/lib/estoque/pendencias";
import { erroJson, rotaDeEstoque } from "@/lib/estoque/rota";

/**
 * POST /api/pendencias/:id  { acao, contagem? }  (botões das perguntas no chat)
 * É o único caminho dos botões: recusa pergunta resolvida ou vencida e confere
 * o estado atual antes de aplicar.
 * 200 { desfecho, ecos, perguntas } · 404 não existe · 400 ação inválida
 * 409 { error, desfecho }: já resolvida, vencida ou o que ela perguntava mudou
 */
const Corpo = z.strictObject({
  acao: z.enum(["atualizar", "so_desta_vez", "mesmo", "novo", "informar", "depois"]),
  contagem: z.number().int().min(0).max(100_000).optional(),
});

export async function POST(request: Request, rota: RouteContext<"/api/pendencias/[id]">): Promise<Response> {
  const { id } = await rota.params;
  return rotaDeEstoque(request, { corpo: Corpo, id }, async (ctx, c) => {
    const f = await funcoesDeProdutos({
      repo: ctx.repo,
      hoje: hojeBR(),
      estoque: ctx.estoque,
      habilidades: { servico: ctx.habilidades, resposta: { sugeriu: false } },
    });
    if (!f) return null;
    const r = await responderPendencia(
      {
        repo: ctx.repo,
        estoque: f.estoque,
        contando: f.contando,
        produtos: f.produtos,
        retorno: async (efeitos) => (await retornoDaVenda(efeitos, [], f)).estoque,
      },
      id,
      c,
      "botao",
    );
    if (r.ok) return { desfecho: r.desfecho, ...r.resposta };
    if (r.motivo === "nao_existe") return null;
    if (r.motivo === "invalida") return erroJson(r.desfecho, 400);
    return Response.json({ error: r.desfecho, desfecho: r.desfecho }, { status: 409 });
  });
}
