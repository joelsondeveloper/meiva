import { z } from "zod";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { paraTela, textoDoMotivo } from "@/lib/mei/consulta";
import { consultarCnpjDoServidor } from "@/lib/mei/rota";
import { rateLimitCnpj, respostaLimiteExcedido } from "@/lib/rate-limit";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * POST /api/mei/cnpj  { cnpj }  (passo do CNPJ nas boas-vindas e tela Meu MEI)
 * Consulta o CNPJ em API pública (BrasilAPI, depois CNPJá aberto) e devolve SÓ
 * o que a pessoa precisa conferir ("É você?"). Nada é guardado aqui: guardar é
 * em /api/mei/cnpj/confirmar, depois do "Sim". Nada vai para a IA.
 * 200 { ok: true, empresa } | { ok: false, motivo, mensagem }
 * 401 sem sessão/convite · 400 corpo inválido · 429 limite baixo de propósito
 *
 * DELETE /api/mei/cnpj  apaga o CNPJ e tudo o que veio dele (Meu MEI).
 */
const Corpo = z.strictObject({ cnpj: z.string().min(11).max(25) });

export async function POST(request: Request): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();
  const corpo = Corpo.safeParse(await request.json().catch(() => null));
  if (!corpo.success) return erroJson("Digite os 14 números do CNPJ.", 400);
  const limite = rateLimitCnpj.verificar(ctx.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos, "consultas de CNPJ");

  const r = await consultarCnpjDoServidor(corpo.data.cnpj);
  if (!r.ok) return Response.json({ ok: false, motivo: r.motivo, mensagem: textoDoMotivo(r.motivo) });
  return Response.json({ ok: true, empresa: paraTela(r.dados) });
}

export async function DELETE(request: Request): Promise<Response> {
  return rotaDeHabilidades(
    request,
    async (ctx) => {
      await ctx.mei.apagarCnpj();
    },
    { comCorpo: false },
  );
}
