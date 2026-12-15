import { z } from "zod";
import { PASSO_FINAL, PASSO_MEI } from "@/lib/habilidades/boas-vindas";
import { erroJson, rotaDeHabilidades } from "@/lib/habilidades/rota";
import { textoDoMotivo } from "@/lib/mei/consulta";
import { consultarCnpjDoServidor } from "@/lib/mei/rota";

/**
 * POST /api/mei/cnpj/confirmar  { cnpj, atividade? }  ("É você? Sim")
 * Consulta de novo no servidor (vem do cache de 10 min: o cliente não manda
 * os dados da empresa, só o CNPJ) e guarda SÓ: cnpj, mei_optante, mei_desde,
 * data_abertura, atividade_tipo e cnpj_conferido_em. Se for MEI, liga "MEI em
 * dia" (que cria a conta do DAS). Nas boas-vindas, passa para o último passo.
 * `atividade` é a escolha da pessoa quando o CNAE não deixa claro.
 * 200 { perfil, habilidades, legado } · 400 · 401 · 409 precisa escolher a atividade · 502 consulta falhou
 */
const Corpo = z.strictObject({
  cnpj: z.string().min(11).max(25),
  atividade: z.enum(["comercio", "servicos", "comercio_servicos"]).optional(),
});

export async function POST(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async (ctx, corpo) => {
    const c = Corpo.safeParse(corpo);
    if (!c.success) return erroJson("Confira o CNPJ e tente de novo.", 400);
    const r = await consultarCnpjDoServidor(c.data.cnpj);
    if (!r.ok) return erroJson(textoDoMotivo(r.motivo), r.motivo === "indisponivel" ? 502 : 400);
    const atividade = (c.data.atividade ?? r.dados.atividadeTipo);
    if (!atividade && r.dados.meiOptante) return erroJson("Você vende produtos, serviços ou os dois?", 409);

    const { perfil } = await ctx.habilidades.carregar();
    const nasBoasVindas = !perfil.boas_vindas_concluida_em && perfil.boas_vindas_passo === PASSO_MEI;
    await ctx.mei.confirmar(r.dados, atividade);
    if (r.dados.meiOptante) await ctx.habilidades.ligar("mei", nasBoasVindas ? "boas_vindas" : "pedido");
    if (nasBoasVindas) await ctx.habilidades.salvarPerfil({ boas_vindas_passo: PASSO_FINAL });
  });
}
