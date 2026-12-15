import { z } from "zod";
import { agente, ErroAgente, MAX_MENSAGENS, MAX_NOTAS, type SaidaAgente } from "@/lib/agente/agente";
import { notasDaGravacao, textoParcial } from "@/lib/agente/confianca";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { respostaLimiteDoDia } from "@/lib/cotas";
import { concluirPelaAnotacao } from "@/lib/habilidades/boas-vindas";
import { marcosDasChamadas } from "@/lib/habilidades/marcos";
import type { Marcos } from "@/lib/habilidades/tipos";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaInterpret } from "@/lib/lancamentos/tipos";
import { rateLimitInterpret, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/interpret
 * Corpo: { "mensagens": [{ "role": "user", "content": "vendi 3 blusas a 50 no pix" }, ...], "chave": "<uuid>" }
 * (histórico mantido pela tela; só as últimas 10 são usadas; a última precisa ser do usuário)
 * `notas` (opcional): o que foi gravado ou feito pela tela, até 8, num bloco de contexto à parte
 * (as notas não gastam as 10 vagas das mensagens).
 * `chave`: um id por mensagem; a tela reenvia o MESMO ao tentar de novo a mesma mensagem.
 *
 * 200 { resposta, resumo, lancamentosCriados, cartao, habilidadesMudaram, respondidas, marcos, gravado }
 *     cartao: sugestão de função ou lista de funções para mostrar embaixo da resposta;
 *     marcos: os marcos de uso depois desta mensagem (null se não deu para ler);
 *     gravado: o que foi MESMO gravado ("Gravado: venda ..."), só de ferramenta com sucesso.
 * 401 sem sessão · 400 entrada inválida · 502 falha da IA (nada foi gravado) · 500 falha no banco
 * 409 a mesma chave ainda está sendo processada (menos de 90 s)
 * 429 mais de 60 em 10 min, ou a cota do dia da pessoa (MEIVA_LIMITE_MENSAGENS_DIA,
 *     padrão 200; zera à meia-noite de Brasília)
 * Tudo da conta logada: o agente lê e grava só os lançamentos dela.
 *
 * Nunca grava duas vezes: a chave é reservada antes da IA (mensagens_processadas).
 * Chave já concluída devolve a resposta guardada, sem IA e sem gastar cota.
 * Se a IA falhar ou estourar o tempo DEPOIS de gravar qualquer coisa (lançamento,
 * entrada de estoque, correção, contagem, função), é 200 com "Fiz isto, mas não
 * consegui terminar: ...": 502 só quando nada foi gravado, e aí a chave é liberada.
 */

/** Chamadas ao modelo podem encadear até 6 vezes: o padrão da plataforma é curto demais. */
export const maxDuration = 60;

const AINDA_ANOTANDO = "Ainda estou anotando a mensagem anterior. Espere um instante.";

const MensagemSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    content: z.string().trim().min(1, "A mensagem não pode ser vazia.").max(500, "A mensagem deve ter no máximo 500 caracteres."),
  }),
  z.object({ role: z.literal("assistant"), content: z.string().trim().min(1).max(2000) }),
]);

const CorpoSchema = z.object({
  /** Um id por mensagem (uuid). Sem ele, a rota não protege contra repetição (telas antigas). */
  chave: z.uuid().optional(),
  mensagens: z
    .array(MensagemSchema, { error: "Envie o campo mensagens." })
    .min(1, "Envie pelo menos uma mensagem.")
    .max(50, "Histórico grande demais.")
    .transform((m) => m.slice(-MAX_MENSAGENS))
    .refine((m) => m.at(-1)?.role === "user", "A última mensagem precisa ser do usuário."),
  /** Notas do sistema ("Gravado: ..."): contexto à parte, não gastam as vagas do histórico. Lenientes: nunca derrubam a mensagem. */
  notas: z
    .array(z.string())
    .max(50)
    .optional()
    .catch(undefined)
    .transform((n) => (n ?? []).map((s) => s.trim().slice(0, 500)).filter(Boolean).slice(-MAX_NOTAS)),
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

  const { chave } = corpo.data;

  // Reserva a chave ANTES da IA: reenviar a mesma mensagem nunca grava duas vezes.
  // Se o banco não tiver a tabela (migração 0010 ainda não aplicada), segue sem a proteção.
  let reservada = false;
  if (chave) {
    try {
      const reserva = await ctx.mensagens.reservar(chave);
      if (reserva.estado === "processando") return erro(AINDA_ANOTANDO, 409);
      if (reserva.estado === "concluida") return await respostaGuardada(ctx, reserva.resposta);
      reservada = true;
    } catch (e) {
      console.error("[interpret] não consegui reservar a mensagem; seguindo sem a proteção contra repetição", e);
    }
  }
  const liberar = async () => {
    if (reservada && chave) await ctx.mensagens.liberar(chave).catch((e) => console.error("[interpret] falha ao liberar a chave", e));
  };

  // A cota do dia só é gasta com uma mensagem válida, logo antes da IA.
  try {
    const cota = await ctx.cotas.consumir("mensagens");
    if (!cota.ok) {
      await liberar();
      return respostaLimiteDoDia(cota.tenteEmSegundos);
    }
  } catch (e) {
    console.error(e);
    await liberar();
    return erro("Não consegui responder agora. Tente de novo em instantes.", 503);
  }
  rateLimitInterpret.registrar(ctx.userId);

  // Sugestões feitas antes deste instante e ainda sem resposta viram "ignorou" no fim.
  const inicio = new Date().toISOString();
  let saida: Omit<SaidaAgente, "chamadas"> & Partial<Pick<SaidaAgente, "chamadas">>;
  try {
    saida = await agente({
      mensagens: corpo.data.mensagens,
      notas: corpo.data.notas,
      repositorio: ctx.repo,
      habilidades: ctx.habilidades,
      estoque: ctx.estoque,
      mei: ctx.mei,
      contas: ctx.contas,
    });
  } catch (e) {
    console.error(e);
    if (e instanceof ErroAgente && e.escreveu) {
      // Gravou algo antes de falhar (ou do tempo acabar): 200 com o que foi feito, nunca 502.
      const gravado = e.gravado.length
        ? e.gravado
        : e.lancamentosCriados.flatMap((l) => notasDaGravacao("registrar_lancamentos", null, { criados: [l] }));
      saida = { resposta: textoParcial(gravado), lancamentosCriados: e.lancamentosCriados, gravado };
    } else {
      await liberar();
      return erro("Não consegui responder agora. Tente de novo em instantes.", 502);
    }
  }

  const marcos = await depoisDaMensagem(ctx.habilidades, saida, inicio);

  // O que a tela mostra (sem o resumo, que é refeito a cada vez, também ao reenviar).
  const corpoDaResposta: Omit<RespostaInterpret, "resumo"> = {
    resposta: saida.resposta,
    lancamentosCriados: saida.lancamentosCriados,
    cartao: saida.cartao ?? null,
    habilidadesMudaram: saida.habilidadesMudaram ?? false,
    respondidas: saida.respondidas ?? [],
    estoque: saida.estoque,
    ...(saida.contadas?.length ? { contadas: saida.contadas } : {}),
    ...(saida.pendencias?.length ? { pendencias: saida.pendencias } : {}),
    ...(saida.gravado?.length ? { gravado: saida.gravado } : {}),
    ...(saida.lembretes?.length ? { lembretes: saida.lembretes } : {}),
    marcos,
  };

  // Guarda a resposta (sucesso ou parcial): reenviar a mesma chave devolve esta, sem IA e sem gravar de novo.
  async function guardar() {
    if (!reservada || !chave) return;
    try {
      await ctx!.mensagens.concluir(chave, corpoDaResposta);
    } catch (e) {
      console.error("[interpret] falha ao guardar a resposta da mensagem", e);
    }
  }

  try {
    const resumo = await montarResumoCaixa(ctx.repo);
    await guardar();
    // O "É você?" do CNPJ vai só nesta resposta: não fica guardado com a mensagem.
    return Response.json({ ...corpoDaResposta, resumo, ...(saida.cnpj ? { cnpj: saida.cnpj } : {}) } satisfies RespostaInterpret);
  } catch (e) {
    console.error(e);
    await guardar();
    return erro("Falha ao carregar o resumo do caixa.", 500);
  }
}

/** Mensagem já processada: devolve a resposta guardada (resumo atual), sem IA e sem gastar cota. */
async function respostaGuardada(ctx: NonNullable<Awaited<ReturnType<typeof contextoDaRequisicao>>>, guardada: unknown): Promise<Response> {
  try {
    const resumo = await montarResumoCaixa(ctx.repo);
    return Response.json({ ...(guardada as Omit<RespostaInterpret, "resumo">), resumo } satisfies RespostaInterpret);
  } catch (e) {
    console.error(e);
    return erro("Falha ao carregar o resumo do caixa.", 500);
  }
}

/**
 * Depois de cada mensagem: marca as sugestões ignoradas, os marcos de uso e o
 * fim das boas-vindas (primeira anotação confirmada). Nada disso pode
 * derrubar a resposta: falha vira log e a resposta segue.
 */
async function depoisDaMensagem(
  habilidades: NonNullable<Awaited<ReturnType<typeof contextoDaRequisicao>>>["habilidades"],
  saida: Pick<SaidaAgente, "lancamentosCriados"> & Partial<Pick<SaidaAgente, "chamadas">>,
  inicio: string,
): Promise<Marcos | null> {
  try {
    await habilidades.fecharIgnoradas(inicio);
    const { perfil, legado } = await habilidades.carregar();
    if (legado) return null;
    const agora = new Date().toISOString();
    const novosMarcos = marcosDasChamadas(perfil.marcos, saida.chamadas ?? [], agora);
    const conclusao = concluirPelaAnotacao(perfil, saida.lancamentosCriados.length > 0, agora);
    if (novosMarcos || conclusao) {
      await habilidades.salvarPerfil({ ...conclusao, ...(novosMarcos ? { marcos: novosMarcos } : {}) });
    }
    return novosMarcos ?? perfil.marcos;
  } catch (e) {
    console.error("[interpret] falha ao atualizar habilidades/marcos", e);
    return null;
  }
}
