import type { FormaPagamento, Lancamento } from "@/lib/interpreter/schema";
import type { Cartao } from "@/lib/habilidades/cartao";
import type { IdHabilidade } from "@/lib/habilidades/catalogo";
import type { Marcos } from "@/lib/habilidades/tipos";
import type { RespostaEstoque } from "@/lib/estoque/textos";
import type { ResumoCaixa } from "./saldo";

/** Lançamento como está gravado no banco. */
export type LancamentoSalvo = Lancamento & {
  id: string;
  created_at: string;
  /** Preenchido quando o lançamento foi desfeito (soft delete). */
  anulado_em: string | null;
  /** Venda com peças: "2 Blusa M" (preenchido só nas listas da tela). */
  itens?: string;
};

/** Campos que o "corrigir" pode alterar. */
export type CamposCorrecao = Partial<{
  valor_centavos: number;
  descricao: string;
  forma_pagamento: FormaPagamento;
  data: string;
  pessoa: string | null;
}>;

export type FiltroLancamentos = {
  /** Data inicial (inclusive), YYYY-MM-DD. */
  de?: string;
  /** Data final (inclusive), YYYY-MM-DD. */
  ate?: string;
  /** Também traz os anulados (para o extrato do dia mostrar riscados). Padrão: false. */
  incluirAnulados?: boolean;
};

/** Resultado da correção: o antigo fica anulado (histórico) e o novo passa a contar. */
export type Substituicao = { anulado: LancamentoSalvo; criado: LancamentoSalvo };

/**
 * Acesso aos lançamentos. Implementado pelo Supabase (repository.ts) e em
 * memória (agente/repositorio-memoria.ts, para testes e comparação de modelos).
 * Todas as consultas ignoram anulados, exceto buscarPorId e listar com
 * `incluirAnulados`.
 */
export interface RepositorioLancamentos {
  inserir(lancamentos: readonly Lancamento[]): Promise<LancamentoSalvo[]>;
  listar(filtro?: FiltroLancamentos): Promise<LancamentoSalvo[]>;
  /** Vendas fiado e recebimentos de fiado (base do "a receber"). */
  listarFiados(): Promise<LancamentoSalvo[]>;
  /** Mais recentes primeiro. */
  ultimos(n: number): Promise<LancamentoSalvo[]>;
  /** Inclui anulados (para saber se já foi desfeito). */
  buscarPorId(id: string): Promise<LancamentoSalvo | null>;
  /** Marca como anulado. null se não existe ou já estava anulado. */
  anular(id: string): Promise<LancamentoSalvo | null>;
  /** Tira a marca de anulado. null se não existe ou não estava anulado. */
  restaurar(id: string): Promise<LancamentoSalvo | null>;
  /**
   * Corrigir sem perder histórico: anula `id` e cria `novo` na mesma operação
   * (o novo herda o created_at do antigo, para ficar no mesmo lugar do dia).
   * null se `id` não existe ou já estava anulado (e aí nada é criado).
   */
  substituir(id: string, novo: Lancamento): Promise<Substituicao | null>;
  atualizar(id: string, campos: CamposCorrecao): Promise<LancamentoSalvo | null>;
}

/** Respostas da API (compartilhadas entre rotas e UI). */
export type RespostaListagem = {
  lancamentos: LancamentoSalvo[];
  resumo: ResumoCaixa;
};

export type MensagemChat = { role: "user" | "assistant"; content: string };

export type RespostaInterpret = {
  resposta: string;
  resumo: ResumoCaixa;
  lancamentosCriados: LancamentoSalvo[];
  /** Sugestão de função ou lista de funções, embaixo da resposta. */
  cartao?: Cartao | null;
  /** Uma função ligou ou desligou: a tela atualiza as abas. */
  habilidadesMudaram?: boolean;
  /** Sugestões respondidas em texto/voz nesta mensagem. */
  respondidas?: { habilidade: IdHabilidade; aceitou: boolean }[];
  /** Ecos do comprovante e perguntas com botões, de produtos e estoque. */
  estoque?: RespostaEstoque;
  /** Peças cuja quantidade a pessoa informou nesta mensagem. */
  contadas?: { pecaId: string; contagem: number }[];
  /** Marcos de uso depois desta mensagem (null = não deu para ler). */
  marcos?: Marcos | null;
};

export type RespostaDesfazer = {
  lancamento: LancamentoSalvo;
  resumo: ResumoCaixa;
  /** "Devolvi 2 Blusa M, ficam 10" (venda com peças, Estoque ligado). */
  pecas?: string[];
};

/** POST /api/lancamentos/:id/restaurar. */
export type RespostaRestaurar = RespostaDesfazer;

/** POST /api/lancamentos/:id/corrigir. */
export type RespostaCorrigir = Substituicao & { resumo: ResumoCaixa };

export type RespostaErro = { error: string };
