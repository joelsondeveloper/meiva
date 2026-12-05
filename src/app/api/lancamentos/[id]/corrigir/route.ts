import { z } from "zod";
import { anexarItens } from "@/lib/estoque/com-estoque";
import { contextoDaRequisicao, respostaNaoAutorizado } from "@/lib/auth/contexto";
import { hojeBR } from "@/lib/datas";
import { CorrecaoSchema, corrigirLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { RespostaCorrigir } from "@/lib/lancamentos/tipos";
import { rateLimitCorrigir, respostaLimiteExcedido } from "@/lib/rate-limit";

/**
 * POST /api/lancamentos/:id/corrigir
 * Corpo: { valor_centavos, descricao, forma_pagamento, pessoa? } (valor em centavos).
 * Anula o antigo e cria o novo na mesma operação (o histórico fica).
 * 401 sem sessão
 * 200 { anulado, criado, resumo } · 400 id/corpo inválido · 404 não existe
 * 409 já anulado · 422 regra de negócio ou nada mudou
 * 429 muitas requisições (30 / 10 min por pessoa) · 500 falha no banco
 */

const STATUS = { nao_existe: 404, anulado: 409, regra: 422, igual: 422 } as const;

export async function POST(request: Request, ctx: RouteContext<"/api/lancamentos/[id]/corrigir">) {
  const sessao = await contextoDaRequisicao();
  if (!sessao) return respostaNaoAutorizado();

  const limite = rateLimitCorrigir.verificar(sessao.userId);
  if (!limite.ok) return respostaLimiteExcedido(limite.tenteEmSegundos);

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) {
    return Response.json({ error: "Id de lançamento inválido." }, { status: 400 });
  }

  const corpo = CorrecaoSchema.safeParse(await request.json().catch(() => null));
  if (!corpo.success) {
    return Response.json({ error: "Confira o valor, a descrição e a forma de pagamento." }, { status: 400 });
  }

  // Repositório da conta logada: id de outra conta é "não existe" (404).
  const repo = sessao.repo;
  try {
    const r = await corrigirLancamento(repo, id, corpo.data, hojeBR());
    if (!r.ok) return Response.json({ error: r.mensagem }, { status: STATUS[r.motivo] });
    const [anulado, criado] = await anexarItens(sessao.estoque, [r.anulado, r.criado]);
    const body: RespostaCorrigir = { anulado, criado, resumo: await montarResumoCaixa(repo) };
    return Response.json(body);
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Falha ao corrigir. Tente de novo." }, { status: 500 });
  }
}
