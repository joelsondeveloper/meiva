import { z } from "zod";
import { agente, ErroAgente, MAX_MENSAGENS, type SaidaAgente } from "@/lib/agente/agente";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { respostaLimiteDoDia } from "@/lib/cotas";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaInterpret } from "@/lib/lancamentos/tipos";
import { rateLimitInterpret, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/interpret
 * Corpo: { "mensagens": [{ "role": "user", "content": "vendi 3 blusas a 50 no pix" }, ...] }
 * (histórico mantido pela tela; só as últimas 10 são usadas; a última precisa ser do usuário)
 *
 * 200 { resposta, resumo, lancamentosCriados }
 * 401 sem sessão · 400 entrada inválida · 502 falha da IA · 500 falha no banco
 * 429 mais de 60 em 10 min, ou a cota do dia da pessoa (MEIVA_LIMITE_MENSAGENS_DIA,
 *     padrão 200; zera à meia-noite de Brasília)
 * Tudo da conta logada: o agente lê e grava só os lançamentos dela.
 * Se a IA falhar DEPOIS de gravar algo, ainda é 200 (com RESPOSTA_PARCIAL), para
 * o usuário ver o que foi salvo e não mandar de novo (o que duplicaria).
 */

/** Chamadas ao modelo podem encadear até 6 vezes: o padrão da plataforma é curto demais. */
export const maxDuration = 60;

const RESPOSTA_PARCIAL = "Registrei, mas não consegui montar a resposta. Confira a lista abaixo.";

const MensagemSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: z.string().trim().min(1, "A mensagem não pode ser vazia.").max(500, "A mensagem deve ter no máximo 500 caracteres."),
  }),
  z.object({ role: z.literal("assistant"), content: z.string().trim().min(1).max(2000) }),
]);

const CorpoSchema = z.object({
  mensagens: z
    .array(MensagemSchema, { error: "Envie o campo mensagens." })
    .min(1, "Envie pelo menos uma mensagem.")
    .max(50, "Histórico grande demais.")
    .transform((m) => m.slice(-MAX_MENSAGENS))
    .refine((m) => m.at(-1)?.role === "user", "A última mensagem precisa ser do usuário."),
});

const erro = (mensagem: string, status: number) => Response.json({ error: mensagem }, { status });

export async function POST(request: Request): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const rajada = rateLimitInterpret.consultar(ctx.userId);
  if (!rajada.ok) return respostaLimiteExcedido(rajada.tenteEmSegundos, "mensagens");

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return erro("Corpo da requisição não é um JSON válido.", 400);
  }

  const corpo = CorpoSchema.safeParse(json);
  if (!corpo.success) {
    return erro(corpo.error.issues[0]?.message ?? "Entrada inválida.", 400);
  }

  // A cota do dia só é gasta com uma mensagem válida, logo antes da IA.
  try {
    const cota = await ctx.cotas.consumir("mensagens");
    if (!cota.ok) return respostaLimiteDoDia(cota.tenteEmSegundos);
  } catch (e) {
    console.error(e);
    return erro("Não consegui responder agora. Tente de novo em instantes.", 503);
  }
  rateLimitInterpret.registrar(ctx.userId);

  let saida: Pick<SaidaAgente, "resposta" | "lancamentosCriados">;
  try {
    saida = await agente({ mensagens: corpo.data.mensagens, repositorio: ctx.repo });
  } catch (e) {
    console.error(e);
    if (e instanceof ErroAgente && e.lancamentosCriados.length > 0) {
      saida = { resposta: RESPOSTA_PARCIAL, lancamentosCriados: e.lancamentosCriados };
    } else {
      return erro("Não consegui responder agora. Tente de novo em instantes.", 502);
    }
  }

  try {
    const resumo = await montarResumoCaixa(ctx.repo);
    const body: RespostaInterpret = {
      resposta: saida.resposta,
      resumo,
      lancamentosCriados: saida.lancamentosCriados,
    };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return erro("Falha ao carregar o resumo do caixa.", 500);
  }
}
