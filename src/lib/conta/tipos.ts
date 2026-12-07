import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

/** Números mostrados antes de apagar ("Vou apagar 128 anotações…"). */
export type ResumoDosDados = { anotacoes: number; fiados: number; produtos: number };

/**
 * Os dados de UMA pessoa como um todo: contar, exportar e apagar. Já vem preso
 * ao user_id da sessão (ver lib/auth/contexto.ts): nenhum método recebe id.
 * Implementado pelo Supabase (supabase.ts) e em memória (memoria.ts).
 */
export interface Conta {
  /** TODOS os lançamentos, inclusive os anulados, do mais antigo para o mais novo. */
  lancamentos(): Promise<LancamentoSalvo[]>;
  /** 0 enquanto a tabela de produtos não existir. */
  contarProdutos(): Promise<number>;
  /** "Começar do zero": apaga os dados e mantém a conta, o login e a cota do dia. */
  zerar(): Promise<void>;
  /** "Apagar minha conta": apaga a conta e os dados e encerra a sessão. */
  apagar(): Promise<void>;
}

/** Os fiados contados são as vendas fiado que não foram anuladas. */
export function resumirDados(lancamentos: readonly LancamentoSalvo[], produtos: number): ResumoDosDados {
  return {
    anotacoes: lancamentos.length,
    fiados: lancamentos.filter((l) => !l.anulado_em && l.natureza === "venda" && l.forma_pagamento === "fiado").length,
    produtos,
  };
}
