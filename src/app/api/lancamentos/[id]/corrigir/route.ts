import { z } from "zod";
import { repositorioDasPaginas } from "@/lib/dados/repositorio";
import { hojeBR } from "@/lib/datas";
import { CorrecaoSchema, corrigirLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaCorrigir } from "@/lib/lancamentos/tipos";
import { ipDaRequisicao, rateLimitCorrigir, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/lancamentos/:id/corrigir
 * Corpo: { valor_centavos, descricao, forma_pagamento, pessoa? } (valor em centavos).
 * Anula o antigo e cria o novo na mesma operação (o histórico fica).
 * 200 { anulado, criado, resumo } · 400 id/corpo inválido · 404 não existe
 * 409 já anulado · 422 regra de negócio ou nada mudou
 * 429 muitas requisições (30 / 10 min por IP) · 500 falha no banco
 */

const STATUS = { nao_existe: 404, anulado: 409, regra: 422, igual: 422 } as const;

export async function POST(request: Request, ctx: RouteContext<"/api/lancamentos/[id]/corrigir">) {
  const limite = rateLimitCorrigir.verificar(ipDaRequisicao(request));
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ error: "Id de lançamento inválido." }, { status: 400 });
  }

  const corpo = CorrecaoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) {
    return Response.json({ error: "Confira o valor, a descrição e a forma de pagamento." }, { status: 400 });
  }

  const repo = repositorioDasPaginas();
  try {
    const r = await corrigirLancamento(repo, id, corpo.data, hojeBR());
    if (!r.ok) return Response.json({ error: r.mensagem }, { status: STATUS[r.motivo] });
    const body: RespostaCorrigir = { anulado: r.anulado, criado: r.criado, resumo: await montarResumoCaixa(repo) };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao corrigir. Tente de novo." }, { status: 500 });
  }
}
