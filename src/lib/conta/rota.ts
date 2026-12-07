import { z } from "zod";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { respostaLimiteExcedido, type criarRateLimit } from "@/lib/rate-limit";
import type { Conta } from "./tipos";

/**
 * O corpo só confirma a intenção. É estrito de propósito: qualquer campo a
 * mais (ex.: user_id) recusa o pedido. Quem é apagado sai sempre da sessão.
 */
const Confirmacao = z.strictObject({ confirmo: z.literal(true) });

/**
 * Molde de POST /api/conta/zerar e /api/conta/apagar.
 * 200 { ok: true } · 400 pedido inválido · 401 sem sessão · 429 · 500
 */
export async function rotaDeApagar(
  request: Request,
  limite: ReturnType<typeof criarRateLimit>,
  agir: (conta: Conta) => Promise<void>,
  mensagemDeFalha: string,
): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();

  const v = limite.verificar(ctx.userId);
  if (!v.ok) return respostaLimiteExcedido(v.tenteEmSegundos, "tentativas");

  const corpo: unknown = await request.json().catch(() => null);
  if (!Confirmacao.safeParse(corpo).success) {
    return Response.json({ error: "Pedido inválido." }, { status: 400 });
  }

  try {
    await agir(ctx.conta);
    return Response.json({ ok: true });
  } catch (e) {
    console.error(e);
    return Response.json({ error: mensagemDeFalha }, { status: 500 });
  }
}
