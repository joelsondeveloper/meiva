import { z } from "zod";
import { contextoDaRequisicao, respostaNaoAutorizado, type Contexto } from "@/lib/auth/contexto";
import { rateLimitHabilidades, respostaLimiteExcedido } from "@/lib/rate-limit";
import { ErroContas } from "./tipos";

/**
 * Molde das rotas de contas (botões da tela Contas do mês e dos lembretes no
 * chat): exige sessão e convite, limite curto, corpo validado. Tudo pelo
 * repositório da conta logada (id de outra pessoa = "não existe").
 * 401 · 400 · 403 função desligada · 404 · 409 · 429 · 500
 */
export const erroJson = (mensagem: string, status: number) => Response.json({ error: mensagem }, { status });

export const CorpoForma = z.enum(["pix", "dinheiro", "cartao", "outro"]);

export async function rotaDeContas<T>(
  request: Request,
  opcoes: { corpo: z.ZodType<T>; id?: string },
  agir: (ctx: Contexto, corpo: T) => Promise<Response | object | null>,
): Promise<Response> {
  const ctx = await contextoDaRequisicao();
  if (!ctx) return respostaNaoAutorizado();
  const limite = rateLimitHabilidades.verificar(ctx.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos, "ações");
  if (opcoes.id !== undefined && !z.uuid().safeParse(opcoes.id).success) return erroJson("Id inválido.", 400);
  const texto = await request.text().catch(() => "");
  let bruto: unknown = {};
  try {
    bruto = texto.trim() ? JSON.parse(texto) : {};
  } catch {
    return erroJson("Confira os campos e tente de novo.", 400);
  }
  const corpo = opcoes.corpo.safeParse(bruto);
  if (!corpo.success) return erroJson("Confira os campos e tente de novo.", 400);
  try {
    const [contas, mei] = await Promise.all([ctx.habilidades.ligada("contas"), ctx.habilidades.ligada("mei")]);
    if (!contas && !mei) return erroJson("Ligue Contas do mês no menu Mais.", 403);
    const r = await agir(ctx, corpo.data);
    if (r instanceof Response) return r;
    return r ? Response.json(r) : erroJson("Não achei. Atualize a tela.", 404);
  } catch (e) {
    if (e instanceof ErroContas) return erroJson(e.message, 409);
    console.error(e);
    return erroJson("Não deu certo agora. Tente de novo.", 500);
  }
}

/** Tipos de conta que a pessoa vê: "conta" com Contas do mês ligada, "das" com MEI em dia. */
export async function tiposLigados(ctx: Contexto): Promise<Set<"conta" | "das">> {
  const [contas, mei] = await Promise.all([ctx.habilidades.ligada("contas"), ctx.habilidades.ligada("mei")]);
  const tipos = new Set<"conta" | "das">();
  if (contas) tipos.add("conta");
  if (mei) tipos.add("das");
  return tipos;
}
