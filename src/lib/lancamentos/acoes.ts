import { z } from "zod";
import { violacaoDeRegra } from "@/lib/agente/ferramentas";
import { FormaPagamento, type Lancamento } from "@/lib/interpreter/schema";
import type { LancamentoSalvo, RepositorioLancamentos, Substituicao } from "./tipos";

/**
 * Ações da tela sobre um lançamento já anotado: anular, restaurar e corrigir.
 * Nada aqui apaga linha: anular só marca `anulado_em`, e corrigir anula o
 * antigo e cria o novo (o histórico fica). Saldo, "dinheiro no caixa" e
 * "a receber" saem das mesmas funções de sempre (saldo.ts), que ignoram anulados.
 */

/**
 * Anula. Idempotente: anular de novo (dois toques, rede lenta) não muda nada
 * e devolve o lançamento como está. null só quando o id não existe.
 */
export async function anularLancamento(repo: RepositorioLancamentos, id: string): Promise<LancamentoSalvo | null> {
  const atual = await repo.buscarPorId(id);
  if (!atual) return null;
  if (atual.anulado_em) return atual;
  // Se outra requisição anulou no meio do caminho, o update condicional devolve null.
  return (await repo.anular(id)) ?? repo.buscarPorId(id);
}

/** Desfaz o anular. Idempotente como `anularLancamento`. null quando o id não existe. */
export async function restaurarLancamento(repo: RepositorioLancamentos, id: string): Promise<LancamentoSalvo | null> {
  const atual = await repo.buscarPorId(id);
  if (!atual) return null;
  if (!atual.anulado_em) return atual;
  return (await repo.restaurar(id)) ?? repo.buscarPorId(id);
}

const VALOR_MAXIMO = 100_000_000; // R$ 1.000.000,00, o mesmo teto das ferramentas do agente.

/** Corpo do POST /api/lancamentos/:id/corrigir. Valores sempre em centavos. */
export const CorrecaoSchema = z.object({
  valor_centavos: z.number().int().positive().max(VALOR_MAXIMO),
  descricao: z.string().trim().min(1).max(120),
  forma_pagamento: FormaPagamento,
  /** Só muda quando vem; ausente = mantém a pessoa do lançamento. */
  pessoa: z.string().trim().min(1).max(80).nullable().optional(),
});

export type Correcao = z.infer<typeof CorrecaoSchema>;

export type ResultadoCorrecao =
  | ({ ok: true } & Substituicao)
  | { ok: false; motivo: "nao_existe" | "anulado" | "regra" | "igual"; mensagem: string };

/** Problema da correção em palavras do balcão (a tela mostra direto). */
function problemaParaPessoa(l: Lancamento, hoje: string): string | null {
  const fiado = l.forma_pagamento === "fiado";
  if (fiado && (l.natureza === "aporte" || l.natureza === "retirada_pessoal")) {
    return "Caixa inicial e retirada não podem ser fiado. Escolha outra forma.";
  }
  if (l.natureza === "recebimento_fiado") {
    if (fiado) return "Um pagamento de fiado precisa da forma usada: Pix, dinheiro, cartão ou outra.";
    if (!l.pessoa) return "Diga quem pagou.";
  }
  if (l.natureza === "venda" && fiado && !l.pessoa) return "Para vender fiado, diga para quem.";
  return violacaoDeRegra(l, hoje) ? "Não deu para corrigir assim. Confira os campos." : null;
}

const mesmoConteudo = (a: Lancamento, b: Lancamento) =>
  a.valor_centavos === b.valor_centavos &&
  a.descricao === b.descricao &&
  a.forma_pagamento === b.forma_pagamento &&
  a.pessoa === b.pessoa;

/**
 * Corrige sem perder histórico: o antigo fica anulado e um novo, com os campos
 * corrigidos, passa a contar. Tipo, natureza e data continuam os do antigo
 * (corrigir não transforma uma venda em gasto; para isso, anule e anote de novo).
 */
export async function corrigirLancamento(
  repo: RepositorioLancamentos,
  id: string,
  correcao: Correcao,
  hoje: string,
): Promise<ResultadoCorrecao> {
  const atual = await repo.buscarPorId(id);
  if (!atual) return { ok: false, motivo: "nao_existe", mensagem: "Esta anotação não existe mais." };
  if (atual.anulado_em) {
    return { ok: false, motivo: "anulado", mensagem: "Esta anotação foi anulada. Restaure antes de corrigir." };
  }

  const novo: Lancamento = {
    tipo: atual.tipo,
    natureza: atual.natureza,
    data: atual.data,
    valor_centavos: correcao.valor_centavos,
    descricao: correcao.descricao,
    forma_pagamento: correcao.forma_pagamento,
    pessoa: correcao.pessoa === undefined ? atual.pessoa : correcao.pessoa,
  };

  const problema = problemaParaPessoa(novo, hoje);
  if (problema) return { ok: false, motivo: "regra", mensagem: problema };
  if (mesmoConteudo(novo, atual)) return { ok: false, motivo: "igual", mensagem: "Nada mudou. Altere um campo para corrigir." };

  const feito = await repo.substituir(id, novo);
  if (!feito) {
    return { ok: false, motivo: "anulado", mensagem: "Esta anotação acabou de ser anulada ou corrigida. Confira a lista." };
  }
  return { ok: true, ...feito };
}
