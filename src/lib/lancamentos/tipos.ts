import type { EmpresaConsultada } from "@/lib/mei/consulta";
import type { PaginaDeDias, Totais } from "@/lib/extrato/extrato";
import type { FiltrosExtrato } from "@/lib/extrato/filtros";
import type { ContaDaPessoa } from "@/lib/fiados/cobranca";
import type { FormaPagamento, Lancamento } from "@/lib/interpreter/schema";
import type { Cartao } from "@/lib/habilidades/cartao";
import type { IdHabilidade } from "@/lib/habilidades/catalogo";
import type { Marcos } from "@/lib/habilidades/tipos";
import type { RespostaEstoque } from "@/lib/estoque/textos";
import type { FormaDoResumo } from "./formas";
import type { DevedorResumo, Resumo, ResumoCaixa } from "./saldo";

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

/** Somas de um período (anulados não contam). */
export type SomaDoPeriodo = {
  resumo: Resumo;
  /** Quantos lançamentos valem no período. */
  quantidade: number;
  /** O que entrou no caixa, por forma de pagamento (fiado fora). */
  porForma: Record<FormaDoResumo, number>;
};

/** Quem deve: `chave` é o nome normalizado; `compras`, quantos fiados anotados. */
export type Devedor = DevedorResumo & { chave: string; compras: number };

/** "A receber", da maior dívida para a menor. Só quem ainda deve. */
export type AReceberPorPessoa = { total: number; porPessoa: Devedor[] };

/** Filtros do extrato que valem no banco (o período já vem em datas). */
export type FiltroDoExtrato = Pick<FiltrosExtrato, "de" | "ate" | "tipo" | "formas" | "busca">;

export type OpcoesDaLista = {
  /** Padrão: true (no extrato os anulados aparecem riscados). */
  incluirAnulados?: boolean;
  /** Só as primeiras N (as mais novas). Sem limite: todas. */
  limite?: number;
};

/**
 * Acesso aos lançamentos. Implementado pelo Supabase (repository.ts) e em
 * memória (agente/repositorio-memoria.ts, para testes e comparação de modelos).
 * Todas as consultas ignoram anulados, exceto buscarPorId, listar com
 * `incluirAnulados` e as listas do extrato (os totais nunca contam anulados).
 *
 * Totais são calculados pelo repositório (no Supabase, dentro do banco), sobre
 * todos os lançamentos. As listas vêm inteiras ou em páginas explícitas, nunca
 * cortadas em silêncio.
 */
export interface RepositorioLancamentos {
  inserir(lancamentos: readonly Lancamento[]): Promise<LancamentoSalvo[]>;
  /** Todos os do filtro, do mais antigo para o mais novo. */
  listar(filtro?: FiltroLancamentos): Promise<LancamentoSalvo[]>;
  /** Somas de um período (datas inclusive; sem `de`, desde o começo). */
  somarPeriodo(de: string | undefined, ate: string): Promise<SomaDoPeriodo>;
  aReceber(): Promise<AReceberPorPessoa>;
  /** Fiados e pagamentos de uma pessoa (pela chave), do mais novo para o mais antigo. */
  listarFiadosDaPessoa(chave: string): Promise<LancamentoSalvo[]>;
  /** Compras ainda não pagas de uma pessoa (para a cobrança). */
  contaEmAberto(chave: string): Promise<ContaDaPessoa>;
  /** Totais de tudo o que passa nos filtros do extrato. */
  totaisDoExtrato(filtro: FiltroDoExtrato): Promise<Totais>;
  /** Dias inteiros, anteriores a `antes`, até ter `porPagina` linhas. */
  paginaDoExtrato(filtro: FiltroDoExtrato, antes: string | null, porPagina: number): Promise<PaginaDeDias>;
  /** Linhas que passam nos filtros, da mais nova para a mais antiga. */
  listarExtrato(filtro: FiltroDoExtrato, opcoes?: OpcoesDaLista): Promise<LancamentoSalvo[]>;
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
  /** Perguntas de estoque encerradas por esta mensagem. */
  pendencias?: { id: string; desfecho: string }[];
  /** O que foi MESMO gravado nesta mensagem ("Gravado: venda 3 blusas R$ 50,00 ..."), só de ferramenta com sucesso. */
  gravado?: string[];
  /** Marcos de uso depois desta mensagem (null = não deu para ler). */
  marcos?: Marcos | null;
  /** Lembretes de contas encerrados por esta mensagem (a tela tira os botões). */
  lembretes?: { id: string; desfecho: string }[];
  /** CNPJ para a pessoa conferir ("É você?"). Só na resposta ao vivo: nunca guardado nem mandado à IA. */
  cnpj?: EmpresaConsultada;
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
